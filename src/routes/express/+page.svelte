<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import RailMap, { type Mark } from '#lib/components/RailMap.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
	import { game } from '#lib/game/store.svelte.ts';
	import {
		basePay,
		CARGO,
		etaMinutes,
		slots,
		upgradeCost,
		UPGRADES,
		type Contract,
		type RouteOption,
		type Shipment,
		type Upgrades
	} from '#lib/game/engine.ts';

	const net = $derived(network.net!);
	const s = $derived(game.state);
	const name = (id: string) => net.stations[id]?.name ?? id;
	const active = $derived(s?.shipments.filter((x) => x.status === 'active') ?? []);
	const done = $derived(s?.shipments.filter((x) => x.status === 'delivered').slice(0, 5) ?? []);
	const available = $derived([...game.rescues, ...game.board].filter((c) => !s?.taken.includes(c.id)));
	let at = $state<string | null>(null); // station tapped on the map
	const shown = $derived(at ? available.filter((c) => c.from === at || c.to === at) : available);
	const openContract = $derived(available.find((c) => c.id === open));
	const marks = $derived.by(() => {
		const m: Mark[] = [];
		if (openContract) {
			m.push({ station: openContract.from, kind: 'origin' }, { station: openContract.to, kind: 'dest' });
			return m;
		}
		for (const c of available) m.push({ station: c.from, kind: 'origin' });
		for (const sh of active) {
			m.push({ station: sh.contract.to, kind: 'dest' });
			for (const l of sh.lots) if (l.state !== 'riding' && l.state !== 'delivered') m.push({ station: l.at, kind: sh.stranded ? 'stranded' : 'cargo' });
		}
		return m;
	});

	let open = $state<string | null>(null);
	let opts = $state<RouteOption[]>([]);
	let choice = $state(0);
	function plan(c: Contract) {
		if (open === c.id) {
			open = null;
			return;
		}
		open = c.id;
		opts = game.options(c);
		choice = 0;
	}
	function take(c: Contract) {
		const o = opts[choice];
		if (o && game.dispatch({ type: 'accept', contract: c, option: o })) open = null;
	}

	let now = $state(Date.now());
	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 10_000);
		return () => clearInterval(t);
	});
	const mins = (ms: number) => Math.round(ms / 60_000);

	function lotLine(sh: Shipment, l: Shipment['lots'][number]) {
		const leg = l.legs[l.leg];
		const r = net.routes.find((x) => x.id === leg?.routeId);
		switch (l.state) {
			case 'waiting':
				return `${l.crates} crates waiting at ${name(l.at)} for the next ${r?.name ?? ''} train toward ${name(leg.to)}`;
			case 'handling':
				return `${l.crates} crates changing trains at ${name(l.at)}, ready in ${Math.max(0, Math.ceil((l.readyAt - now) / 60_000))} min`;
			case 'riding':
				return `${l.crates} crates aboard ${r?.name ?? ''} ${l.vehicleLabel ?? ''}, bound for ${name(leg.to)}`;
			case 'delivered':
				return `${l.crates} crates delivered${l.estimated ? ' (estimated)' : ''}`;
		}
	}
	function strandedRoutes(sh: Shipment) {
		const waiting = sh.lots.filter((l) => l.state === 'waiting' || l.state === 'handling');
		return [...new Set(waiting.map((l) => l.legs[l.leg].routeId))];
	}
	function payRange(c: Contract) {
		const base = basePay(c);
		return `$${Math.round(base * 1.2)}`;
	}

	let notifyState = $state(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
	async function askNotify() {
		if (typeof Notification === 'undefined') return;
		notifyState = await Notification.requestPermission();
	}
</script>

{#if !s}
	<section class="pad"><p class="muted">Opening the express office…</p></section>
{:else}
	<section class="pad">
		<h1>The Express Office</h1>
		<div class="ledger">
			<div><span class="big num">${s.cash}</span><span class="small muted">cash on hand</span></div>
			<div><span class="big num">{active.length}/{slots(s.upgrades.depot)}</span><span class="small muted">depot slots in use</span></div>
			<div><span class="big num">{s.ledger.length}</span><span class="small muted">deliveries</span></div>
		</div>
		{#if game.message}<p class="error" role="alert">{game.message}</p>{/if}
	</section>

	<RailMap
		quiet
		withCommuter
		height="42vh"
		{marks}
		route={openContract && opts[choice] ? opts[choice].legs : []}
		selected={at}
		onstation={(id) => (at = at === id ? null : id)}
	/>
	<p class="legend small muted pad-x">
		Green rings are pickups, brass rings are deliveries, a brass square rides on trains carrying your cargo. Tap a station to see its contracts.
	</p>

	<section class="pad">

		<h2>In transit</h2>
		{#if active.length === 0}
			<p class="muted">Nothing on the rails. Take a contract below and your goods ride the next real train.</p>
		{/if}
		{#each active as sh (sh.id)}
			{@const elapsed = mins(now - sh.acceptedAt)}
			<article class="waybill" class:stranded={sh.stranded}>
				<header>
					<h3>{sh.contract.crates} {sh.contract.goods}</h3>
					<span class="num small">{sh.id}</span>
				</header>
				<p>{name(sh.contract.from)} to <b>{name(sh.contract.to)}</b></p>
				<div class="clock" style:--p="{Math.min(100, (elapsed / sh.contract.windowMin) * 100)}%" class:late={elapsed > sh.contract.windowMin}>
					<span></span>
				</div>
				<p class="small">
					{elapsed} of {sh.contract.windowMin} min for full pay.
					{#if s.upgrades.telegraph > 0}About {etaMinutes(s, sh, now)} min to go.{/if}
				</p>
				<ul class="lots">
					{#each sh.lots as l (l.id)}<li>{lotLine(sh, l)}</li>{/each}
				</ul>
				{#if sh.stranded}
					<p class="wire bad">{sh.stranded}</p>
					<button class="btn small" onclick={() => game.dispatch({ type: 'reroute', shipmentId: sh.id, avoidRoutes: strandedRoutes(sh) })}>
						Reroute around it
					</button>
				{/if}
			</article>
		{/each}

		<h2>Today’s contracts</h2>
		{#if at}
			<p class="filter">
				Showing contracts at <b>{name(at)}</b>.
				<button class="btn small" onclick={() => (at = null)}>Show all</button>
				<a class="small" href="#/station/{at}">Station details</a>
			</p>
		{/if}
		<p class="small muted">The same board for every player today, {game.day}. Pay shown is the most you can earn: deliver within the window for full pay and the on-time bonus.</p>
		{#if available.length === 0}
			<p class="muted">You’ve taken every contract on today’s board. A new board is posted when service starts tomorrow.</p>
		{/if}
		{#if at && shown.length === 0}<p class="muted">No contracts start or end here today.</p>{/if}
		{#each shown as c (c.id)}
			<article class="contract" class:rescue={c.rescue}>
				<header>
					<h3>{c.rescue ? 'Rescue: ' : ''}{c.crates} {c.goods}</h3>
					<span class="pay num">{payRange(c)}</span>
				</header>
				<p>
					{name(c.from)} to <b>{name(c.to)}</b>, {c.km} km.
					<span class="muted">{CARGO[c.kind].label}, full pay within {c.windowMin} min.</span>
				</p>
				{#if c.kind === 'heavy'}<p class="small muted">Needs working elevators wherever it’s loaded or changes trains.</p>{/if}
				{#if c.kind === 'mainline'}<p class="small muted">Commuter Rail runs less often. Check the departures before you commit.</p>{/if}
				{#if c.rescue}<p class="small muted">A line is disrupted. Pays 1.8 times the usual rate, routed around the trouble.</p>{/if}
				<button class="btn small" onclick={() => plan(c)} aria-expanded={open === c.id}>{open === c.id ? 'Close' : 'Plan a route'}</button>
				{#if open === c.id}
					{#if opts.length === 0}
						<p class="muted">No route right now. Lines may be suspended or elevators out.</p>
					{:else}
						<fieldset>
							<legend class="small muted">Choose how it travels</legend>
							{#each opts as o, i (i)}
								<label class="opt">
									<input type="radio" name="opt-{c.id}" value={i} bind:group={choice} />
									<span class="legs">
										{#each o.legs as l, j (j)}<Chip id={l.routeId} link={false} />{/each}
									</span>
									<span class="num">~{o.minutes} min</span>
									<span class="num">${o.tariff}</span>
									<span class="small muted">{o.label}</span>
								</label>
							{/each}
						</fieldset>
						{#if opts[choice]}
							<ol class="route small">
								{#each opts[choice].legs as l, j (j)}
									<li>{net.routes.find((r) => r.id === l.routeId)?.name} from {name(l.from)} to {name(l.to)}, {l.stops.length - 1} stops</li>
								{/each}
							</ol>
						{/if}
						<button class="btn primary" onclick={() => take(c)} disabled={!opts[choice] || s.cash < opts[choice].tariff}>
							Take it for ${opts[choice]?.tariff ?? 0} tariff
						</button>
					{/if}
				{/if}
			</article>
		{/each}

		<h2>Upgrades</h2>
		{#each Object.keys(UPGRADES) as k (k)}
			{@const key = k as keyof Upgrades}
			{@const lvl = s.upgrades[key]}
			{@const u = UPGRADES[key]}
			<div class="upgrade">
				<div>
					<h3>{u.name}, level {lvl}</h3>
					<p class="small">Now: {u.blurb(lvl)}.</p>
					{#if lvl < u.max}<p class="small muted">Next: {u.blurb(lvl + 1)}.</p>{/if}
				</div>
				{#if lvl < u.max}
					<button class="btn small" disabled={s.cash < upgradeCost(key, lvl)} onclick={() => game.dispatch({ type: 'buy', upgrade: key })}>
						${upgradeCost(key, lvl)}
					</button>
				{:else}
					<span class="muted small">Top level</span>
				{/if}
			</div>
		{/each}

		<h2>The telegraph</h2>
		{#if notifyState === 'default'}
			<p><button class="btn small" onclick={askNotify}>Telegraph me when cargo is held or delivered</button></p>
			<p class="small muted">Works while the app is open in the background. Alerts with the app closed come with the server, later.</p>
		{/if}
		<ol class="wirelog">
			{#each s.log.slice(0, 15) as m, i (i)}
				<li class={m.kind}>
					<span class="t num">{new Date(m.t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })}</span>
					{m.text}
				</li>
			{/each}
		</ol>

		{#if done.length}
			<h2>Recent deliveries</h2>
			<ul class="done">
				{#each done as sh (sh.id)}
					<li>
						{sh.contract.goods} to {name(sh.contract.to)}:
						<b class="num">${sh.payout}</b>
						<span class="muted">{sh.onTime ? 'on time' : 'late'}</span>
					</li>
				{/each}
			</ul>
		{/if}
		<p class="small muted">Live data: {Object.keys(live.vehicles).length} trains watched.</p>
	</section>
{/if}

<style>
	.pad {
		padding: 16px;
	}
	.pad-x {
		padding: 6px 16px 0;
		margin: 0;
	}
	.filter {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.ledger {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
		margin: 8px 0 12px;
	}
	.ledger div {
		display: flex;
		flex-direction: column;
		padding: 8px 10px;
	}
	.ledger div + div {
		border-left: 1px solid var(--rule);
	}
	.big {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.8rem;
		line-height: 1.1;
	}
	.error {
		color: var(--oxblood);
		font-weight: 600;
	}
	.waybill,
	.contract {
		border: 2px solid var(--ink);
		padding: 10px 12px 12px;
		margin-bottom: 12px;
		background: var(--paper);
	}
	.waybill {
		border-style: solid;
		box-shadow: 4px 4px 0 var(--paper-2);
	}
	.waybill.stranded {
		border-color: var(--oxblood);
	}
	.contract.rescue {
		border-color: var(--oxblood);
		border-width: 3px;
	}
	article header {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 8px;
	}
	article h3 {
		margin: 0 0 4px;
	}
	.pay {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.4rem;
	}
	.clock {
		height: 8px;
		background: var(--paper-2);
		border: 1px solid var(--rule);
		margin: 6px 0 4px;
	}
	.clock span {
		display: block;
		height: 100%;
		width: var(--p);
		background: var(--ink-2);
	}
	.clock.late span {
		background: var(--oxblood);
	}
	.lots {
		margin: 6px 0;
		padding-left: 1.1em;
	}
	.bad {
		color: var(--oxblood);
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 10px 0 6px;
	}
	.opt {
		display: grid;
		grid-template-columns: auto 1fr auto auto;
		align-items: center;
		gap: 4px 10px;
		padding: 8px 0;
		border-bottom: 1px solid var(--rule);
		cursor: pointer;
	}
	.opt .small {
		grid-column: 2 / -1;
	}
	.legs {
		display: flex;
		gap: 3px;
		flex-wrap: wrap;
	}
	.route {
		margin: 6px 0 10px;
	}
	.upgrade {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-bottom: 1px solid var(--rule);
	}
	.upgrade p {
		margin: 0;
	}
	.wirelog {
		list-style: none;
		padding: 10px 12px;
		margin: 0;
		background: var(--lamp);
		color: #2a2410;
		font-size: 0.88rem;
	}
	.wirelog li {
		padding: 3px 0;
		border-bottom: 1px dashed #c9b471;
	}
	.wirelog li.bad {
		color: #7d2121;
	}
	.wirelog .t {
		margin-right: 6px;
		opacity: 0.7;
	}
	.done {
		padding-left: 1.1em;
	}
</style>
