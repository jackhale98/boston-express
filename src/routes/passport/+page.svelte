<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import StationStamp from '#lib/components/StationStamp.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { network, stripFor } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';

	const net = $derived(network.net!);
	let status = $state<'idle' | 'locating' | 'found' | 'far' | 'error'>('idle');
	let found = $state<string | null>(null);
	let distance = $state(0);
	let errorText = $state('');
	let train = $state('');

	async function checkIn() {
		status = 'locating';
		try {
			const r = await passport.locate(net);
			distance = r.distanceKm;
			found = r.station;
			status = r.station ? 'found' : 'far';
		} catch (e) {
			errorText = (e as GeolocationPositionError).code === 1 ? 'Location permission was declined.' : 'Your location is unavailable right now.';
			status = 'error';
		}
	}
	const here = $derived(found ? Object.values(live.vehicles).filter((v) => v.stop === found) : []);
	function confirm() {
		if (!found) return;
		const v = here.find((x) => x.id === train);
		passport.stamp(found, v ? { label: v.label, routeId: v.routeId } : undefined);
		peek = found;
		status = 'idle';
		train = '';
	}

	// The book: one page per line, stations in line order.
	const books = $derived(
		net.routes
			.filter((r) => r.id !== 'CR-Foxboro')
			.map((r) => {
				const s = stripFor(net, r.id);
				const ids = [...s.main, ...s.branches.flatMap((b) => b.stops)];
				return { r, ids, have: ids.filter((id) => passport.stamps[id]).length };
			})
	);
	let page = $state('Red');
	const book = $derived(books.find((b) => b.r.id === page) ?? books[0]);
	let peek = $state<string | null>(null);
	const total = $derived(Object.keys(passport.stamps).length);
	const inkFor = (id: string) => {
		const rs = net.routes.filter((x) => net.stations[id]?.routes.includes(x.id));
		return (rs.find((x) => x.mode !== 'commuter') ?? rs[0])?.color ?? '#7d2121';
	};
	const lineName = (id: string) => net.routes.find((x) => net.stations[id]?.routes.includes(x.id))?.name ?? '';
</script>

<section class="pad">
	<h1>The Ticket Book</h1>
	<p>Collect a stamp at every station you visit in person. Your location is read once when you tap and never stored. Stamped stations become local agents for your express company and add 10% to contracts that start or end there.</p>

	<div class="checkin">
		{#if status === 'idle' || status === 'error' || status === 'far'}
			<button class="btn primary" onclick={checkIn}>Check in at this station</button>
			{#if status === 'far'}<p class="small">You’re about {distance.toFixed(1)} km from the nearest station. Check in on the platform or at the entrance.</p>{/if}
			{#if status === 'error'}<p class="small">{errorText}</p>{/if}
		{:else if status === 'locating'}
			<p class="muted">Finding your station…</p>
		{:else if status === 'found' && found}
			<p>You’re at <b>{net.stations[found].name}</b>.</p>
			{#if here.length}
				<label class="small" for="train">Boarding a train? Log it in your book:</label>
				<select id="train" bind:value={train}>
					<option value="">No train</option>
					{#each here as v (v.id)}<option value={v.id}>{net.routes.find((r) => r.id === v.routeId)?.name} {v.label} to {v.headsign}</option>{/each}
				</select>
			{/if}
			<p><button class="btn primary" onclick={confirm}>Stamp my book</button></p>
		{/if}
	</div>

	{#if peek && net.stations[peek]}
		{@const st = passport.stamps[peek]}
		<div class="peek">
			<StationStamp id={peek} name={net.stations[peek].name} color={inkFor(peek)} date={st?.firstAt ?? null} line={lineName(peek)} ghost={!st} size={220} />
			<div>
				<h2>{net.stations[peek].name}</h2>
				{#if st}
					<p>Stamped {new Date(st.firstAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}, {st.visits} visit{st.visits === 1 ? '' : 's'}.</p>
					{#if st.trains.length}<p class="small">Trains logged here: {st.trains.map((t) => t.label).join(', ')}.</p>{/if}
				{:else}
					<p class="muted">Not collected yet. Visit to reveal its stamp.</p>
				{/if}
				<p class="row"><a href="#/station/{peek}">Station details</a> <button class="btn small" onclick={() => (peek = null)}>Close</button></p>
			</div>
		</div>
	{/if}

	<h2>Your book</h2>
	<p class="small muted">{total} station{total === 1 ? '' : 's'} stamped so far. Each station has its own stamp, revealed when you visit.</p>
	<div class="tabs" role="tablist" aria-label="Choose a line">
		{#each books as b (b.r.id)}
			<button role="tab" aria-selected={page === b.r.id} onclick={() => (page = b.r.id)} title={b.r.name}>
				<Chip id={b.r.id} link={false} />
				<span class="num small">{b.have}/{b.ids.length}</span>
			</button>
		{/each}
	</div>
	{#if book}
		<h3>{book.r.name}</h3>
		<div class="grid">
			{#each book.ids as id (id)}
				<button class="cell" onclick={() => (peek = id)} aria-label="{net.stations[id]?.name}{passport.stamps[id] ? ', stamped' : ', not stamped yet'}">
					<StationStamp
						{id}
						name={net.stations[id]?.name ?? id}
						color={book.r.color}
						date={passport.stamps[id]?.firstAt ?? null}
						line={book.r.name}
						ghost={!passport.stamps[id]}
						size={112}
					/>
					<span class="cap small">{net.stations[id]?.name}</span>
				</button>
			{/each}
		</div>
	{/if}
</section>

<style>
	.pad {
		padding: 16px;
	}
	.checkin {
		padding: 12px 0;
	}
	select {
		display: block;
		margin: 6px 0 10px;
		padding: 8px;
		border: 2px solid var(--ink);
		background: var(--paper);
	}
	.peek {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 16px;
		align-items: center;
		border-top: 2px solid var(--ink);
		border-bottom: 2px solid var(--ink);
		padding: 16px 0;
		margin: 8px 0 16px;
	}
	.peek h2 {
		margin-top: 0;
	}
	.row {
		display: flex;
		gap: 12px;
		align-items: center;
		flex-wrap: wrap;
	}
	@media (max-width: 520px) {
		.peek {
			grid-template-columns: 1fr;
			justify-items: center;
			text-align: center;
		}
		.row {
			justify-content: center;
		}
	}
	.tabs {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		padding-bottom: 6px;
	}
	.tabs button {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px 8px 4px 4px;
		border: 2px solid transparent;
		background: transparent;
		border-radius: 20px;
		cursor: pointer;
		flex: none;
	}
	.tabs button[aria-selected='true'] {
		border-color: var(--ink);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
		gap: 14px 8px;
	}
	.cell {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		background: none;
		border: 0;
		padding: 4px;
		cursor: pointer;
		color: inherit;
	}
	.cap {
		text-align: center;
		line-height: 1.2;
	}
</style>
