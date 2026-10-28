<script>
	import { onMount } from 'svelte';
	import PianoKeys from '$lib/components/instrument/PianoKeys.svelte';
	import Slider from '$lib/components/ui/Slider.svelte';
	import { MidiSampler } from '$lib/players/MidiSampler.svelte.js';
	import { MidiInput, SUSTAIN_CC } from '$lib/players/MidiInput.svelte.js';
	import { midiToNoteName, zoneRange } from '$lib/players/sample-map.js';
	import { SITE_NAME } from '$lib/config/site.js';

	const sampler = new MidiSampler();
	const midi = new MidiInput({
		onNoteOn: (note, velocity) => sampler.noteOn(note, velocity),
		onNoteOff: (note) => sampler.noteOff(note),
		onControl: (controller, value) => {
			if (controller === SUSTAIN_CC) sampler.setSustain(value >= 64);
		}
	});

	/** The letter row, starting from the leftmost key on screen. */
	const COMPUTER_KEYS = {
		z: 0,
		s: 1,
		x: 2,
		d: 3,
		c: 4,
		v: 5,
		g: 6,
		b: 7,
		h: 8,
		n: 9,
		j: 10,
		m: 11,
		',': 12
	};

	let octaveShift = $state(0);
	let dragging = $state(false);
	let auditioning = $state(null);
	const held = new Map();

	const range = $derived(zoneRange(sampler.zones));
	// The zones decide how wide the board is; the octave buttons walk it up and
	// down so a one-shot can still be played far from its own root.
	const shown = $derived.by(() => {
		const low = Math.min(115, Math.max(0, range.low + octaveShift * 12));
		return { low, high: Math.max(low + 12, Math.min(127, range.high + octaveShift * 12)) };
	});
	const labels = $derived(
		Object.fromEntries(
			Object.entries(COMPUTER_KEYS).map(([key, offset]) => [shown.low + offset, key.toUpperCase()])
		)
	);

	const midiSummary = $derived(
		!midi.supported
			? 'No Web MIDI in this browser'
			: !midi.enabled
				? 'Not connected'
				: midi.connected
					? `${midi.devices.length} keyboard${midi.devices.length === 1 ? '' : 's'} ready`
					: 'Waiting for a keyboard'
	);

	function handleFiles(files) {
		// Loading is the gesture that lets the browser open the speakers, so the
		// drop that brings the samples in also turns the audio on.
		sampler.unlock();
		sampler.loadFiles(files);
	}

	function drop(event) {
		event.preventDefault();
		dragging = false;
		handleFiles(event.dataTransfer?.files);
	}

	function audition(zone) {
		if (auditioning) return;
		auditioning = zone.id;
		sampler.noteOn(zone.rootNote, 100);
		setTimeout(() => {
			sampler.noteOff(zone.rootNote);
			auditioning = null;
		}, 700);
	}

	function keyDown(event) {
		if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target;
		if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.isContentEditable)) {
			return;
		}
		// Lowercased so caps lock does not take the letter row away.
		const key = event.key.toLowerCase();
		const offset = COMPUTER_KEYS[key];
		if (offset === undefined || held.has(key)) return;
		event.preventDefault();
		const note = shown.low + offset;
		held.set(key, note);
		sampler.noteOn(note, 100);
	}

	function keyUp(event) {
		const key = event.key.toLowerCase();
		const note = held.get(key);
		if (note === undefined) return;
		held.delete(key);
		sampler.noteOff(note);
	}

	/** Losing focus mid-press would otherwise leave the note sounding forever. */
	function releaseKeys() {
		for (const note of held.values()) sampler.noteOff(note);
		held.clear();
	}

	onMount(() => {
		window.addEventListener('keydown', keyDown);
		window.addEventListener('keyup', keyUp);
		window.addEventListener('blur', releaseKeys);
		return () => {
			window.removeEventListener('keydown', keyDown);
			window.removeEventListener('keyup', keyUp);
			window.removeEventListener('blur', releaseKeys);
		};
	});
