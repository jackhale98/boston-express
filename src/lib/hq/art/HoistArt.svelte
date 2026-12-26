<script lang="ts">
	// The hoist. 0: a rope and a hook between two posts, and somebody to haul on it. 1: a platform on iron rails under
	// a wheel. 2: a cage with a lattice gate and a dial, worked by a lever. 3: a winding engine at the foot, the cage
	// lit, an attendant in uniform. While something is loaded it goes up; the rest waits its turn.
	import { crate, sash, trunk } from './Bits.svelte';
	import { cat, fern } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { birdcage } from './Showpieces.svelte';

	let { sc, span, ny, piece }: { sc: Scene; span: number; ny: boolean; piece: boolean } = $props();
	const INK = '#263238';
	const l = $derived(sc.levels.hoist);
	const wide = $derived(span >= 2);
	const lit = $derived(l >= 3);
	/** The cat likes a ride, but not with freight. */
	const rides = $derived(sc.cat === 'hoist' && !sc.loading && l >= 1);
</script>

{#snippet sack(x: number, y: number)}
	<path d="M{x - 3.2} {y}v-3.4l1.2-2.2h4l1.2 2.2V{y}Z" fill="#CDBF9C" stroke={INK} stroke-width=".3" /><path d="M{x - 1.6} {y - 5.6}q1.6 1 3.2 0" fill="none" stroke="#8E4A3A" stroke-width=".7" />
{/snippet}
{#snippet nap()}<g transform="translate(-.4 24) scale(.82)">{@render cat(0, 0)}</g>{/snippet}

{#if wide && span >= 4}{@render sash(-34, 3, ny)}{/if}
{#if piece}
	{#if rides}
		{@render birdcage(false, true)}
		<g transform="translate(-.2 25.8) scale(.78)">{@render cat(0, 0)}</g>
	{:else}
		{@render birdcage(sc.loading)}
	{/if}
{:else if l === 0}
	<g stroke={INK} stroke-width=".3">
		<rect x="-7" y="0" width="1.8" height="32" fill="#8A5A3C" />
		<rect x="5.2" y="0" width="1.8" height="32" fill="#8A5A3C" />
		<rect x="-8" y="3.4" width="16" height="1.8" fill="#5E3C28" />
		<circle cx="0" cy="6.8" r="1.9" fill="#3B4246" /><circle cx="0" cy="6.8" r=".6" fill="#D9B66A" />
	</g>
	<path d={wide ? 'M-1.8 6.6-9.2 15.2V20Q-9.4 27-8.2 30.6T-11.6 31.4' : 'M-1.8 7C-2.4 14-3.4 20-5 23.4'} stroke={INK} stroke-width=".95" fill="none" /><path d={wide ? 'M-1.8 6.6-9.2 15.2V20Q-9.4 27-8.2 30.6T-11.6 31.4' : 'M-1.8 7C-2.4 14-3.4 20-5 23.4'} stroke="#C9A46E" stroke-width=".5" fill="none" />
	<g class={sc.loading ? 'mv-ride' : 'mv-hang'}>
		<path d="M1.8 7V16M1.8 16 4.2 19.4M1.8 16-.6 19.4" stroke="#8C7A5A" stroke-width=".5" fill="none" />
		{#if sc.loading}{@render crate(-1.4, 19.4, 6.4, 6)}{:else}{@render sack(1.8, 24.8)}{/if}
	</g>
{:else}
	<g stroke={INK} stroke-width=".3">
		<rect x="-6.8" y="0" width="1.4" height="32" fill="#3B4246" />
		<rect x="5.4" y="0" width="1.4" height="32" fill="#3B4246" />
		<path d="M-1.2 3.6V16M1.2 3.6V16" stroke="#8C7A5A" stroke-width=".4" />
	</g>
	{#if l === 1}
		{#if wide}<path d="M-2.2 2.8-9.2 15.2V20Q-9.4 27-8.2 30.6T-11.6 31.4" stroke={INK} stroke-width=".95" fill="none" /><path d="M-2.2 2.8-9.2 15.2V20Q-9.4 27-8.2 30.6T-11.6 31.4" stroke="#C9A46E" stroke-width=".5" fill="none" />{/if}
		<g stroke={INK} stroke-width=".3"><circle cx="0" cy="2.6" r="2.4" fill="#3B4246" /><circle cx="0" cy="2.6" r=".8" fill="#D9B66A" /></g>
	{/if}
	<g class={sc.loading ? 'mv-ride' : undefined}>
		<g stroke={INK} stroke-width=".3">
			{#if l === 1}
				<rect x="-5.4" y="15" width="10.8" height="1" fill="#3B4246" /><path d="M-5 16V24M5 16V24" stroke="#3B4246" stroke-width=".4" />
			{:else}
				<rect x="-5.4" y="13" width="10.8" height="11" fill={lit ? '#2E4A3A' : '#C9D1CF'} />
				<rect x="-5.4" y="13" width="10.8" height="1.4" fill={lit ? '#D9B66A' : '#3B4246'} />
				{#if lit}<rect x="-4.2" y="15.2" width="8.4" height="8.8" fill="#F2D88E" />{/if}
			{/if}
			<rect x="-5.4" y="24" width="10.8" height="1.4" fill="#8A5A3C" />
		</g>
		{#if sc.loading}{@render crate(-3.6, 17.4, 7.2, 6.6)}{:else if rides}{@render nap()}{:else}{@render sack(0, 24)}{/if}
		{#if l === 2}<path d="M-5 14.8 5 23.6M-5 23.6 5 14.8M-5 19.2-2.5 14.8M5 19.2 2.5 14.8M-5 19.2-2.5 23.6M5 19.2 2.5 23.6" stroke="#3B4246" stroke-width=".4" fill="none" />{/if}
	</g>
	{#if l >= 2}
		<!-- The dial over the shaft. -->
		<g stroke={INK} stroke-width=".3">
			<path d="M-4.4 9.6a4.4 4.4 0 0 1 8.8 0Z" fill="#D9B66A" /><path d="M-3.2 9.6a3.2 3.2 0 0 1 6.4 0Z" fill="#F7F3E6" />
			<path d="M0 9.5 {lit ? '1.9 7.4' : '-1.9 7.4'}" stroke="#B0453A" stroke-width=".7" stroke-linecap="round" />
			<rect x="-8.4" y="9.6" width="16.8" height="1.6" fill={lit ? '#8E2F2A' : '#8A5A3C'} />
		</g>
	{/if}
	{#if lit}
		<!-- The winding engine: a drum with the rope on it, and its red wheel. -->
		<g stroke={INK} stroke-width=".3">
			<rect x="-5.4" y="30.4" width="10.8" height="1.6" fill="#3B4246" /><rect x="-4.8" y="26.8" width="5" height="4" fill="#8C7A5A" />
			<path d="M-3.8 26.8v4M-2.8 26.8v4M-1.8 26.8v4M-.8 26.8v4" stroke="#5E3C28" stroke-width=".3" />
			<g class={sc.loading ? 'mv-reel' : undefined}><circle cx="2.7" cy="28.8" r="2.7" fill="#B0453A" /><circle cx="2.7" cy="28.8" r="1.6" fill="none" stroke="#D9B66A" stroke-width=".5" /><path d="M2.7 26.4V31.2M.3 28.8H5.1" stroke="#D9B66A" stroke-width=".4" /><circle cx="2.7" cy="28.8" r=".6" fill="#D9B66A" /></g>
		</g>
	{:else}
		<!-- The gate at the foot. -->
		<path d="M-5.4 26.5 5.4 32M-5.4 32 5.4 26.5M-5.4 29.25H5.4" stroke="#3B4246" stroke-width=".3" fill="none" />
	{/if}
{/if}
{#if wide}
	{#if !piece && l >= 2}
		<!-- The lever that works it. -->
		<g stroke={INK} stroke-width=".3"><path d="M-9.6 32V26.4" stroke-width="1.5" /><g transform="translate(-9.4 27)"><g class={sc.loading && l === 2 ? 'mv-lever' : undefined} style:--by={2}><path d="M0 0 1-5" stroke-width=".9" /><circle cx="1" cy="-5.2" r=".9" fill="#B0453A" /></g></g><rect x="-11" y="30.8" width="3" height="1.2" fill="#3B4246" /></g>
	{/if}
	{#if piece}
		<Folk who="liftboy" x={-14} pose="reach" act="mv-breathe" />
	{:else if l >= 3}
		<Folk who="liftboy" x={-13.6} pose="lean" act="mv-breathe" />
	{:else if l === 2}
		<Folk who="hoistman" x={-13.4} pose="lean" act={sc.loading ? 'mv-heave' : 'mv-breathe'} />
	{:else}
		<!-- Both hands on the rope, the near one hauling. -->
		<Folk who="hoistman" x={-13.5} pose="pull" act="mv-breathe" swing={sc.loading ? 'mv-haul' : ''} />
	{/if}
	{#if l >= 1}{@render crate(10.4, 25.6, 6.8, 6.4)}{/if}
	{#if l >= 2}{@render trunk(10.8, 21.2, 6, 4.4)}{/if}
	{#if span >= 4}
		<!-- Waiting their turn: a messenger on a trunk, a tall clock that goes on keeping time, a rocking horse. -->
		{@render trunk(-31, 26.8, 8, 5.2, '#3C5670')}
		<Folk who="boy" x={-27.4} foot={31.2} size={0.82} pose="sit" act="mv-breathe" />
		<g stroke={INK} stroke-width=".32" stroke-linejoin="round">
			<path d="M19.4 11.6Q22.4 7.4 25.4 11.6V17H19.4Z" fill="#6B4A3B" /><rect x="20.2" y="17" width="4.4" height="11" fill="#6B4A3B" /><path d="M19.2 28h6.4v4h-6.4Z" fill="#5E3C28" />
			<circle cx="22.4" cy="13.4" r="2.2" fill="#F7F3E6" stroke="#D9B66A" stroke-width=".5" /><path d="M22.4 13.4V11.8M22.4 13.4l1.1.6" stroke-width=".35" />
			<rect x="21.2" y="18.2" width="2.4" height="8.4" fill="#2B2321" />
			<g class="mv-pendulum"><path d="M22.4 18.4V23.6" stroke="#D9B66A" stroke-width=".35" /><circle cx="22.4" cy="24.2" r=".9" fill="#D9B66A" /></g>
		</g>
		<g transform="translate(31 32)"><g class="mv-stack" stroke={INK} stroke-width=".3" stroke-linejoin="round">
			<path d="M-4.4-1Q0 1 4.8-1" fill="none" stroke="#8E2F2A" stroke-width=".9" />
			<path d="M-2.8-.6-2-4.6M2.6-.6 1.6-4.6" stroke="#E8DDB5" stroke-width="1" />
			<path d="M-3-4.4Q-3.2-7 -1-7L1.2-7 2-10.4 4.6-9 4.4-7.8 3-7.8 2.4-4.6Q0-3.6-3-4.4Z" fill="#E8DDB5" /><path d="M-1.4-7.2H1L.8-5.6H-1.2Z" fill="#B0453A" /><path d="M2-10.6Q.4-9.6.8-7.2" stroke="#B5652B" stroke-width=".8" fill="none" /><path d="M-3-6.6Q-4.4-5.8-4-4" stroke="#B5652B" stroke-width=".8" fill="none" />
			<circle cx="3" cy="-9" r=".22" fill={INK} stroke="none" />
		</g></g>
		{#if l === 0 && !piece}{@render fern(14)}{/if}
	{/if}
	{#if sc.cat === 'hoist' && !rides}{@render cat(13.6, l >= 2 ? 21.2 : l >= 1 ? 25.6 : 32)}{/if}
{:else if sc.cat === 'hoist' && !rides}
	{@render cat(0, 32)}
{/if}
