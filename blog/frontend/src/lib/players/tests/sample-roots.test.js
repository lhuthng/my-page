import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRoots, rememberRoot, writeRoots } from '../sample-roots.js';

function fakeStorage(initial = null) {
	return {
		value: initial,
		getItem(key) {
			return key === 'sampler-roots' ? this.value : null;
		},
		setItem(key, value) {
			if (key === 'sampler-roots') this.value = value;
		}
	};
}

test('roots survive a round trip through storage', () => {
	const storage = fakeStorage();
	assert.deepEqual(readRoots(storage), {});

	const roots = rememberRoot(rememberRoot({}, 'piano_C4.wav', 60), 'pad.wav', 48);
	assert.equal(writeRoots(roots, storage), true);
	assert.deepEqual(readRoots(storage), { 'piano_C4.wav': 60, 'pad.wav': 48 });
});

test('remembering returns a new object rather than mutating', () => {
	const before = { 'a.wav': 60 };
	const after = rememberRoot(before, 'b.wav', 62);
	assert.deepEqual(before, { 'a.wav': 60 });
	assert.deepEqual(after, { 'a.wav': 60, 'b.wav': 62 });
	// A note outside the MIDI range is not a root; the mapping simply stays put.
	assert.deepEqual(rememberRoot(before, 'c.wav', 200), before);
	assert.deepEqual(rememberRoot(before, '', 60), before);
});

test('malformed stored entries are dropped, not thrown', () => {
	assert.deepEqual(readRoots(fakeStorage('not json')), {});
	assert.deepEqual(readRoots(fakeStorage('[1,2]')), {});
	assert.deepEqual(readRoots(fakeStorage('{"a.wav": 60, "b.wav": "x", "": 61, "c.wav": 200}')), {
		'a.wav': 60
	});
});

test('no storage at all is not an error', () => {
	assert.deepEqual(readRoots(null), {});
	assert.equal(writeRoots({ 'a.wav': 60 }, null), true);
	assert.deepEqual(readRoots(undefined), {});
});

test('storage that refuses to write reports the failure', () => {
	const storage = {
		getItem: () => null,
		setItem() {
			throw new Error('quota');
		}
	};
	assert.equal(writeRoots({ 'a.wav': 60 }, storage), false);
});
