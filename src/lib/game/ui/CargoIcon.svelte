<script lang="ts" module>
	import type { CargoKind } from '#lib/game/meta.ts';

	/** One picture and one ink for each kind of cargo, used wherever the kind is shown. */
	export const CARGO_ICON: Record<CargoKind | 'mail', { icon: string; ink: string }> = {
		parcels: { icon: 'bag', ink: 'var(--ink)' },
		street: { icon: 'bus', ink: 'var(--ink)' },
		multidrop: { icon: 'mappin', ink: 'var(--ink)' },
		newspapers: { icon: 'newspaper', ink: 'var(--above)' },
		programmes: { icon: 'masks', ink: 'var(--above)' },
		fragile: { icon: 'jar', ink: 'var(--oxblood)' },
		vip: { icon: 'gem', ink: 'var(--oxblood)' },
		heavy: { icon: 'anvil', ink: 'var(--below)' },
		bulk: { icon: 'barrel', ink: 'var(--below)' },
		mainline: { icon: 'locomotive', ink: 'var(--below)' },
		perishables: { icon: 'fish', ink: 'var(--signal)' },
		harbor: { icon: 'anchor', ink: 'var(--harbor)' },
		mail: { icon: 'envelope', ink: 'var(--ink)' }
	};
</script>

<script lang="ts">
	import { ICONS } from '#lib/stamps.ts';

	let { kind, size = 30 }: { kind: CargoKind | 'mail'; size?: number } = $props();
	const spec = $derived(CARGO_ICON[kind] ?? CARGO_ICON.parcels);
</script>

<!-- A small rubber-stamp roundel: the same carved icons as the passport, in the kind's ink. -->
<svg class="cargo" viewBox="0 0 64 64" width={size} height={size} style:color={spec.ink} aria-hidden="true">
	<circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" stroke-width="2.4" />
	<g transform="translate(9 9) scale(0.72)">{@html ICONS[spec.icon] ?? ''}</g>
</svg>

<style>
	.cargo {
		flex: none;
		display: block;
	}
</style>