</script>

<svelte:head>
	<title>Sampler | {SITE_NAME}</title>
	<meta
		name="description"
		content="Play your own samples from a MIDI keyboard in the browser — one audio file per zone, no plugins, nothing uploaded."
	/>
</svelte:head>

<section class="w-full space-y-4 pb-8">
	<div class="rounded-xl bg-white p-4 drop-shadow-xl">
		<h1 class="text-2xl font-semibold">Sampler</h1>
		<p class="text-dark/70">
			Drop in samples you rendered yourself — a FLEX pack bounced to audio, a multisample, a single
			one-shot — and play them from your MIDI keyboard. Each file becomes a zone; keys you don't
			have a zone for borrow the nearest one at a different pitch.
		</p>
		<p class="mt-2 text-sm text-dark/60">
			Everything stays in this tab: the files are decoded locally and never uploaded.
		</p>
	</div>

	<div class="rounded-xl bg-white p-4 drop-shadow-xl">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 class="font-semibold">Sound</h2>
			<div class="flex items-center gap-2 text-sm">
				<span class="text-dark/60">Audio {sampler.audioState}</span>
				<button
					class="rounded-lg border border-dark/15 px-3 py-1 text-sm hover:bg-background/30"
					onclick={() => sampler.unlock()}
				>
					{sampler.audioState === 'running' ? 'Audio on' : 'Turn audio on'}
				</button>
			</div>
		</div>

		<label
			class="mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors {dragging
				? 'border-primary bg-primary/10'
				: 'border-dark/20 hover:bg-background/20'}"
			ondragover={(event) => {
				event.preventDefault();
				dragging = true;
			}}
			ondragleave={() => (dragging = false)}
			ondrop={drop}
		>
			<span class="font-medium">Drop audio files here</span>
			<span class="text-sm text-dark/60">
				.wav .mp3 .ogg .flac .m4a — several at once for a multisample
			</span>
			<span class="text-sm text-dark/60">
				Name a file after its note (
				<code>Piano_C4.wav</code>
				) and it lands on that key
			</span>
			<input
				type="file"
				accept="audio/*"
				multiple
				class="sr-only"
				onchange={(event) => handleFiles(event.currentTarget.files)}
			/>
		</label>

		<div class="mt-3 flex flex-wrap items-center gap-3">
			{#if sampler.hasSamples}
				<button
					class="rounded-lg border border-dark/15 px-4 py-2 text-sm hover:bg-background/30"
					onclick={() => sampler.clear()}
				>
					Clear {sampler.loadedCount} zone{sampler.loadedCount === 1 ? '' : 's'}
				</button>
			{/if}
			{#if sampler.loading && sampler.progress.total > 0}
				<div class="h-1.5 grow overflow-hidden rounded-full bg-dark/10">
					<div
						class="h-full bg-dark transition-all"
						style="width: {Math.round((sampler.progress.loaded / sampler.progress.total) * 100)}%"
					></div>
				</div>
			{/if}
		</div>

		{#if sampler.status}
			<p class="mt-3 text-sm text-dark/70">{sampler.status}</p>
		{/if}
		{#if sampler.error}
			<p class="mt-2 text-sm text-red-700">{sampler.error}</p>
		{/if}
	</div>

	<div class="rounded-xl bg-white p-4 drop-shadow-xl">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 class="font-semibold">MIDI keyboard</h2>
			<div class="flex flex-wrap items-center gap-2 text-sm">
				<span class="rounded-full bg-background/50 px-2 py-0.5 text-dark/70">{midiSummary}</span>
				{#if midi.enabled}
					<button
						class="rounded-lg border border-dark/15 px-3 py-1 hover:bg-background/30"
						onclick={() => midi.disconnect()}
					>
						Disconnect
					</button>
				{:else}
					<button
						class="rounded-lg bg-dark px-3 py-1 text-white disabled:opacity-50"
						disabled={!midi.supported}
						onclick={async () => {
							await midi.connect();
							await sampler.unlock();
						}}
					>
						Connect
					</button>
				{/if}
			</div>
		</div>

		{#if midi.devices.length > 0}
			<ul class="mt-3 flex flex-wrap gap-2 text-sm">
				{#each midi.devices as device (device.id)}
					<li class="rounded-lg bg-background/40 px-2 py-1">
						{device.name}{device.manufacturer ? ` · ${device.manufacturer}` : ''}
					</li>
				{/each}
			</ul>
		{/if}

		{#if midi.error}
			<p class="mt-2 text-sm text-red-700">{midi.error}</p>
		{/if}
		{#if !midi.supported}
			<p class="mt-2 text-sm text-dark/60">
				Safari has no Web MIDI, so a keyboard cannot reach this page there. The piano keys below and
				the letter row still play.
			</p>
		{/if}

		<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-dark/70">
			{#if midi.last}
				<span>
					Last: <strong>{midiToNoteName(midi.last.note)}</strong>
					· note {midi.last.note} · velocity {midi.last.velocity}
				</span>
			{:else}
				<span>Play something on the keyboard…</span>
			{/if}
			{#if sampler.sustain}
				<span class="rounded-full bg-primary/30 px-2 py-0.5">Sustain held</span>
			{/if}
			{#if sampler.activeNotes.length > 0}
				<span class="text-dark/60">
					Sounding: {sampler.activeNotes.map((note) => midiToNoteName(note)).join(' ')}
				</span>
			{/if}
		</div>
	</div>

	<div class="rounded-xl bg-white p-4 drop-shadow-xl">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 class="font-semibold">Keyboard</h2>
			<div class="flex items-center gap-2 text-sm">
				<span class="text-dark/60">{midiToNoteName(shown.low)} – {midiToNoteName(shown.high)}</span>
				<button
					class="rounded-lg border border-dark/15 px-3 py-1 hover:bg-background/30 disabled:opacity-40"
					disabled={shown.low <= 0}
					onclick={() => (octaveShift -= 1)}
				>
					− octave
				</button>
				<button
					class="rounded-lg border border-dark/15 px-3 py-1 hover:bg-background/30 disabled:opacity-40"
					disabled={shown.high >= 127}
					onclick={() => (octaveShift += 1)}
				>
					+ octave
				</button>
			</div>
		</div>

		<div class="mt-3 overflow-x-auto">
			<PianoKeys
				low={shown.low}
				high={shown.high}
				active={sampler.activeNotes}
				{labels}
				onNoteOn={(note, velocity) => sampler.noteOn(note, velocity)}
				onNoteOff={(note) => sampler.noteOff(note)}
			/>
		</div>

		<p class="mt-2 text-sm text-dark/60">
			Click the keys, or play the letter row above them (Z–M is an octave from the leftmost key).
		</p>
	</div>

	<div class="rounded-xl bg-white p-4 drop-shadow-xl">
		<h2 class="font-semibold">Controls</h2>
		<div class="mt-3 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
			<label class="flex flex-col gap-1 text-sm">
				<span class="flex items-center justify-between gap-3">
					<span class="font-medium">Volume</span>
					<span class="tabular-nums text-dark/60">{Math.round(sampler.volume * 100)}%</span>
				</span>
				<Slider min="0" max="1" step="0.01" bind:value={sampler.volume} />
			</label>
			<label class="flex flex-col gap-1 text-sm">
				<span class="flex items-center justify-between gap-3">
					<span class="font-medium">Attack</span>
					<span class="tabular-nums text-dark/60">{sampler.attack.toFixed(3)}s</span>
				</span>
				<Slider min="0.001" max="2" step="0.001" bind:value={sampler.attack} />
			</label>
			<label class="flex flex-col gap-1 text-sm">
				<span class="flex items-center justify-between gap-3">
					<span class="font-medium">Release</span>
					<span class="tabular-nums text-dark/60">{sampler.release.toFixed(2)}s</span>
				</span>
				<Slider min="0.01" max="4" step="0.01" bind:value={sampler.release} />
			</label>
			<label class="flex flex-col gap-1 text-sm">
				<span class="flex items-center justify-between gap-3">
					<span class="font-medium">Tune</span>
					<span class="tabular-nums text-dark/60">{sampler.tune} cents</span>
				</span>
				<Slider min="-100" max="100" step="1" bind:value={sampler.tune} />
			</label>
		</div>

		<div class="mt-4 flex flex-wrap items-center gap-4 text-sm">
			<label class="flex items-center gap-2">
				<input
					type="checkbox"
					class="accent-primary h-4 w-4"
					bind:checked={sampler.velocitySensitive}
				/>
				<span>Velocity affects level</span>
			</label>
			<label class="flex items-center gap-2">
				<input
					type="checkbox"
					class="accent-primary h-4 w-4"
					checked={sampler.sustain}
					onchange={(event) => sampler.setSustain(event.currentTarget.checked)}
				/>
				<span>Sustain, as if the pedal were down</span>
			</label>
			<button
				class="rounded-lg border border-dark/15 px-3 py-1 hover:bg-background/30"
				onclick={() => sampler.allNotesOff()}
			>
				All notes off
			</button>
		</div>
	</div>

	<div class="rounded-xl bg-white p-4 drop-shadow-xl">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 class="font-semibold">Zones</h2>
			{#if sampler.zones.length > 0}
				<button
					class="rounded-lg border border-dark/15 px-3 py-1 text-sm hover:bg-background/30"
					onclick={() => sampler.resetRoots()}
				>
					Re-read file names
				</button>
			{/if}
		</div>

		{#if sampler.zones.length === 0}
			<p class="mt-2 text-sm text-dark/60">
				No zones yet. A zone is one sample at one root note; its root is where the recording plays
				back at its own pitch.
			</p>
		{:else}
			<ul class="mt-3 divide-y divide-background">
				{#each sampler.zones as zone (zone.id)}
					<li class="flex flex-wrap items-center gap-3 py-2">
						<span class="min-w-0 grow truncate text-sm" title={zone.name}>{zone.name}</span>
						<span
							class="rounded-full px-2 py-0.5 text-xs {zone.detected
								? 'bg-accent-green/20 text-accent-green-dark'
								: 'bg-background/60 text-dark/60'}"
						>
							{zone.detected ? 'from file name' : 'auto'}
						</span>
						<div class="flex items-center gap-1">
							<button
								class="rounded-md border border-dark/15 px-2 py-0.5 text-sm hover:bg-background/30"
								aria-label="Down a semitone"
								onclick={() => sampler.shiftRoot(zone.id, -1)}
							>
								−
							</button>
							<span class="w-12 text-center text-sm font-semibold tabular-nums">
								{midiToNoteName(zone.rootNote)}
							</span>
							<button
								class="rounded-md border border-dark/15 px-2 py-0.5 text-sm hover:bg-background/30"
								aria-label="Up a semitone"
								onclick={() => sampler.shiftRoot(zone.id, 1)}
							>
								+
							</button>
						</div>
						<button
							class="rounded-md border border-dark/15 px-3 py-0.5 text-sm hover:bg-background/30 disabled:opacity-40"
							disabled={auditioning !== null}
							onclick={() => audition(zone)}
						>
							{auditioning === zone.id ? 'Playing…' : 'Hear it'}
						</button>
					</li>
				{/each}
			</ul>
			<p class="mt-3 text-sm text-dark/60">
				Root notes are remembered per file name, so dropping the same set again brings your mapping
				back.
			</p>
		{/if}
	</div>
</section>
