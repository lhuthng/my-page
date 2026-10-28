import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	buildZones,
	isBlackKey,
	midiToNoteName,
	noteFromFileName,
	noteNameToMidi,
	playbackRateFor,
	zoneForNote,
	zoneRange
} from '../sample-map.js';

test('note names round-trip through MIDI numbers', () => {
	assert.equal(noteNameToMidi('C4'), 60);
	assert.equal(noteNameToMidi('A4'), 69);
	assert.equal(noteNameToMidi('c#4'), 61);
	assert.equal(noteNameToMidi('Db3'), 49);
	assert.equal(noteNameToMidi('C-1'), 0);
	assert.equal(noteNameToMidi('C9'), 120);
	// Spelling beyond the MIDI range is not a note the keyboard can send.
	assert.equal(noteNameToMidi('G11'), null);
	assert.equal(noteNameToMidi('H4'), null);
	assert.equal(noteNameToMidi('C'), null);
	assert.equal(noteNameToMidi(null), null);

	assert.equal(midiToNoteName(60), 'C4');
	assert.equal(midiToNoteName(61), 'C#4');
	assert.equal(midiToNoteName(0), 'C-1');
	assert.equal(midiToNoteName(127), 'G9');
});

test('a file name gives up the note it names', () => {
	assert.equal(noteFromFileName('Piano_C4_rr1.wav'), 60);
	assert.equal(noteFromFileName('bass-C#3.mp3'), 49);
	assert.equal(noteFromFileName('pad A#2.flac'), 46);
	assert.equal(noteFromFileName('sample_C4_v2.wav'), 60);
});

test('file names that name no note stay unnamed', () => {
	assert.equal(noteFromFileName('kick_01.wav'), null);
	assert.equal(noteFromFileName('808.wav'), null);
	assert.equal(noteFromFileName('Bass Drop.wav'), null);
	assert.equal(noteFromFileName('drum-loop.wav'), null);
	assert.equal(noteFromFileName('noextension'), null);
});

test('zones keep named notes and stack the rest from middle C', () => {
	const zones = buildZones(['pad_C4.wav', 'one.wav', 'two.wav', 'bass_G2.wav']);

	assert.deepEqual(
		zones.map((zone) => zone.rootNote),
		[60, 61, 62, 43]
	);
	assert.deepEqual(
		zones.map((zone) => zone.detected),
		[true, false, false, true]
	);
	// Drop order is the display order.
	assert.deepEqual(
		zones.map((zone) => zone.name),
		['pad_C4.wav', 'one.wav', 'two.wav', 'bass_G2.wav']
	);
});

test('unnamed files step over a note a named file already claimed', () => {
	const zones = buildZones(['first.wav', 'second.wav', 'C4.wav']);
	assert.deepEqual(
		zones.map((zone) => zone.rootNote),
		[61, 62, 60]
	);
});

test('the nearest zone answers a key, ties to the earlier file', () => {
	const zones = [
		{ name: 'a.wav', rootNote: 60 },
		{ name: 'b.wav', rootNote: 72 }
	];
	assert.equal(zoneForNote(zones, 61).name, 'a.wav');
	assert.equal(zoneForNote(zones, 71).name, 'b.wav');
	// Dead centre between the two: the first zone in file order wins.
	assert.equal(zoneForNote(zones, 66).name, 'a.wav');
	assert.equal(zoneForNote([], 60), null);
});

test('pitch is playback rate on a logarithmic scale', () => {
	assert.equal(playbackRateFor(60, 60), 1);
	assert.equal(playbackRateFor(72, 60), 2);
	assert.equal(playbackRateFor(48, 60), 0.5);
	assert.equal(playbackRateFor(61, 60), Math.pow(2, 1 / 12));
	// A hundred cents up is one semitone up, however the root is tuned.
	assert.ok(Math.abs(playbackRateFor(60, 60, 100) - Math.pow(2, 1 / 12)) < 1e-12);
});

test('the drawn keyboard reaches an octave either side of the zones', () => {
	assert.deepEqual(zoneRange([{ rootNote: 60 }]), { low: 48, high: 72 });
	assert.deepEqual(zoneRange([{ rootNote: 21 }, { rootNote: 108 }]), { low: 9, high: 120 });
	// With no samples there is still something to draw.
	assert.deepEqual(zoneRange([]), { low: 48, high: 72 });
});

test('black keys are the five per octave, whatever the octave', () => {
	assert.equal(isBlackKey(61), true);
	assert.equal(isBlackKey(60), false);
	assert.equal(isBlackKey(0), false);
	assert.equal(isBlackKey(1), true);
	assert.equal(isBlackKey(10), true);
	assert.equal(isBlackKey(11), false);
});
