<script lang="ts">
	// The trophy case: a medal for each line, a cup for each record; somebody who dusts them, and somebody who has come to
	// look. The founder's portrait keeps an eye on both.
	import { cat } from './Cast.svelte';
	import Folk from './Folk.svelte';
	import type { Scene } from './scene.ts';
	import { statue } from './Showpieces.svelte';

	let { sc, span, piece }: { sc: Scene; span: number; piece: boolean } = $props();
	const INK = '#263238';
	const LINES = ['#B0453A', '#3C6E96', '#2E6A4A', '#D49A2A'];
	const w = $derived(span >= 3 ? (piece ? 26 : 30) : 15);
	const mx = $derived(piece ? (span >= 4 ? -5 : span >= 3 ? -3 : -9.4) : 0);
	const n = (k: number) => Array.from({ length: Math.max(0, k) }, (_, i) => i);
</script>

{#snippet duster()}
	<g class="mv-sweep"><path d="M5.4 5 7 1.4" stroke={INK} stroke-width=".7" /><path d="M6.4 2.2Q4.6-1.6 7.2-2.8 10.2-2.6 9 .4 8.6 2.4 7.4 2.6Z" fill="#6A3F58" stroke={INK} stroke-width=".28" /><path d="M7 1.6Q6.8-.6 7.8-1.8M7.6 1.8Q8 .2 8.8-.6" stroke="#C9A4B8" stroke-width=".3" fill="none" /></g>
{/snippet}
{#snippet portrait(x: number)}
	<g transform="translate({x} 2.6)" stroke={INK} stroke-width=".32">
		<rect width="8.4" height="10.4" fill="#D9B66A" /><rect x="1" y="1" width="6.4" height="8.4" fill="#4A3528" />
		<path d="M1.4 9.4Q1.8 6.6 4.2 6.6T7 9.4Z" fill="#33403F" /><ellipse cx="4.2" cy="4.6" rx="1.7" ry="2" fill="#EBC09A" /><path d="M2.5 4Q2.3 2.2 4.2 2.2T5.9 4Q4.2 3-2.5 4Z" fill="none" stroke="none" />
		<path d="M2.4 4.2Q2.2 2 4.2 2T6 4.2L5.4 3.4H3Z" fill="#C9C4B6" /><path d="M2.8 5.6Q4.2 4.8 5.6 5.6 5 7 4.2 6.2 3.4 7 2.8 5.6Z" fill="#C9C4B6" stroke-width=".18" />
		<g class="mv-look"><circle cx="3.4" cy="4.4" r=".28" fill={INK} stroke="none" /><circle cx="4.7" cy="4.4" r=".28" fill={INK} stroke="none" /></g>
	</g>
{/snippet}

<g transform="translate({mx} 0)">
	<g stroke={INK} stroke-width=".35">
		<rect x={-w / 2} y="5" width={w} height="27" fill="#5E3C28" />
		<rect class="g" x={-w / 2 + 1} y="6" width={w - 2} height="20" opacity=".55" />
		<rect x={-w / 2 + 1} y="15.5" width={w - 2} height=".9" fill="#8A5A3C" /><rect x={-w / 2 + 1} y="26.5" width={w - 2} height="4.5" fill="#472D20" />
		<rect x={-w / 2 - 0.8} y="4" width={w + 1.6} height="1.2" fill="#3A2A22" />
	</g>
	<g stroke={INK} stroke-width=".25">
		{#each n(Math.min(sc.medals, Math.floor((w - 2) / 3.4))) as i (i)}
			{@const x = -w / 2 + 2.8 + i * 3.4}
			<path d="M{x - 0.7} 7l.7 3 .7-3Z" fill={LINES[i % 4]} /><circle cx={x} cy="11.6" r="1.4" fill="#D9B66A" />
		{/each}
		{#each n(Math.min(sc.records, Math.floor((w - 2) / 4))) as i (i)}
			{@const x = -w / 2 + 3 + i * 4}
			<path d="M{x - 1.5} 19.6q-1.3.4-.4 1.5M{x + 1.5} 19.6q1.3.4.4 1.5" fill="none" stroke="#D9B66A" stroke-width=".4" /><path d="M{x - 1.5} 18.8h3l-.4 2.6-.8.8v2h1v1.2h-2.6v-1.2h1v-2l-.8-.8Z" fill="#D9B66A" />
		{/each}
	</g>
	<path d="M{w / 2 - 5} 7.4 {w / 2 - 2} 13.6M{w / 2 - 3.4} 7 {w / 2 - 1.6} 10.6" stroke="#F3F4EC" stroke-width=".5" opacity=".7" />
</g>
{#if piece}{@render statue(span >= 4 ? 16 : span >= 3 ? 18 : 8.6)}{/if}
{#if span >= 4}{@render portrait(-34.4)}{#if !piece}{@render portrait(25.4)}{/if}{/if}
{#if span >= 2 && (!piece || span >= 3)}<Folk who="polisher" x={mx - w / 2 - 5.8} pose="reach" act="mv-breathe" holding={duster} />{/if}
{#if (span >= 2 && !piece) || span >= 4}<Folk who="boy" x={piece ? 29 : w / 2 + 5.6} size={0.82} pose="hip" flip act="mv-hop" />{/if}
{#if sc.cat === 'trophy'}{@render cat(mx - (span >= 3 ? 7 : 0), 4)}{/if}
