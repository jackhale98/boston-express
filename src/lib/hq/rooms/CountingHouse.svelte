<script lang="ts">
	// The counting house: the charter ladder as a line of stations (a tap on one shows it; the next one's needs and the
	// Commission's logbook under it), Insurance, the company's rank on its way to the next, this week's profit day by
	// day, and its history as marks along a dated line. The trophy case keeps the milestones still to win.
	import { tick } from 'svelte';
	import { CAREER, careerProfit, careerRank, goodDays, logbookFor, progressOf } from '#lib/game/engine.ts';
	import { MILESTONES } from '#lib/game/company.ts';
	import { weekOf } from '#lib/game/meta.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import { routeById, network } from '#lib/network.svelte.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { desk } from '../desk.svelte.ts';
	import UpgradeRow from './UpgradeRow.svelte';

	const s = $derived(desk.s!);
	const city = $derived(desk.city);
	const office = $derived(desk.office);
	const tier = $derived(desk.tier);
	const others = $derived(desk.others);
	const home = $derived(desk.home);
	const prog = $derived(progressOf(s, city.id));
	const good = $derived(goodDays(s, city.id));
	const needWords: Record<string, string> = {
		deliveries: 'deliveries',
		onTime: 'on time',
		repTotal: 'reputation',
		lines: 'lines used',
		mailRuns: 'mail runs',
		rescues: 'rescue jobs',
		medals: 'line medals'
	};
	const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

	// ---- the charters: held, the next, and those to come ----
	const ladder = $derived(city.ladder);
	const nextAt = $derived(office ? (tier + 1 < ladder.length ? tier + 1 : -1) : 0);
	const stateOf = (i: number) => (office && i <= tier ? 'held' : i === nextAt ? 'next' : 'ahead');
	const STATE_WORDS = { held: 'Held', next: 'Next', ahead: 'To come' } as const;
	let picked = $state<number | null>(null);
	// The city or the charter changed: back to the next one.
	$effect(() => {
		void city.id;
		void tier;
		picked = null;
	});
	const shown = $derived(picked ?? (nextAt >= 0 ? nextAt : ladder.length - 1));
	const charter = $derived(ladder[shown]);
	const needs = $derived.by(() => {
		if (!office || shown !== nextAt || !prog) return [];
		const out = Object.entries(charter.need).map(([k, v]) => ({ k, label: needWords[k] ?? k, have: Math.min(prog[k as keyof typeof prog], v as number), need: v as number }));
		if (charter.days) out.push({ k: 'days', label: 'on-time days', have: Math.min(good, charter.days), need: charter.days });
		return out;
	});
	const logbook = $derived(office && shown === nextAt && charter.logbook?.length ? logbookFor(s, city, shown) : []);

	// ---- the rank ----
	const lifetime = $derived.by(() => {
		void s.ledger.length;
		return careerProfit(s);
	});
	const career = $derived(careerRank(lifetime));
	const rankShare = $derived(career.next ? Math.max(0, Math.min(1, (lifetime - career.rank.min) / (career.next.min - career.rank.min))) : 1);

	// ---- this week, day by day since Monday ----
	const week = $derived(desk.week);
	const DAY_LETTERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
	const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
	const days = $derived.by(() => {
		void s.ledger.length;
		const today = game.day;
		if (!today) return [];
		const monday = weekOf(today);
		return DAY_LETTERS.map((label, i) => {
			const d = new Date(monday + 'T12:00:00Z');
			d.setUTCDate(d.getUTCDate() + i);
			const day = d.toISOString().slice(0, 10);
			const rows = s.ledger.filter((l) => l.day === day);
			return { day, label, name: DAY_NAMES[i], profit: Math.round(rows.reduce((a, l) => a + l.payout - l.tariff, 0)), future: day > today, today: day === today };
		});
	});
	let chartW = $state(340);
	const CH = { top: 20, plot: 84, bottom: 22 };
	const chart = $derived.by(() => {
		const hi = Math.max(1, ...days.map((d) => d.profit));
		const lo = Math.min(0, ...days.map((d) => d.profit));
		const span = hi - lo;
		const base = CH.top + (CH.plot * hi) / span;
		const slot = chartW / 7;
		const bw = Math.min(30, slot * 0.56);
		return {
			base,
			slot,
			bw,
			bars: days.map((d, i) => {
				const h = (CH.plot * Math.abs(d.profit)) / span;
				return { ...d, x: i * slot + (slot - bw) / 2, cx: i * slot + slot / 2, y: d.profit >= 0 ? base - h : base, h };
			})
		};
	});
	const short = (n: number) => (Math.abs(n) >= 10_000 ? `${n < 0 ? '−' : ''}$${(Math.abs(n) / 1000).toFixed(1).replace(/\.0$/, '')}k` : money(n));

	// ---- the company's history: the milestones won, a mark for each day along a dated line ----
	const zone = $derived(city.timezone);
	const dateKey = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
	const dateShort = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone });
	const dateLong = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone });
	const history = $derived.by(() => {
		const at = new Map(s.milestones.map((m) => [m.id, m.t]));
		return { done: MILESTONES.filter((m) => at.has(m.id)).map((m) => ({ ...m, t: at.get(m.id)! })).sort((a, b) => a.t - b.t) };
	});
	/** Each day with a milestone, oldest first, placed along the line: farther apart the more days between. */
	const marks = $derived.by(() => {
		const out: { key: string; t: number; items: typeof history.done; x: number }[] = [];
		for (const m of history.done) {
			const key = dateKey(m.t);
			if (out.at(-1)?.key === key) out.at(-1)!.items.push(m);
			else out.push({ key, t: m.t, items: [m], x: 0 });
		}
		let x = 34;
		out.forEach((g, i) => {
			if (i) x += Math.max(64, Math.min(150, 64 + 6 * Math.round((Date.parse(g.key) - Date.parse(out[i - 1].key)) / 86_400_000)));
			g.x = x;
		});
		return out;
	});
	const lineW = $derived((marks.at(-1)?.x ?? 0) + 40);
	/** As tall as the tallest pile of marks on one day (four at most, then a count). */
	const pileH = $derived(Math.min(5, Math.max(1, ...marks.map((g) => g.items.length))));
	let pickedDay = $state<string | null>(null);
	const day = $derived(marks.find((g) => g.key === pickedDay) ?? marks.at(-1) ?? null);
	let strip = $state<HTMLElement>();
	// Newest in view.
	$effect(() => {
		void marks.length;
		if (strip) tick().then(() => strip && (strip.scrollLeft = strip.scrollWidth));
	});
