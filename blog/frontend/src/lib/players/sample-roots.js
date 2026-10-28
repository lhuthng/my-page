/**
 * Remembering which note each sample file sits at.
 *
 * Drop the same multisample in twice and the mapping worked out last time is
 * back. The audio cannot be kept in a browser, but the file names can, and a
 * name is all the mapping needs.
 *
 * Storage is taken as an argument rather than reached for, so this reads the
 * same under a test as it does in a page.
 */

const STORAGE_KEY = 'sampler-roots';
/** Enough for a few big multisamples without letting the entry grow forever. */
const LIMIT = 400;

const isNote = (value) => Number.isInteger(value) && value >= 0 && value <= 127;

/** Every remembered `{ fileName: note }` pair, ignoring anything malformed. */
export function readRoots(storage) {
	const store = storage ?? safeStorage();
	try {
		const raw = store?.getItem(STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

		const roots = {};
		for (const [name, note] of Object.entries(parsed)) {
			if (name && isNote(note)) roots[name] = note;
		}
		return roots;
	} catch {
		// A private-mode quota, a hand-edited entry, no storage at all: a
		// forgotten mapping is not worth failing a page over.
		return {};
	}
}

/** Write `roots` back, keeping the most recently remembered pairs. */
export function writeRoots(roots, storage) {
	const store = storage ?? safeStorage();
	try {
		const entries = Object.entries(roots ?? {});
		const kept = entries.slice(Math.max(0, entries.length - LIMIT));
		store?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
		return true;
	} catch {
		return false;
	}
}

/** `roots` with `fileName` set to `note` — a new object, so a caller can diff or discard it. */
export function rememberRoot(roots, fileName, note) {
	if (!fileName || !isNote(note)) return { ...(roots ?? {}) };
	return { ...(roots ?? {}), [fileName]: note };
}

function safeStorage() {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
}
