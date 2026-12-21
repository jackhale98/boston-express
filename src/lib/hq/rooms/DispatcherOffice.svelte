<script lang="ts">
	// The dispatcher's office: standing orders the office acts on while the player is away. Moved from the
	// Office's old Company tab.
	import { game } from '#lib/game/store.svelte.ts';
	import type { Rules } from '#lib/game/engine.ts';
	import { desk } from '../desk.svelte.ts';

	let rules = $state<Rules>({ reroute: false, liftOut: false, crowdLimit: null });
	$effect(() => {
		if (desk.s) rules = { ...desk.s.rules };
	});
</script>

<h2>Dispatcher rules</h2>
<label class="rule"><input type="checkbox" bind:checked={rules.reroute} /> Reroute around suspensions and closures by myself</label>
<label class="rule"><input type="checkbox" bind:checked={rules.liftOut} /> Keep heavy freight away from stations whose elevator fails</label>
<label class="rule">
	Skip trains fuller than
	<select bind:value={rules.crowdLimit}>
		<option value={null}>never skip</option>
		<option value={50}>50%</option>
		<option value={70}>70%</option>
		<option value={85}>85%</option>
	</select>
</label>
<button class="btn small" onclick={() => game.dispatch({ type: 'rules', rules: $state.snapshot(rules) as Rules })}>Save rules</button>

<style>
	select {
		padding: 6px;
		border: 2px solid var(--ink);
		background: var(--paper);
	}
	.rule {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 0;
	}
</style>
