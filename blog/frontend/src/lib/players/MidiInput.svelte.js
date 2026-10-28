/**
 * The MIDI keyboard, as a browser sees it.
 *
 * Web MIDI is Chrome, Edge and Firefox; Safari (desktop and iOS alike) has
 * none of it, so `supported` is part of the interface rather than a footnote —
 * the page can still be played from the mouse there.
 *
 * Messages are unpacked here into note on, note off and control change, which
 * is the only part of MIDI this instrument cares about.
 */
import { browser } from '$app/environment';

export class MidiInput {
	supported = $state(false);
	/** Input ports currently attached. */
	devices = $state([]);
	/** True once the reader has granted access — not the same as a keyboard being plugged in. */
	enabled = $state(false);
	error = $state(null);
	/** The most recent note, for a readout: `{ note, velocity, on }`. */
	last = $state(null);

	#access = null;
	#handlers;

	constructor(handlers = {}) {
		this.#handlers = handlers;
		this.supported = Boolean(browser && navigator.requestMIDIAccess);
	}

	get connected() {
		return this.devices.length > 0;
	}

	async connect() {
		if (!this.supported) {
			this.error =
				'This browser has no Web MIDI. Chrome, Edge and Firefox can play from a MIDI keyboard.';
			return;
		}
		if (this.#access) return;

		try {
			// SysEx would need a wider permission prompt and buys this instrument nothing.
			this.#access = await navigator.requestMIDIAccess({ sysex: false });
		} catch (error) {
			this.error = error?.message
				? `MIDI access was refused (${error.message}).`
				: 'MIDI access was refused.';
			return;
		}

		this.error = null;
		this.enabled = true;
		this.#access.onstatechange = () => this.#bind();
		this.#bind();
	}

	disconnect() {
		for (const input of this.#access?.inputs?.values() ?? []) input.onmidimessage = null;
		if (this.#access) this.#access.onstatechange = null;
		this.#access = null;
		this.devices = [];
		this.enabled = false;
		this.last = null;
	}

	/** Re-read the port list, and listen to every input it holds. */
	#bind() {
		const inputs = [...(this.#access?.inputs?.values() ?? [])];
		this.devices = inputs.map((input) => ({
			id: input.id,
			name: input.name || 'MIDI input',
			manufacturer: input.manufacturer || ''
		}));
		for (const input of inputs) input.onmidimessage = (event) => this.#handle(event);
	}

	#handle(event) {
		const [status, data1, data2] = event.data;
		const command = status & 0xf0;
		const channel = status & 0x0f;

		if (command === 0x90 && data2 > 0) {
			this.last = { note: data1, velocity: data2, on: true };
			this.#handlers.onNoteOn?.(data1, data2, channel);
		} else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
			// Velocity 0 on a note-on is the second way MIDI says note off.
			this.last = { note: data1, velocity: 0, on: false };
			this.#handlers.onNoteOff?.(data1, channel);
		} else if (command === 0xb0) {
			this.#handlers.onControl?.(data1, data2, channel);
		}
	}
}

/** The sustain pedal, the one controller every MIDI keyboard has. */
export const SUSTAIN_CC = 64;
