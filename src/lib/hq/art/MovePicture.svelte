<script lang="ts">
	// Moving day in a picture: the building the company leaves, stepped back, and the one it goes into, to one scale so
	// a building is the same size in the picture it's moved into and the one it's moved out of. On the certificate
	// (`unveil`) the new front stands under its dust sheet and scaffold until they drop; its box never changes size.
	import type { CityPack } from '#lib/game/city/pack.ts';
	import type { Stage } from '#lib/game/engine/types.ts';
	import { artFor, frameFor } from '#lib/game/hq/frames.ts';
	import Front from './Front.svelte';
	import { FRONT_HEIGHT } from './scene.ts';

	let { city, from, to, scale = 1.7, unveil = false }: { city: CityPack; from: Stage; to: Stage; scale?: number; unveil?: boolean } = $props();
	const theme = $derived(frameFor(city, to).theme);
	const a = $derived(artFor(city, from));
	const b = $derived(artFor(city, to));
	const tall = $derived(Math.max(FRONT_HEIGHT[a], FRONT_HEIGHT[b]));
	const high = $derived(FRONT_HEIGHT[b]);
	const lifts = $derived(Array.from({ length: Math.floor(high / 14) }, (_, i) => high - 14 * (i + 1)));
</script>

<div class="fronts" class:nyc={theme === 'nyc'} aria-hidden="true" style:height="{tall * scale}px">
	<div class="f from" style:height="{(100 * FRONT_HEIGHT[a]) / tall}%"><Front kind={a} /></div>
	<svg class="arrow" viewBox="0 0 24 24"><path d="M3 12h16M13 6l6 6-6 6" /></svg>
	<div class="f to" style:height="{(100 * high) / tall}%">
		<Front kind={b} />
		{#if unveil}
			<svg class="sheet" viewBox="0 0 60 {high}" preserveAspectRatio="none">
				<path d="M0 {high}V3Q15 0 30 3T60 3V{high}Z" fill="#D9CDB0" stroke="#263238" stroke-width=".5" />
				<path d="M10 5V{high}M22 4V{high}M37 6V{high}M50 5V{high}" stroke="#B9A883" stroke-width=".8" />
				<g stroke="#8A6A44" stroke-width="1.3">
					<path d="M3 0V{high}M57 0V{high}" />
					{#each lifts as y (y)}<path d="M0 {y}H60" />{/each}
				</g>
			</svg>
		{/if}
	</div>
</div>

<style>
	.fronts {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: 10px;
		box-sizing: content-box;
		padding: 8px 0 0;
		border-bottom: 6px solid #8e4a3a;
	}
	.fronts.nyc {
		border-bottom-color: #7d8790;
	}
	.f {
		position: relative;
		height: 100%;
		display: flex;
		align-items: flex-end;
		overflow: hidden;
	}
	.f.from {
		opacity: 0.7;
	}
	.arrow {
		flex: none;
		width: 28px;
		align-self: center;
		fill: none;
		stroke: var(--ink);
		stroke-width: 2.4;
	}
	.sheet {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		animation: drop 0.9s 1.1s cubic-bezier(0.6, 0, 0.9, 0.6) both;
	}
	@keyframes drop {
		to {
			transform: translateY(102%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sheet {
			display: none;
		}
	}
</style>
