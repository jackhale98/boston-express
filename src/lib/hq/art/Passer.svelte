<script lang="ts">
	// Somebody on the street, facing right, their feet at y 32. Walking, or standing where they wait.
	import { wheel } from './Bits.svelte';
	import { balloon, canary, cello, goose, parasol, stack, terrier } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Act } from './street.ts';

	let { act, walk = true }: { act: Act; walk?: boolean } = $props();
	const INK = '#263238';
	const go = $derived(walk ? 'mv-bob' : 'mv-breathe');
</script>

{#snippet lead()}<path d="M5.4 5.2Q11 11 17.4 12.6" fill="none" stroke="#5E3C28" stroke-width=".35" />{/snippet}
{#snippet stick()}<path d="M5.4 4.6Q7.6 7.6 9.4 10.4" stroke="#8A6A44" stroke-width=".5" />{/snippet}
{#snippet pole()}
	<!-- The lamplighter's pole, its flame at the top, and the short ladder on the arm. -->
	<path d="M4.4 8.4 8.6-12" stroke="#8A6A44" stroke-width=".6" /><circle cx="8.8" cy="-13" r="2.6" fill="#F2C14E" opacity=".35" /><path d="M8-12.2Q7.8-13.8 8.8-15 9.8-13.8 9.6-12.2Z" fill="#F2C14E" stroke={INK} stroke-width=".22" />
{/snippet}

<svg viewBox="-26 -16 52 48" focusable="false" aria-hidden="true">
	{#if act === 'goose'}
		<Folk who="goose" x={0} pose="carry" {walk} act={go} holding={goose} />
	{:else if act === 'lady'}
		<Folk who="lady" x={0} pose="reach" {walk} act={go} holding={parasol} />
	{:else if act === 'boy'}
		<Folk who="boy" x={0} size={0.78} pose="hoist" {walk} act={go} holding={balloon} />
	{:else if act === 'cellist'}
		<Folk who="cellist" x={-2} pose="reach" {walk} act={go} holding={cello} />
	{:else if act === 'gran'}
		<Folk who="gran" x={0} size={0.92} pose="reach" {walk} act={go} holding={canary} />
	{:else if act === 'postie'}
		<Folk who="postie" x={0} pose="carry" {walk} act={go} holding={stack} />
	{:else if act === 'gent'}
		<!-- Being taken for a walk. -->
		<Folk who="client" x={-6} pose="reach" {walk} act={go} holding={lead} />
		<g class="mv-bob">{@render terrier(10)}</g>
	{:else if act === 'pram'}
		<Folk who="maid" x={-8} pose="reach" {walk} act={go} />
		<g class={walk ? 'mv-bob' : undefined} stroke={INK} stroke-width=".35">
			<path d="M-2.4 19.2 1.4 21.4" stroke-width=".7" /><path d="M1 21H13.6Q13 26.4 9 26.4H5Q1.6 26.4 1 21Z" fill="#3C5670" /><path d="M7.4 21Q7.4 14.6 13.6 15.4L13.8 21Z" fill="#2C4054" /><path d="M9.6 21 11 15.6M7.6 19.2 13.6 17.8" stroke-width=".25" />
			<circle cx="5.6" cy="19.9" r="1.7" fill="#F0C9A0" /><path d="M4 19.6Q4.2 17.8 5.8 18T7.2 19.4Z" fill="#F7F3E6" /><circle cx="6.1" cy="20" r=".22" fill={INK} stroke="none" />
		</g>
		<g class="mv-roll">{@render wheel(4, 28.9, 2.9)}</g><g class="mv-roll">{@render wheel(11, 28.9, 2.9)}</g>
	{:else if act === 'hoop'}
		<Folk who="groom" x={-4} size={0.74} pose="reach" {walk} act={go} holding={stick} />
		<g class="mv-roll"><circle cx="7" cy="27.4" r="4.4" fill="none" stroke={INK} stroke-width="1.1" /><circle cx="7" cy="27.4" r="4.4" fill="none" stroke="#C9A46E" stroke-width=".6" /><path d="M7 23v1.4" stroke="#B0453A" stroke-width=".8" /></g>
	{:else if act === 'wheel'}
		<!-- A penny-farthing, twenty years out of date and going well. -->
		<g class="mv-bob" stroke={INK} stroke-width=".7" fill="none"><path d="M2.6 24.6 1.6 16.4Q-6 17-9.4 29M1.6 16.4 2 13.7" /><path d="M1 13.9 4 13.1" stroke-width=".9" /></g>
		<g class="mv-roll">{@render wheel(-9.4, 29.4, 2.4)}</g>
		<g class="mv-roll">{@render wheel(2.6, 24.6, 7.2)}</g>
		<Folk who="chauffeur" x={-1.8} foot={22.6} size={0.86} pose="tap" act="mv-bob" />
	{:else if act === 'ladder'}
		<!-- One ladder, two opinions. -->
		<g class="mv-bob" stroke={INK} stroke-width=".3" fill="#C9B184"><path d="M-22 21.6H22V22.7H-22ZM-22 25.2H22V26.3H-22Z" />{#each [-19, -14, -9, -4, 1, 6, 11, 16, 20] as x (x)}<rect {x} y="22.7" width="1" height="2.5" />{/each}</g>
		<Folk who="decorator" x={-13} pose="carry" {walk} act={go} />
		<Folk who="docker" x={11} pose="carry" {walk} act={go} />
	{:else if act === 'lamps'}
		<Folk who="hoistman" x={0} pose="hoist" {walk} act={go} holding={pole} />
		<g transform="rotate(-8 -3 22)" stroke="#8A6A44" stroke-width=".7"><path d="M-7.4 13V30M-4.4 13V30M-7.4 16h3M-7.4 20h3M-7.4 24h3M-7.4 28h3" /></g>
	{:else}
		<!-- The tomcat from the next street. -->
		<g class="mv-bob" stroke={INK} stroke-width=".3" stroke-linejoin="round">
			<path class="mv-wag" d="M-5 26.4Q-8.4 25-7.6 20.4" fill="none" stroke="#2E3438" stroke-width="1.2" stroke-linecap="round" />
			<g class="mv-stride-b"><path d="M-3.6 28.4-4 32H-2.8L-2 28.4ZM3 28.4 2.6 32H3.8L4.4 28.4Z" fill="#20262A" /></g>
			<g class="mv-stride-a"><path d="M-4.4 28.4-4.8 32H-3.6L-2.8 28.4ZM3.8 28.4 3.6 32H4.8L5.2 28.4Z" fill="#2E3438" /></g>
			<path d="M-5.4 28.8Q-6 25 -2 25H3L5 23.6Q6 28.8 4.4 29.2-3 29.8-5.4 28.8Z" fill="#2E3438" />
			<path d="M4 24.8 4.2 20.6 5.6 21.8H7.4L8.6 20.6 9 24.4Q8.6 26.4 6.6 26.4T4 24.8Z" fill="#2E3438" /><circle cx="6.3" cy="23.8" r=".45" fill="#F2C14E" stroke="none" /><circle cx="8" cy="23.8" r=".45" fill="#F2C14E" stroke="none" />
		</g>
	{/if}
</svg>
