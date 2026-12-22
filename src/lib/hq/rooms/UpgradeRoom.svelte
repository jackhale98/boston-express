<script lang="ts">
	// A room that holds one improvement (porters, the depot, wagons, the hoist, the cold room).
	import type { UpgradeKey } from '#lib/game/engine.ts';
	import UpgradeRow from './UpgradeRow.svelte';

	let { upgrade }: { upgrade: UpgradeKey } = $props();
</script>

<UpgradeRow key={upgrade} open />
