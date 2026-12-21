<script lang="ts">
	// A finished shipment's trip, told again: the stations where things happened in a row, the crate stepping
	// from one beat to the next (by hand, or played), and each beat in a line of words with its clock time.
	import { network } from '../../network.svelte';
	import { beatClock, storyLines, type Shipment } from '../engine';
	import { cityPack } from '../meta';
	import { game } from '../store.svelte';
	import StoryGlyph from './StoryGlyph.svelte';
	import StoryStrip, { placeLines } from './StoryStrip.svelte';

	let { sh }: { sh: Shipment } = $props();

	const net = $derived(network.net!);
	const name = (id: string) => net.stations[id]?.name ?? id;
	const zone = $derived(cityPack(sh.city ?? game.state?.city).timezone);
	const lines = $derived(storyLines(net, sh));
	/** The stations where something happened, in the order the cargo came to them, from the pickup to the door. */
	const stations = $derived.by(() => {
		const out: string[] = [];
		for (const x of [sh.contract.from, ...lines.map((l) => l.station), sh.contract.to]) if (out.at(-1) !== x && !out.includes(x)) out.push(x);
		return out;
	});
	const placed = $derived(placeLines(stations, lines));
	let step = $state(0);
	let playing = $state(false);
	const cur = $derived(lines[Math.min(step, lines.length - 1)]);

	$effect(() => {
		if (!playing) return;
		const id = setInterval(() => {
			if (step >= lines.length - 1) playing = false;
			else step++;
		}, 1400);
		return () => clearInterval(id);
	});
	function play() {
		if (step >= lines.length - 1) step = 0;
		playing = !playing;
	}
	function go(to: number) {
		playing = false;
		step = Math.max(0, Math.min(lines.length - 1, to));
	}
	/** A mark tapped: the first beat at that station. */
	function pick(i: number) {
		const k = placed.findIndex((p, j) => p === i && lines[j].code !== 'k');
		if (k >= 0) go(k);
	}
	let all = $state(false);
</script>

{#if lines.length}
	<div class="trip-story">
		<StoryStrip
			{stations}
			{name}
			{lines}
			crates={cur ? [{ index: Math.max(0, placed[step]), title: 'The cargo' }] : []}
			via={sh.contract.via}
			active={step}
			onpick={pick}
			label="The trip from {name(sh.contract.from)} to {name(sh.contract.to)}, step {step + 1} of {lines.length}: {cur?.text}"
		/>
		{#if cur}
			<div class="now" aria-live="polite">
				<StoryGlyph line={cur} size={20} />
				<p>
					<span class="when small muted"><span class="num">{beatClock(cur, zone)}</span> at {name(cur.station)}</span>
					{cur.text}.
				</p>
			</div>
		{/if}
		<div class="controls">
			<button class="btn small" onclick={() => go(step - 1)} disabled={step === 0} aria-label="Back a step">◀</button>
			<button class="btn small play" onclick={play}>{playing ? 'Pause' : step >= lines.length - 1 ? 'Play again' : 'Play'}</button>
			<button class="btn small" onclick={() => go(step + 1)} disabled={step >= lines.length - 1} aria-label="Next step">▶</button>
			<span class="small muted num count">{step + 1} of {lines.length}</span>
			<button class="linkish small" onclick={() => (all = !all)} aria-expanded={all}>{all ? 'Fewer words' : 'Every step'}</button>
		</div>
		{#if all}
			<ol class="steps">
				{#each lines as l, k (k)}
					<li class:on={k === step}>
						<button onclick={() => go(k)}>
							<span class="t num small">{beatClock(l, zone)}</span>
							<StoryGlyph line={l} size={14} />
							<span><span class="where">{name(l.station)}:</span> {l.text}.</span>
						</button>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
{:else}
	<p class="small muted">This one was delivered before the office kept each trip’s story.</p>
{/if}

<style>
	.trip-story {
		margin: 6px 0 4px;
	}
	.now {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		min-height: 3.2em;
		margin: 4px 0 6px;
	}
	.now :global(.glyph) {
		margin-top: 2px;
	}
	.now p {
		margin: 0;
		line-height: 1.3;
	}
	.when {
		display: block;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.controls .play {
		min-width: 6.5em;
	}
	.count {
		margin-right: auto;
	}
	.linkish {
		background: none;
		border: 0;
		padding: 0;
		color: inherit;
		text-decoration: underline;
		text-decoration-color: var(--brass);
		text-underline-offset: 3px;
		cursor: pointer;
		font: inherit;
	}
	.steps {
		list-style: none;
		padding: 0;
		margin: 8px 0 0;
		border-top: 1px solid var(--rule);
	}
	.steps button {
		display: grid;
		grid-template-columns: 4.2em 16px 1fr;
		gap: 6px;
		align-items: start;
		width: 100%;
		padding: 4px 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
		line-height: 1.3;
	}
	.steps :global(.glyph) {
		margin-top: 2px;
	}
	.steps li.on button {
		font-weight: 600;
	}
	.where {
		color: var(--ink-2);
	}
	.t {
		color: var(--ink-2);
	}
</style>
