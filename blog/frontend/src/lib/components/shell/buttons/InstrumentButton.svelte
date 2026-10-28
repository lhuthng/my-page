<script>
	let { fill, ...rest } = $props();
</script>

<button {...rest}>
	<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" {fill}>
		<path
			fill-rule="evenodd"
			clip-rule="evenodd"
			d="M4 5C4 3.89543 4.89543 3 6 3H18C19.1046 3 20 3.89543 20 5V19C20 20.1046 19.1046 21 18 21H6C4.89543 21 4 20.1046 4 19V5ZM6 5H18V11H6V5ZM8 7V9H10V7H8ZM12 7V9H14V7H12ZM16 7V9H18V7H16ZM10 13H14V19H10V13Z"
		/>
	</svg>
</button>

<style lang="postcss">
	@reference "../../../../app.css";

	button {
		@apply not-disabled:hover:cursor-pointer;
	}
</style>
