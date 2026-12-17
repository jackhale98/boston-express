<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import RailMap from '#lib/components/RailMap.svelte';
	import Strip from '#lib/components/Strip.svelte';
	import { elevatorOutages, live, routeHealth, serviceAlerts as service } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { bostonClock } from '#lib/game/meta.ts';
	import { revealSection } from '#lib/tabs.ts';

	const net = $derived(network.net!);
	const city = $derived(net.routes.filter((r) => r.mode !== 'commuter'));
	const commuter = $derived(net.routes.filter((r) => r.mode === 'commuter' && r.id !== 'CR-Foxboro'));
	let selected = $state('Red');

	type Section = 'lines' | 'commuter' | 'alerts';
	let section = $state<Section>(((): Section => {
		try {
			return (sessionStorage.getItem('bx.board') as Section) || 'lines';
		} catch {
			return 'lines';
		}
	})());
	let sectionsAnchor = $state<HTMLElement>();
	let sectionBody = $state<HTMLElement>();
	function show(s: Section) {
		section = s;
		revealSection(sectionsAnchor, sectionBody);
		try {
			sessionStorage.setItem('bx.board', s);
		} catch {
			/* ignore */
		}
	}

	const counts = $derived.by(() => {
		const m: Record<string, number> = {};
		for (const v of Object.values(live.vehicles)) m[v.routeId] = (m[v.routeId] ?? 0) + 1;
		return m;
	});
	const serviceAlerts = $derived(service(live.alerts).filter((a) => a.routes.length));
	const lifts = $derived(elevatorOutages(live.alerts));
	const healthWord = { normal: 'Running normally', delays: 'Delays', disrupted: 'Disrupted' };
	const crTrouble = $derived(commuter.filter((r) => routeHealth(live.alerts, r.id) !== 'normal').length);
	const trains = (n: number | undefined) => `${n ?? 0} ${n === 1 ? 'train' : 'trains'}`;
	// Between the last trains and the first, an empty line is closed for the night, not running normally.
	const overnight = $derived.by(() => {
		const c = bostonClock(live.updatedAt || Date.now());
		const m = c.hour * 60 + c.minute;
		return m >= 15 && m < 330;
	});
	const word = (h: keyof typeof healthWord, n: number | undefined) => (h === 'normal' && !n && overnight ? 'Closed for the night' : healthWord[h]);
</script>

<RailMap />

<div bind:this={sectionsAnchor} aria-hidden="true"></div>
<div class="sections" role="tablist" aria-label="Board sections">
	<button role="tab" aria-selected={section === 'lines'} onclick={() => show('lines')}>Subway</button>
	<button role="tab" aria-selected={section === 'commuter'} onclick={() => show('commuter')}>
		Commuter Rail{#if crTrouble}<span class="badge">{crTrouble}</span>{/if}
	</button>
	<button role="tab" aria-selected={section === 'alerts'} onclick={() => show('alerts')}>
		Alerts<span class="badge quiet">{serviceAlerts.length + lifts.length}</span>
	</button>
</div>

<section class="pad" bind:this={sectionBody}>
	{#if section === 'lines'}
		<ul class="health">
			{#each city as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<li>
					<Chip id={r.id} />
					<a href="#/line/{r.id}">{r.name}</a>
					<span class="state">
						<b class="health-{h}" class:night={h === 'normal' && !counts[r.id] && overnight}>{word(h, counts[r.id])}</b>
						<span class="muted small num">{trains(counts[r.id])}</span>
					</span>
				</li>
			{/each}
		</ul>

		<h2>On the line</h2>
		<div class="picker" role="tablist" aria-label="Choose a line">
			{#each city as r (r.id)}
				<button role="tab" aria-selected={selected === r.id} onclick={() => (selected = r.id)} style:--c={r.color} aria-label={r.name}>{r.short}</button>
			{/each}
		</div>
		{#key selected}
			<Strip routeId={selected} />
		{/key}
	{:else if section === 'commuter'}
		<ul class="health">
			{#each commuter as r (r.id)}
				{@const h = routeHealth(live.alerts, r.id)}
				<li>
					<Chip id={r.id} />
					<a href="#/line/{r.id}">{r.name}</a>
					<span class="state">
						<b class="health-{h}" class:night={h === 'normal' && !counts[r.id] && overnight}>{word(h, counts[r.id])}</b>
						<span class="muted small num">{trains(counts[r.id])}</span>
					</span>
				</li>
			{/each}
		</ul>
	{:else}
		<h2 class="first">Service alerts</h2>
		{#if serviceAlerts.length === 0}
			<p class="muted">No service alerts on the rail lines right now.</p>
		{:else}
			<ul class="alerts">
				{#each serviceAlerts as a (a.id)}
					<li>
						<span class="chips">{#each a.routes.slice(0, 3) as r (r)}<Chip id={r} />{/each}</span>
						<span>{a.short}</span>
					</li>
				{/each}
			</ul>
		{/if}

		<h2>Elevators out of service</h2>
		{#if lifts.length === 0}
			<p class="muted">Every elevator on the rail lines is reported working.</p>
		{:else}
			<ul class="alerts">
				{#each lifts as a (a.id)}
					<li class="stack">
						{#each a.stops.slice(0, 1) as s (s)}<a href="#/station/{s}"><b>{net.stations[s]?.name}</b></a>{/each}
						<span class="small">{a.short}</span>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>

<style>
	.pad {
		padding: 16px;
	}
	.sections {
		position: sticky;
		top: calc(env(safe-area-inset-top) + 56px);
		z-index: 10;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		background: var(--paper);
		border-bottom: 2px solid var(--ink);
	}
	.sections button {
		padding: 12px 4px 10px;
		border: 0;
		border-bottom: 4px solid transparent;
		background: transparent;
		font-family: var(--display);
		font-weight: 700;
		font-size: 1.1rem;
		color: var(--ink-2);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
	}
	.sections button[aria-selected='true'] {
		color: var(--ink);
		border-bottom-color: var(--brass);
	}
	.badge {
		min-width: 1.4em;
		padding: 0 5px;
		border-radius: 10px;
		background: var(--oxblood);
		color: var(--paper);
		font-size: 0.8rem;
		line-height: 1.4;
	}
	.badge.quiet {
		background: var(--ink-2);
	}
	.health {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.health li {
		display: grid;
		grid-template-columns: 2.8em minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		padding: 9px 0;
		border-bottom: 1px solid var(--rule);
	}
	.health a {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.state {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		line-height: 1.2;
		text-align: right;
	}
	.state b {
		font-family: var(--display);
		font-weight: 700;
	}
	h2.first {
		margin-top: 0.2em;
	}
	.picker {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 14px;
	}
	.picker button {
		min-width: 44px;
		height: 36px;
		border: 2px solid var(--c);
		background: transparent;
		border-radius: 18px;
		font-family: var(--display);
		font-weight: 800;
		cursor: pointer;
	}
	.picker button[aria-selected='true'] {
		background: var(--c);
		color: #fff;
	}
	.alerts {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.alerts li {
		display: flex;
		gap: 10px;
		align-items: baseline;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
	}
	.alerts li.stack {
		flex-direction: column;
		gap: 2px;
	}
	.chips {
		display: inline-flex;
		gap: 3px;
		flex: none;
	}
	.health b.night {
		color: var(--ink-2);
	}
</style>
