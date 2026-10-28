/**
 * A MIDI-playable sampler on Web Audio: your own audio files, one zone per
 * file, each zone repitched across the keyboard.
 *
 * Zones are the whole instrument. A dropped multisample becomes one zone per
 * pitch; a single one-shot becomes one zone stretched over the range. Nothing
 * is uploaded and nothing is stored, so the samples last exactly as long as
 * the page does.
 *
 * Audio may only start after the reader has touched the page, which is why
 * `unlock()` exists and why the page offers it as a button: a note arriving
 * over MIDI is not a user gesture, so the browser will not open the speakers
 * for it.
 */
import { browser } from '$app/environment';
import { buildZones, playbackRateFor, zoneForNote } from './sample-map.js';
import { readRoots, rememberRoot, writeRoots } from './sample-roots.js';

const AUDIO_FILE = /\.(wav|wave|mp3|ogg|oga|m4a|aac|flac|aif|aiff|webm|opus)$/i;
const MIDI_LOW = 0;
const MIDI_HIGH = 127;

const clampNote = (note) => Math.min(MIDI_HIGH, Math.max(MIDI_LOW, Math.round(note)));
/** Hand the thread back between decodes so the drop's progress can be painted. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

export class MidiSampler {
	/** `{ id, name, rootNote, detected, ready }` per dropped file, in drop order. */
	zones = $state([]);
	/** Notes currently sounding, for lighting up a keyboard. */
	activeNotes = $state([]);
	/** `'closed' | 'suspended' | 'running'`, straight from the AudioContext. */
	audioState = $state('closed');
	sustain = $state(false);
	loading = $state(false);
	progress = $state({ loaded: 0, total: 0 });
	status = $state('');
	error = $state(null);
	loadedCount = $state(0);

	// The FLEX-shaped controls: a handful of knobs that matter, no synthesis.
	tune = $state(0);
	attack = $state(0.01);
	release = $state(0.4);
	velocitySensitive = $state(true);

	#volume = $state(0.8);
	#context = null;
	#master = null;
	#buffers = new Map();
	#voices = new Map();
	#sustained = new Set();
	#roots = {};
	#nextId = 0;

	constructor() {
		if (browser) this.#roots = readRoots();
	}

	get volume() {
		return this.#volume;
	}

	set volume(value) {
		this.#volume = Math.min(1, Math.max(0, Number(value) || 0));
		if (this.#master) this.#master.gain.value = this.#volume;
	}

	get hasSamples() {
		return this.loadedCount > 0;
	}

	/** Boot the AudioContext inside a user gesture, and report what state it landed in. */
	async unlock() {
		const context = this.#ensureContext();
		if (!context) return this.audioState;
		try {
			if (context.state !== 'running') await context.resume();
		} catch {
			// A resume the browser refuses is not worth a page-level error: the
			// button stays on screen and the reader can try again.
		}
		this.audioState = context.state;
		return this.audioState;
	}

	/**
	 * Decode `files` into zones and hand them to the keyboard.
	 *
	 * Loading replaces the whole instrument rather than adding to it — a
	 * multisample is one set of zones, and mixing two sets would leave the
	 * earlier one holding keys it no longer owns.
	 */
	async loadFiles(files) {
		const list = Array.from(files ?? []).filter(
			(file) => file && (AUDIO_FILE.test(file.name) || file.type?.startsWith('audio/'))
		);
		if (list.length === 0) {
			this.error = 'Nothing to load — drop audio files (.wav, .mp3, .ogg, .flac, .m4a…).';
			return;
		}

		const context = this.#ensureContext();
		if (!context) return;

		this.allNotesOff();
		this.loading = true;
		this.error = null;
		this.progress = { loaded: 0, total: list.length };
		this.status = `Decoding ${list.length} sample${list.length === 1 ? '' : 's'}…`;

		const zones = buildZones(list.map((file) => file.name)).map((zone) => ({
			...zone,
			id: ++this.#nextId,
			ready: false
		}));

		const buffers = new Map();
		const failed = [];
		for (let index = 0; index < list.length; index += 1) {
			const zone = zones[index];
			try {
				const bytes = await list[index].arrayBuffer();
				buffers.set(zone.id, await context.decodeAudioData(bytes));
				zone.ready = true;
				// A mapping worked out in an earlier visit describes this file
				// better than the file name does, so it wins — for named files
				// too, since it only ever holds a note the reader chose.
				const remembered = this.#roots[zone.name];
				if (Number.isInteger(remembered)) zone.rootNote = remembered;
			} catch {
				failed.push(zone.name);
			}
			this.progress = { loaded: index + 1, total: list.length };
			// Decoding a big multisample in one go would freeze the drop feedback.
			await breathe();
		}

		this.#buffers = buffers;
		this.zones = zones.filter((zone) => zone.ready);
		this.loadedCount = buffers.size;
		this.loading = false;
		this.status = this.#summary(list.length, buffers.size);
		if (failed.length > 0) {
			this.error = `${failed.join(', ')} could not be decoded — this browser may not read that format.`;
		}
	}

	noteOn(note, velocity = 100) {
		if (this.#buffers.size === 0) return;
		const zone = zoneForNote(this.zones, note);
		if (!zone) return;
		const context = this.#ensureContext();
		if (!context) return;
		if (context.state === 'suspended') context.resume();

		this.#sustained.delete(note);
		// The same key pressed again is a new voice; the old one releases under it.
		this.#release(note);
		this.#start(zone, note, velocity);
		this.activeNotes = [...this.#voices.keys()];
	}

	noteOff(note) {
		if (this.sustain) {
			this.#sustained.add(note);
			return;
		}
		this.#release(note);
		this.activeNotes = [...this.#voices.keys()];
	}

	/** The sustain pedal holds released notes until it comes back up. */
	setSustain(on) {
		const next = Boolean(on);
		if (next === this.sustain) return;
		this.sustain = next;
		if (next) return;
		for (const note of [...this.#sustained]) this.#release(note);
		this.#sustained.clear();
		this.activeNotes = [...this.#voices.keys()];
	}

	allNotesOff() {
		for (const note of [...this.#voices.keys()]) this.#release(note);
		this.#sustained.clear();
		this.activeNotes = [];
	}

	/** Move a zone's root note, and remember the choice for this file name. */
	shiftRoot(id, semitones) {
		const zone = this.zones.find((item) => item.id === id);
		if (!zone) return;
		this.setRoot(id, zone.rootNote + semitones);
	}

	setRoot(id, note) {
		const zone = this.zones.find((item) => item.id === id);
		if (!zone) return;
		zone.rootNote = clampNote(note);
		this.#roots = rememberRoot(this.#roots, zone.name, zone.rootNote);
		writeRoots(this.#roots);
	}

	/** Put every zone back where its file name says it belongs. */
	resetRoots() {
		const rebuilt = buildZones(this.zones.map((zone) => zone.name));
		for (const zone of this.zones) {
			const fresh = rebuilt.find((item) => item.name === zone.name);
			if (fresh) zone.rootNote = fresh.rootNote;
		}
		this.#roots = {};
		writeRoots(this.#roots);
	}

	clear() {
		this.allNotesOff();
		this.#buffers = new Map();
		this.zones = [];
		this.loadedCount = 0;
		this.progress = { loaded: 0, total: 0 };
		this.status = '';
	}

	async dispose() {
		this.allNotesOff();
		const context = this.#context;
		this.#context = null;
		this.#master = null;
		this.audioState = 'closed';
		if (context && context.state !== 'closed') {
			try {
				await context.close();
			} catch {
				// Already gone, which is all dispose was after.
			}
		}
	}

	#start(zone, note, velocity) {
		const context = this.#context;
		const buffer = this.#buffers.get(zone.id);
		if (!context || !buffer) return;

		const now = context.currentTime;
		const level = this.velocitySensitive ? Math.min(127, Math.max(1, velocity)) / 127 : 1;

		// Velocity is the voice's own level; volume lives on the master gain, so
		// turning the knob down does not silence a note already sounding.
		const envelope = context.createGain();
		envelope.gain.setValueAtTime(0, now);
		envelope.gain.linearRampToValueAtTime(level, now + Math.max(0.001, this.attack));
		envelope.connect(this.#master);

		const source = context.createBufferSource();
		source.buffer = buffer;
		source.playbackRate.value = playbackRateFor(note, zone.rootNote, this.tune);
		source.connect(envelope);
		source.start(now);

		const voice = { source, envelope, note, zone, startedAt: now };
		this.#voices.set(note, voice);
		source.onended = () => {
			// A voice replaced by a retrigger already handed this note on; only
			// the voice that is still current may clear it.
			if (this.#voices.get(note) !== voice) return;
			this.#voices.delete(note);
			this.activeNotes = [...this.#voices.keys()];
		};
	}

	#release(note) {
		const voice = this.#voices.get(note);
		if (!voice || !this.#context) return;
		this.#voices.delete(note);

		const now = this.#context.currentTime;
		const release = Math.max(0.005, this.release);
		const gain = voice.envelope.gain;
		// Let the held level be the one the fade starts from, whether the attack
		// was still climbing or long finished.
		if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(now);
		else {
			gain.cancelScheduledValues(now);
			gain.setValueAtTime(gain.value, now);
		}
		gain.linearRampToValueAtTime(0, now + release);
		voice.source.stop(now + release + 0.02);
	}

	#ensureContext() {
		if (!browser) return null;
		if (this.#context) return this.#context;

		const AudioCtor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
		if (!AudioCtor) {
			this.error = 'This browser has no Web Audio, so nothing can play.';
			return null;
		}

		this.#context = new AudioCtor({ latencyHint: 'interactive' });
		this.#master = this.#context.createGain();
		this.#master.gain.value = this.#volume;
		this.#master.connect(this.#context.destination);
		this.audioState = this.#context.state;
		return this.#context;
	}

	#summary(dropped, loaded) {
		if (loaded === 0) return `${dropped} file${dropped === 1 ? '' : 's'} dropped, none decodable.`;
		return loaded === dropped
			? `${loaded} zone${loaded === 1 ? '' : 's'} ready.`
			: `${loaded} of ${dropped} files became zones.`;
	}
}
