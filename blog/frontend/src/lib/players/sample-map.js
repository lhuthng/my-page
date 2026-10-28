/**
 * The arithmetic behind the web sampler: the note a sample's file name claims,
 * which zone answers a key, and how fast to run a sample to make it sing a
 * different pitch.
 *
 * Web Audio never appears here — this is plain numbers, so the mapping can be
 * reasoned about (and tested) without an audio device.
 */

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * Middle C.
 *
 * Some DAWs, FL Studio's own piano roll among them, print middle C as C5. MIDI
 * note 60 is the number every keyboard actually sends, so that is what `C4`
 * means in this module.
 */
export const MIDDLE_C = 60;

const BLACK_KEY_SEMITONES = new Set([1, 3, 6, 8, 10]);
const NOTE_SEMITONES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
/** A note token inside a longer name: `Piano_C#4_rr1` holds `C#4`. */
const NOTE_TOKEN = /(?:^|[^a-g0-9])([a-g])([#b]?)(-?\d)(?![0-9])/i;
/** A whole string that is nothing but a note name. */
const NOTE_NAME = /^([a-g])([#b]?)(-?\d{1,2})$/i;

export const isBlackKey = (note) => BLACK_KEY_SEMITONES.has(((Math.round(note) % 12) + 12) % 12);

/** `60` → `'C4'`. */
export function midiToNoteName(note) {
	const value = Math.round(Number(note));
	if (!Number.isFinite(value)) return '';
	const name = NOTE_NAMES[((value % 12) + 12) % 12];
	return `${name}${Math.floor(value / 12) - 1}`;
}

/** `'C4'`, `'c#4'` or `'Db3'` → a MIDI note, or `null` for anything else. */
export function noteNameToMidi(text) {
	if (typeof text !== 'string') return null;
	const match = text.trim().match(NOTE_NAME);
	if (!match) return null;
	const [, letter, accidental, octave] = match;
	let semitone = NOTE_SEMITONES[letter.toLowerCase()];
	if (accidental === '#') semitone += 1;
	else if (accidental === 'b') semitone -= 1;
	const note = (Number(octave) + 1) * 12 + semitone;
	return note >= 0 && note <= 127 ? note : null;
}

/**
 * The note named inside a file name, e.g. `Piano_C#4_rr1.wav` → 61.
 *
 * `null` when the name says nothing about pitch, which plenty of them don't —
 * `kick_01.wav`, `808.wav`, `Bass Drop.wav`.
 */
export function noteFromFileName(fileName) {
	if (typeof fileName !== 'string') return null;
	const stem = fileName.replace(/\.[a-z0-9]+$/i, '');
	const match = stem.match(NOTE_TOKEN);
	if (!match) return null;
	return noteNameToMidi(`${match[1]}${match[2]}${match[3]}`);
}

/**
 * Turn dropped file names into sample zones, keeping the order they were
 * dropped in.
 *
 * A file that names its own note keeps it. The rest stack up from middle C in
 * drop order, stepping over any note a named file already claimed — a single
 * shot becomes one zone stretched across the keyboard, and a set of unnamed
 * multisamples lands somewhere playable rather than nowhere. Either way the
 * root of every zone is editable afterwards.
 */
export function buildZones(fileNames) {
	const zones = fileNames.map((name) => {
		const rootNote = noteFromFileName(name);
		return { name, rootNote, detected: rootNote !== null };
	});

	const taken = new Set();
	for (const zone of zones) if (zone.detected) taken.add(zone.rootNote);

	let next = MIDDLE_C;
	for (const zone of zones) {
		if (zone.detected) continue;
		while (taken.has(next) && next < 127) next += 1;
		zone.rootNote = next;
		taken.add(next);
	}

	return zones;
}

/** The zone that should answer `note`: the one rooted nearest to it, ties to the earlier file. */
export function zoneForNote(zones, note) {
	let best = null;
	let bestDistance = Infinity;
	for (const zone of zones) {
		const distance = Math.abs(zone.rootNote - note);
		if (distance < bestDistance) {
			best = zone;
			bestDistance = distance;
		}
	}
	return best;
}

/**
 * The rate to run a sample at so it sounds `note` instead of its own root.
 *
 * An octave up is double speed, an octave down half; `tuneCents` nudges that in
 * hundredths of a semitone, which is how a stretched multisample is matched to
 * the rest of the set.
 */
export function playbackRateFor(note, rootNote, tuneCents = 0) {
	return Math.pow(2, (note - rootNote + tuneCents / 100) / 12);
}

/** The span to draw a keyboard over: every zone's root, with an octave of room either side. */
export function zoneRange(zones, padding = 12) {
	const roots = zones.map((zone) => zone.rootNote).filter((note) => Number.isFinite(note));
	if (roots.length === 0) return { low: MIDDLE_C - 12, high: MIDDLE_C + 12 };
	return {
		low: Math.max(0, Math.min(...roots) - padding),
		high: Math.min(127, Math.max(...roots) + padding)
	};
}
