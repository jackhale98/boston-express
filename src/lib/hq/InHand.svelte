<script lang="ts">
	// The job in the player's own hands, along the foot of every screen until it is handed over: what it is, where it
	// goes and how long is left. A tap opens its waybill, to say which train they're on or to check in.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { cargoTitle, carrying } from '#lib/game/engine/messenger.ts';
	import { cityPack } from '#lib/game/meta.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import CargoIcon from '#lib/game/ui/CargoIcon.svelte';
	import { jump } from '#lib/jump.svelte.ts';
	import { desk } from './desk.svelte.ts';
	import { ON_THE_WAY, pathOf } from './nav.ts';
	import { carryLeft } from './togo.ts';

	const sh = $derived(game.state ? carrying(game.state) : undefined);
	let now = $state(Date.now());
	$effect(() => {
		if (!sh) return;
		now = Date.now();
		const t = setInterval(() => (now = Date.now()), 10_000);
		return () => clearInterval(t);
	});
	/** Not while its waybill is open, nor over On the way's own list, where it stands first. */
	const listed = $derived(!!sh && !jump.shown && pathOf(page.url.hash) === '/on-the-way' && desk.cityOf(sh) === desk.city.id);
	const show = $derived(!!sh && jump.shown !== sh.id && !listed);
	const where = $derived.by(() => {
		if (!sh) return '';
		const city = desk.cityOf(sh);
		if (city !== desk.city.id) return cityPack(city).name;
		return sh.carry!.stage === 'pickup' ? `Pick up at ${desk.name(sh.contract.from)}` : `To ${desk.name(sh.contract.to)}`;
	});
	const left = $derived(sh ? carryLeft(sh, now) : 0);

	// Whatever stands clear of the tabs stands clear of this too (--nav-h).
	let height = $state(0);
	$effect(() => {
		document.documentElement.style.setProperty('--hand-h', `${show ? height : 0}px`);
		return () => document.documentElement.style.removeProperty('--hand-h');
	});
	function open() {
		jump.job = sh!.id;
		void goto(ON_THE_WAY);
	}
</script>

{#if show && sh}
	<button class="hand" type="button" onclick={open} bind:offsetHeight={height}>
		<CargoIcon kind={sh.contract.kind} size={30} />
		<span class="what"><b>{cargoTitle(sh.contract)}</b><span class="small">{where}</span></span>
		<span class="left num" class:over={left < 0}><b>{Math.abs(left)} min</b><span class="small">{left < 0 ? 'over' : 'left'}</span></span>
		<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 4l8 8-8 8" fill="none" stroke="currentColor" stroke-width="3" /></svg>
	</button>
{/if}

<style>
	.hand {
		flex: none;
		position: relative;
		z-index: 20;
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 56px;
		padding: 6px 12px;
		border: 0;
		border-top: 3px solid var(--brass);
		background: color-mix(in srgb, var(--lamp) 45%, var(--paper));
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	/* On a wide screen the tabs are at the top, so it stands on the screen's edge itself: clear of the home bar. */
	@media (min-width: 1000px) and (orientation: landscape) {
		.hand {
			padding-bottom: calc(6px + env(safe-area-inset-bottom));
		}
	}
	.what,
	.left {
		display: grid;
		line-height: 1.2;
		min-width: 0;
	}
	.what {
		flex: 1;
	}
	.what > * {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.left {
		flex: none;
		justify-items: end;
	}
	.left.over b {
		color: var(--oxblood);
	}
	svg {
		flex: none;
	}
</style>