</script>

<!-- ---- The charters ---- -->
<div class="sec-head">
	<h2 id="charters">{others.length && (view.id !== home.id || Object.keys(s.offices).length) ? `Charters in ${city.name}` : 'Charters'}</h2>
	<span class="figure small">{#if office}<b class="num">{tier + 1}</b> of <span class="num">{ladder.length}</span> held{:else}No office here{/if}</span>
</div>
<ol class="track" aria-label="The charter ladder">
	{#each ladder as t, i (t.name)}
		{@const st = stateOf(i)}
		<li class={st} class:here={office && i === tier} class:lit={office && i < tier}>
			<button aria-label="{t.name}, {STATE_WORDS[st].toLowerCase()}" aria-pressed={shown === i} onclick={() => (picked = i)}>
				<span class="stop" aria-hidden="true"></span>
			</button>
		</li>
	{/each}
</ol>
<div class="charter" class:next={shown === nextAt}>
	<div class="c-top">
		<b class="c-name">{charter.name}</b>
		<span class="tag {stateOf(shown)} small">{STATE_WORDS[stateOf(shown)]}</span>
	</div>
	{#if charter.blurb}<p class="small c-blurb">{charter.blurb}</p>{/if}
	{#if needs.length}
		<ul class="needs" aria-label="What {charter.name} needs">
			{#each needs as n (n.k)}
				<li class="need" class:met={n.have >= n.need} aria-label="{n.have} of {n.need} {n.label}">
					<span class="small">{n.label}</span>
					<span class="bar" aria-hidden="true"><span style:width="{(100 * n.have) / n.need}%"></span></span>
					<span class="small num" aria-hidden="true">{n.have.toLocaleString('en-US')}/{n.need.toLocaleString('en-US')}</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if logbook.length}
		<!-- The Commission's logbook: each entry met in person or at the desk; a tap says how. -->
		<h3 class="small lb-head">The Commission’s logbook</h3>
		<ul class="logbook">
			{#each logbook as e (e.id)}
				<li class:done={e.done}>
					<details>
						<summary>
							<span class="lb-mark" aria-hidden="true"></span>
							<b class="small lb-name">{e.name}</b>
							<span class="small num lb-count">{e.done ? 'entered' : `${e.have} of ${e.need} ${e.unit}`}</span>
							<span class="more" aria-hidden="true"></span>
						</summary>
						<div class="lb-how">
							{#if e.each}<span class="small">{e.each}:</span>{/if}
							{#if e.field}<span class="small">In person: {e.field}.</span>{/if}
							<span class="small">{e.field ? 'Or at the desk' : 'At the desk'}: {e.desk}.</span>
							{#if e.best}<span class="small muted">Furthest so far: {routeById(network.net!, e.best.route)?.name ?? e.best.route}, {e.best.days} of {e.best.of} days.</span>{/if}
						</div>
					</details>
				</li>
			{/each}
		</ul>
	{/if}
	<details class="rules">
		<summary class="small">The rules</summary>
		<p class="small">{charter.rule}</p>
	</details>
</div>

<!-- ---- Insurance ---- -->
<div class="insurance"><UpgradeRow key="insurance" /></div>

<!-- ---- The rank ---- -->
<div class="sec-head">
	<h2>Your rank</h2>
	<span class="figure small"><b class="num">{career.index + 1}</b> of <span class="num">{CAREER.length}</span></span>
</div>
<div
	class="rank"
	role="img"
	aria-label="{career.rank.name}, on {money(lifetime)} of lifetime profit.{career.next ? ` ${money(career.toNext)} more makes ${career.next.name}${career.next.perk ? `: ${career.next.perk}` : ''}.` : ' The top rank.'}"
>
	<div class="r-names" aria-hidden="true">
		<b class="r-now">{career.rank.name}</b>
		{#if career.next}<span class="r-next">{career.next.name}</span>{/if}
	</div>
	<div class="r-bar" aria-hidden="true"><span style:width="{rankShare * 100}%"></span></div>
	<div class="r-figs small" aria-hidden="true">
		<span><b class="num">{money(lifetime)}</b> lifetime profit</span>
		{#if career.next}<span><b class="num">{money(career.toNext)}</b> to go</span>{:else}<span>Top rank</span>{/if}
	</div>
	{#if career.next?.perk}<p class="r-perk small" aria-hidden="true"><span class="muted">Next:</span> {career.next.perk}</p>{/if}
</div>
<details class="ranks">
	<summary class="small">All ranks</summary>
	<table class="small">
		<tbody>
			{#each CAREER as r, i (r.name)}
				<tr class:held={i <= career.index}>
					<th scope="row">{r.name}</th>
					<td class="num">{r.min ? money(r.min) : 'Start'}</td>
					<td>{r.perk ?? ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</details>

<!-- ---- This week ---- -->
<h2>This week</h2>
<div class="figs">
	<div><span class="big num">{money(week)}</span><span class="small muted">since Monday</span></div>
	<div class="best"><span class="mid num">{s.bestWeek ? money(s.bestWeek) : '—'}</span><span class="small muted">best week</span></div>
</div>
{#if days.length}
	<figure class="week" bind:clientWidth={chartW}>
		<svg width={chartW} height={CH.top + CH.plot + CH.bottom} viewBox="0 0 {chartW} {CH.top + CH.plot + CH.bottom}" role="img" aria-label="Profit each day this week">
			<line x1="0" x2={chartW} y1={chart.base} y2={chart.base} class="base" />
			{#each chart.bars as b (b.day)}
				{#if !b.future && b.profit !== 0}
					<rect x={b.x} y={b.y} width={chart.bw} height={Math.max(2, b.h)} rx="3" class="bar-mark" class:neg={b.profit < 0} />
				{/if}
				{#if !b.future}
					<text x={b.cx} y={b.profit < 0 ? Math.min(b.y + b.h + 14, CH.top + CH.plot + 4) : b.y - 5} text-anchor="middle" class="val">{b.profit ? short(b.profit) : '0'}</text>
				{/if}
				<text x={b.cx} y={CH.top + CH.plot + CH.bottom - 4} text-anchor="middle" class="day" class:today={b.today} class:future={b.future}>{b.label}</text>
			{/each}
		</svg>
		<table class="sr-only">
			<caption>Profit each day this week</caption>
			<tbody>
				{#each days.filter((d) => !d.future) as d (d.day)}
					<tr><th scope="row">{d.name}{d.today ? ', today' : ''}</th><td>{money(d.profit)}</td></tr>
				{/each}
			</tbody>
		</table>
	</figure>
{/if}

<!-- ---- The company's history ---- -->
<div class="sec-head">
	<h2>Company history</h2>
	{#if history.done.length}<span class="figure small"><b class="num">{history.done.length}</b> {history.done.length === 1 ? 'milestone' : 'milestones'}</span>{/if}
</div>
{#if history.done.length}
	<div class="strip" bind:this={strip} style:--pile={pileH}>
		<ol class="timeline" style:width="{lineW}px" aria-label="Milestones by date">
			{#each marks as g (g.key)}
				<li style:left="{g.x}px">
					<button
						aria-label="{dateLong(g.t)}: {g.items.map((m) => m.text).join(', ')}"
						aria-pressed={day?.key === g.key}
						onclick={() => (pickedDay = g.key)}
					>
						<span class="pile" aria-hidden="true">
							{#each g.items.slice(0, 4) as m (m.id)}<span class="gem"></span>{/each}
							{#if g.items.length > 4}<span class="plus small">+{g.items.length - 4}</span>{/if}
						</span>
						<span class="tick" aria-hidden="true"></span>
						<span class="when small num" aria-hidden="true">{dateShort(g.t)}</span>
					</button>
				</li>
			{/each}
		</ol>
	</div>
	{#if day}
		<div class="moment" aria-live="polite">
			<b class="small">{dateLong(day.t)}</b>
			<ul>
				{#each day.items as m (m.id)}<li>{m.text}</li>{/each}
			</ul>
		</div>
	{/if}
{:else}
	<p class="muted small">Starts with the first delivery.</p>
{/if}

<style>
	.sec-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-top: 1.4em;
		margin-bottom: 0.4em;
	}
	.sec-head h2 {
		margin: 0;
	}
	.insurance {
		margin-top: 16px;
	}
	.sec-head:first-child {
		margin-top: 0.4em;
	}
	.figure {
		color: var(--ink-2);
		white-space: nowrap;
	}
	.figure b {
		color: var(--ink);
		font-family: var(--display);
		font-size: 1.1rem;
	}

	/* The ladder: a line of stations, held filled in green, the next ringed in brass, those to come empty. */
	.track {
		display: flex;
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.track li {
		position: relative;
		flex: 1;
		display: flex;
		justify-content: center;
	}
	/* The rail from this stop to the next. */
	.track li:not(:last-child)::after {
		content: '';
		position: absolute;
		top: 21px;
		left: 50%;
		width: 100%;
		height: 4px;
		background: var(--rule);
	}
	.track li.lit::after {
		background: var(--signal);
	}
	.track li.here:not(:last-child)::after {
		background: linear-gradient(90deg, var(--signal) 0 50%, var(--brass) 50%);
	}
	.track button {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-start;
		width: 100%;
		min-height: 46px;
		padding: 13px 0 0;
		border: 0;
		background: none;
		cursor: pointer;
	}
	.stop {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 3px solid var(--rule);
		background: var(--paper);
	}
	.held .stop {
		background: var(--signal);
		border-color: var(--signal);
	}
	.here .stop {
		width: 24px;
		height: 24px;
		margin-top: -3px;
		border-color: var(--ink);
	}
	.next .stop {
		border-color: var(--brass);
		border-width: 4px;
	}
	/* The one shown: a caret under its stop. */
	.track button[aria-pressed='true']::after {
		content: '';
		margin-top: 4px;
		border: 7px solid transparent;
		border-bottom-color: var(--ink);
		border-top: 0;
	}
	.track button[aria-pressed='false']::after {
		content: '';
		height: 11px;
	}
	.charter {
		padding: 10px 12px 6px;
		border: 2px solid var(--ink);
		background: var(--room);
	}
	.charter.next {
		border-color: var(--brass);
	}
	.c-top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px;
	}
	.c-name {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.3rem;
		line-height: 1.1;
	}
	.tag {
		flex: none;
		padding: 0 6px;
		border: 1.5px solid currentColor;
		border-radius: 2px;
		font-family: var(--display);
		font-weight: 700;
	}
	.tag.held {
		color: var(--signal);
	}
	.tag.next {
		color: var(--caution);
	}
	.tag.ahead {
		color: var(--ink-2);
	}
	.c-blurb {
		margin: 2px 0 6px;
	}
	.needs {
		list-style: none;
		display: grid;
		gap: 4px;
		margin: 6px 0 0;
		padding: 0;
	}
	.need {
		display: grid;
		grid-template-columns: 7em minmax(0, 1fr) auto;
		align-items: center;
		gap: 8px;
	}
	.bar {
		display: block;
		height: 8px;
		background: color-mix(in srgb, var(--ink) 12%, transparent);
	}
	.bar > span {
		display: block;
		height: 100%;
		background: var(--brass);
	}
	.need.met .bar > span {
		background: var(--signal);
	}
	.lb-head {
		margin: 10px 0 2px;
		font-weight: 600;
	}
	.logbook {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.logbook summary {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		cursor: pointer;
		list-style: none;
	}
	.logbook summary::-webkit-details-marker,
	.rules summary::-webkit-details-marker,
	.ranks summary::-webkit-details-marker {
		display: none;
	}
	.lb-name {
		flex: 1;
		min-width: 0;
	}
	.lb-count {
		white-space: nowrap;
	}
	/* An empty box, ticked when the entry is made. */
	.lb-mark {
		width: 12px;
		height: 12px;
		border: 2px solid var(--brass);
		flex: none;
	}
	.logbook li.done .lb-mark {
		background: var(--signal);
		border-color: var(--signal);
	}
	.lb-how {
		display: flex;
		flex-direction: column;
		padding: 0 0 8px 20px;
	}
	/* A small chevron: these rows open on a tap, and turn it when open. */
	.more {
		width: 7px;
		height: 7px;
		margin: 0 4px;
		border-right: 1.5px solid var(--ink-2);
		border-bottom: 1.5px solid var(--ink-2);
		transform: rotate(45deg);
		flex: none;
		transition: transform 0.15s;
	}
	details[open] > summary .more {
		transform: rotate(225deg);
	}
	.rules,
	.ranks {
		margin-top: 4px;
	}
	.rules summary,
	.ranks summary {
		display: inline-flex;
		align-items: center;
		min-height: 36px;
		color: var(--ink-2);
		text-decoration: underline;
		text-decoration-color: var(--brass);
		text-underline-offset: 3px;
		cursor: pointer;
		list-style: none;
	}
	.rules p {
		margin: 0 0 6px;
	}

	/* The rank: where it stands between this rank and the next. */
	.rank {
		display: grid;
		gap: 4px;
	}
	.r-names {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}
	.r-now {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.5rem;
		line-height: 1.1;
	}
	.r-next {
		font-family: var(--display);
		font-weight: 700;
		color: var(--ink-2);
		text-align: right;
	}
	.r-bar {
		height: 14px;
		border: 2px solid var(--ink);
		background: var(--paper);
	}
	.r-bar > span {
		display: block;
		height: 100%;
		background: var(--brass);
	}
	.r-figs {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 2px 12px;
	}
	.r-perk {
		margin: 0;
	}
	.ranks table {
		width: 100%;
		border-collapse: collapse;
	}
	.ranks th,
	.ranks td {
		padding: 4px 6px 4px 0;
		border-bottom: 1px solid var(--rule);
		text-align: left;
		vertical-align: top;
		font-weight: 400;
		color: var(--ink-2);
	}
	.ranks tr.held th,
	.ranks tr.held td {
		color: var(--ink);
	}
	.ranks tr.held th {
		font-weight: 700;
	}
	.ranks td.num {
		white-space: nowrap;
	}

	/* This week: the figures, then a bar a day. */
	.figs {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
		margin-bottom: 4px;
	}
	.figs > div {
		display: flex;
		flex-direction: column;
	}
	.figs .best {
		align-items: flex-end;
	}
	.big {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.8rem;
		line-height: 1.1;
	}
	.mid {
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.25rem;
		line-height: 1.1;
	}
	.week {
		position: relative;
		margin: 0;
	}
	.week svg {
		display: block;
	}
	.base {
		stroke: var(--ink);
		stroke-width: 1.5;
	}
	.bar-mark {
		fill: var(--brass);
	}
	.bar-mark.neg {
		fill: var(--oxblood);
	}
	.val {
		fill: var(--ink);
		font-size: 13px;
		font-weight: 600;
	}
	.day {
		fill: var(--ink-2);
		font-size: 13px;
	}
	.day.today {
		fill: var(--ink);
		font-weight: 700;
		text-decoration: underline;
	}
	.day.future {
		opacity: 0.7;
	}

	/* The history: marks along a dated line, the newest in view, the older ones a scroll away. */
	.strip {
		--pile-h: calc(var(--pile, 1) * 13px + 6px);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		/* The older marks fade off to the left, a scroll away. */
		mask-image: linear-gradient(90deg, transparent, #000 28px);
		scrollbar-width: thin;
	}
	.timeline {
		position: relative;
		list-style: none;
		min-width: 100%;
		height: calc(var(--pile-h) + 42px);
		margin: 0;
		padding: 0;
	}
	.timeline::before {
		content: '';
		position: absolute;
		left: 8px;
		right: 0;
		top: calc(var(--pile-h) + 8px);
		height: 3px;
		background: var(--ink);
	}
	.timeline li {
		position: absolute;
		top: 0;
		transform: translateX(-50%);
	}
	.timeline button {
		display: flex;
		flex-direction: column;
		align-items: center;
		width: 60px;
		height: calc(var(--pile-h) + 40px);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		cursor: pointer;
	}
	.pile {
		display: flex;
		flex-direction: column-reverse;
		align-items: center;
		justify-content: flex-start;
		gap: 3px;
		height: var(--pile-h);
		padding-bottom: 2px;
	}
	.gem {
		width: 10px;
		height: 10px;
		background: var(--brass);
		border: 1.5px solid var(--ink);
		transform: rotate(45deg);
	}
	.plus {
		line-height: 1;
		font-weight: 700;
	}
	.tick {
		width: 3px;
		height: 12px;
		background: var(--ink);
	}
	.when {
		margin-top: 4px;
		white-space: nowrap;
		color: var(--ink-2);
	}
	.timeline button[aria-pressed='true'] .when {
		color: var(--ink);
		font-weight: 700;
	}
	.timeline button[aria-pressed='true'] .gem {
		background: var(--signal);
	}
	.moment {
		padding: 6px 0 0;
		border-top: 1px solid var(--rule);
	}
	.moment ul {
		margin: 2px 0 0;
		padding-left: 1.1em;
	}
	@media (prefers-reduced-motion: reduce) {
		.more {
			transition: none;
		}
	}
</style>
