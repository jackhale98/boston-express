<script lang="ts">
	// How far a company goes, for the front page: every city's three buildings to scale on one pavement, from the
	// rented room to headquarters downtown, over the city's own lines and the size of its ticket book. Every other
	// city stands at dusk. Drawn when the site is built (scripts/welcome/art.mjs), from the city packs.
	import { artFor } from '#lib/game/hq/frames.ts';
	import Front from '#lib/hq/art/Front.svelte';
	import { FRONT_HEIGHT } from '#lib/hq/art/scene.ts';

	interface Card {
		id: string;
		name: string;
		marks: { short: string; color: string; text: string }[];
		stations: number;
		allNight: boolean;
	}
	let { cities }: { cities: Card[] } = $props();
	const STAGES = [1, 2, 3] as const;
</script>

<div class="cities">
	{#each cities as c, n (c.id)}
		<article class:dusk={n % 2 === 1} class="hqa {c.id}">
			<div class="row" role="img" aria-label="{c.name}: a rented room, then a building of your own, then headquarters downtown">
				{#each STAGES as st (st)}
					{@const kind = artFor(c, st)}
					<div class="front" style="--h:{FRONT_HEIGHT[kind]}"><Front {kind} dusk={n % 2 === 1} lit={st} /></div>
				{/each}
			</div>
			<div class="under">
				<h3>{c.name}</h3>
				<p class="facts">{c.stations.toLocaleString('en-US')} stations{c.allNight ? ', trains all night' : ''}</p>
				<div class="marks" aria-hidden="true">
					{#each c.marks as m (m.short)}<span style="background:{m.color};color:{m.text}">{m.short}</span>{/each}
				</div>
			</div>
		</article>
	{/each}
</div>

<style>
	.cities {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 480px), 1fr));
	}
	article {
		display: flex;
		flex-direction: column;
		background: linear-gradient(#d4e0e2, #eef0e6 70%);
	}
	article.dusk {
		background: linear-gradient(#26334a, #4d5068 60%, #7a6266);
	}
	.row {
		flex: 1;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: calc(var(--u) * 5);
		padding: 26px 12px 0;
		--u: clamp(1.55px, 0.165vw, 2.6px);
	}
	.front {
		width: calc(var(--u) * 60);
		height: calc(var(--u) * var(--h));
	}
	.under {
		position: relative;
		padding: 26px 22px 24px;
		border-top: 2px solid #263238;
		background: #cdbd9f;
		color: #1d2a23;
		text-align: center;
	}
	.under::before {
		content: '';
		position: absolute;
		inset: 0 0 auto;
		height: 10px;
		background: repeating-linear-gradient(90deg, #8e4a3a 0 9px, #6e3528 9px 10px);
	}
	.nyc .under::before {
		background: repeating-linear-gradient(90deg, #7d8790 0 28px, #4d5459 28px 29px);
	}
	.dusk .under {
		background: #3d3733;
		color: #f0dc9c;
	}
	h3 {
		margin: 0;
		font: 800 2.4rem/1 var(--display);
	}
	.facts {
		margin: 4px 0 12px;
	}
	.marks {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 4px;
	}
	.marks span {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 24px;
		height: 24px;
		padding: 0 6px;
		box-sizing: border-box;
		border-radius: 12px;
		font: 800 0.8rem/1 var(--display);
	}
</style>
