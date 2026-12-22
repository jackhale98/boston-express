<script lang="ts">
	// How a station's lines run through the service day, a row for each way they go: a strip of how often they leave, hour by hour,
	// and in words the hour picked on the slider (this one, to begin with).
	import type { ServiceHours } from '../schedule';
	import Chip from './Chip.svelte';
	import { hourWords, serviceWords } from '../servicehours';

	let { lines, hour }: { lines: { id: string; name: string; ways: { to: string; day: ServiceHours }[] }[]; hour: number } = $props();
	const days = $derived(lines.flatMap((l) => l.ways.map((w) => w.day)));
	/** The service day's hours, 4 am on: right round to 3 am where something runs all night. */
	const late = $derived(days.some((d) => d.counts[2] || d.counts[3]));
	const hours = $derived(Array.from({ length: late ? 24 : 22 }, (_, i) => (4 + i) % 24));
	const now = $derived(hours.indexOf(hour));
	let picked = $state<number | null>(null);
	const at = $derived(picked ?? Math.max(0, now));
	const top = $derived(Math.max(1, ...days.flatMap((d) => d.counts)));
	// By the square root, so a line every half hour can still be seen beside one every three minutes.
	const tall = (n: number) => (n ? Math.max(3, Math.sqrt(n / top) * 24) : 0);
	const words = $derived(`${hourWords(hours[at])} to ${hourWords((hours[at] + 1) % 24)}`);
</script>

<div class="day">
	<label class="pick">
		<span class="when big">{words}{#if at === now}<span class="now">now</span>{/if}</span>
		<input
			type="range"
			min="0"
			max={hours.length - 1}
			step="1"
			value={at}
			aria-label="Hour of the day"
			aria-valuetext={words}
			oninput={(e) => (picked = +e.currentTarget.value)}
		/>
	</label>
	<ul>
		{#each lines as l (l.id)}
			<li>
				<span class="chip"><Chip id={l.id} /></span>
				<div>
					{#each l.ways as w (w.to)}
						{@const s = serviceWords(w.day, hours[at])}
						<div class="way">
							<span class="to small"><span class="sr-only">{l.name} </span>{w.to}</span>
							<!-- The strip only shows what the slider and the words say. -->
							<svg viewBox="0 0 {hours.length * 10} 26" preserveAspectRatio="none" aria-hidden="true">
								<rect class="col" x={at * 10} y="0" width="10" height="26" />
								{#each hours as h, i (h)}
									{@const y = tall(w.day.counts[h])}
									{#if y}<rect class:on={i === at} class="bar" x={i * 10 + 1} y={26 - y} width="8" height={y} />{/if}
								{/each}
							</svg>
							<span class="often" class:none={s.none}>{s.text}</span>
						</div>
					{/each}
				</div>
			</li>
		{/each}
	</ul>
	<div class="axis small muted" aria-hidden="true">
		{#each hours as h, i (h)}{#if h % 6 === 0 && i < hours.length - 1}<span style:left="{((i + 0.5) / hours.length) * 100}%">{h === 12 ? 'noon' : hourWords(h)}</span>{/if}{/each}
	</div>
</div>

<style>
	.day {
		--chip: 52px;
		--often: 104px;
		--gap: 10px;
	}
	/* The hour stays in sight while a long list of lines goes by under it. */
	.pick {
		display: block;
		position: sticky;
		top: 0;
		background: var(--paper);
		padding-top: 6px;
	}
	.when {
		display: flex;
		align-items: baseline;
		gap: 8px;
		font-size: 1.15rem;
	}
	.now {
		font-family: var(--body);
		font-size: 0.8rem;
		color: var(--ink-2);
	}
	input {
		display: block;
		width: calc(100% - var(--chip) - var(--often) - 2 * var(--gap));
		margin: 0 0 0 calc(var(--chip) + var(--gap));
		height: 44px;
		accent-color: var(--brass);
		cursor: pointer;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: grid;
		grid-template-columns: var(--chip) minmax(0, 1fr);
		gap: var(--gap);
		padding: 8px 0;
		border-top: 1px solid var(--rule);
	}
	.way {
		display: grid;
		grid-template-columns: minmax(0, 1fr) var(--often);
		column-gap: var(--gap);
		align-items: end;
	}
	.way + .way {
		margin-top: 8px;
	}
	.to {
		grid-column: 1 / -1;
		color: var(--ink-2);
	}
	svg {
		width: 100%;
		height: 26px;
		display: block;
	}
	.bar {
		fill: var(--brass);
	}
	.bar.on {
		fill: var(--ink);
	}
	.col {
		fill: var(--rule);
		opacity: 0.5;
	}
	.often {
		font-family: var(--display);
		text-align: right;
		white-space: nowrap;
		line-height: 1.1;
	}
	.often.none {
		color: var(--ink-2);
	}
	.axis {
		position: relative;
		height: 20px;
		margin: 2px calc(var(--often) + var(--gap)) 0 calc(var(--chip) + var(--gap));
	}
	.axis span {
		position: absolute;
		transform: translateX(-50%);
		white-space: nowrap;
	}
</style>
