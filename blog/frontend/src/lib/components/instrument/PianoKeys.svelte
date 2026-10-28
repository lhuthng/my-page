<script>
	import { isBlackKey, midiToNoteName } from '$lib/players/sample-map.js';

	let {
		low = 48,
		high = 72,
		/** Notes currently sounding, lit up here. */
		active = [],
		/** Note number → the computer key that plays it, shown on the key. */
		labels = {},
		onNoteOn,
		onNoteOff
	} = $props();

	const notes = $derived(
		Array.from(
			{ length: Math.max(0, Math.round(high) - Math.round(low) + 1) },
			(_, i) => Math.round(low) + i
		)
	);
	const whites = $derived(notes.filter((note) => !isBlackKey(note)));
	const activeSet = $derived(new Set(active));

	/**
	 * Black keys are drawn over the seam between two white keys, so each one
	 * needs the index of the white key to its right rather than a slot of its
	 * own. The clamps keep the ends of the range inside the drawn board.
	 */
	const blacks = $derived(
		whites.length === 0
			? []
			: notes
					.filter((note) => isBlackKey(note))
					.map((note) => {
						const seam = whites.findIndex((white) => white > note);
						const at = seam === -1 ? whites.length : seam;
						return {
							note,
							left: Math.min(Math.max(at - 0.3, 0), whites.length - 0.6) * (100 / whites.length),
							width: 60 / whites.length
						};
					})
	);

	const press = (event, note) => {
		event.preventDefault();
		event.currentTarget.setPointerCapture?.(event.pointerId);
		onNoteOn?.(note, 100);
	};

	const release = (note) => onNoteOff?.(note);
</script>

{#if whites.length > 0}
	<div class="relative h-32 w-full min-w-[32rem] touch-none select-none sm:min-w-0">
		<div class="flex h-full gap-px">
			{#each whites as note (note)}
				<button
					type="button"
					aria-label={midiToNoteName(note)}
					class="relative flex-1 rounded-b-md border border-dark/15 bg-white transition-colors duration-75 hover:bg-background/40 {activeSet.has(
						note
					)
						? 'bg-primary/40'
						: ''}"
					onpointerdown={(event) => press(event, note)}
					onpointerup={() => release(note)}
					onpointercancel={() => release(note)}
				>
					<span class="absolute inset-x-0 bottom-1 text-center text-xs text-dark/50">
						{labels[note] ?? (note % 12 === 0 ? midiToNoteName(note) : '')}
					</span>
				</button>
			{/each}
		</div>

		<!-- Black keys sit on top of the board so a press reaches them, not the white key under -->
		{#each blacks as key (key.note)}
			<button
				type="button"
				aria-label={midiToNoteName(key.note)}
				style="left: {key.left}%; width: {key.width}%"
				class="absolute top-0 h-20 rounded-b-md border border-dark/30 transition-colors duration-75 {activeSet.has(
					key.note
				)
					? 'bg-primary'
					: 'bg-dark hover:bg-dark/80'}"
				onpointerdown={(event) => press(event, key.note)}
				onpointerup={() => release(key.note)}
				onpointercancel={() => release(key.note)}
			>
				<span class="absolute inset-x-0 bottom-1 text-center text-xs text-white/70">
					{labels[key.note] ?? ''}
				</span>
			</button>
		{/each}
	</div>
{/if}
