<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { network } from '#lib/network.svelte.ts';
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
		status = 'idle';
		train = '';
	}

	const collections = $derived(net.routes.filter((r) => r.mode !== 'commuter').map((r) => ({ r, ...passport.progress(net, r.id) })));
	const crTotal = $derived(Object.values(net.stations).filter((s) => s.routes.some((r) => r.startsWith('CR-'))));
	const crHave = $derived(crTotal.filter((s) => passport.stamps[s.id]).length);
	const stamps = $derived(Object.values(passport.stamps).sort((a, b) => b.firstAt - a.firstAt));
</script>

<section class="pad">
	<h1>The Ticket Book</h1>
	<p>Stamp each station you visit in person. Your location is read once when you tap, and never stored. Stamped stations also become local agents for your express company, adding 10% to contracts that start or end there.</p>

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
				<label class="small" for="train">Boarding a train? Log it in your train book:</label>
				<select id="train" bind:value={train}>
					<option value="">No train</option>
					{#each here as v (v.id)}<option value={v.id}>{net.routes.find((r) => r.id === v.routeId)?.name} {v.label} to {v.headsign}</option>{/each}
				</select>
			{/if}
			<p><button class="btn primary" onclick={confirm}>Stamp my passport</button></p>
		{/if}
	</div>

	<h2>Collections</h2>
	<ul class="coll">
		{#each collections as c (c.r.id)}
			<li>
				<Chip id={c.r.id} />
				<span>{c.r.name}</span>
				<span class="bar" style:--c={c.r.color}><span style:width="{(c.have / Math.max(1, c.total)) * 100}%"></span></span>
				<span class="num small">{c.have} of {c.total}</span>
			</li>
		{/each}
		<li>
			<span class="chip" style:background="#80276c" style:color="#fff">CR</span>
			<span>Commuter Rail</span>
			<span class="bar" style:--c="#80276c"><span style:width="{(crHave / Math.max(1, crTotal.length)) * 100}%"></span></span>
			<span class="num small">{crHave} of {crTotal.length}</span>
		</li>
	</ul>

	<h2>Your stamps</h2>
	{#if stamps.length === 0}
		<p class="muted">No stamps yet. Your first one is a check-in away.</p>
	{:else}
		<div class="stamps">
			{#each stamps as st (st.station)}
				<a class="stamp" href="#/station/{st.station}">
					<span class="sname">{net.stations[st.station]?.name ?? st.station}</span>
					<span class="sdate num">{new Date(st.firstAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}</span>
					{#if st.trains.length}<span class="strain">Train {st.trains[0].label}</span>{/if}
				</a>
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
	.coll {
		list-style: none;
		padding: 0;
	}
	.coll li {
		display: grid;
		grid-template-columns: 2.4em 1fr 90px 4.5em;
		align-items: center;
		gap: 8px;
		padding: 6px 0;
		border-bottom: 1px solid var(--rule);
	}
	.bar {
		height: 8px;
		background: var(--paper-2);
		border-radius: 4px;
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--c);
	}
	.stamps {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
		gap: 14px;
	}
	.stamp {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		aspect-ratio: 1;
		border: 3px double var(--oxblood);
		border-radius: 50%;
		color: var(--oxblood);
		text-decoration: none;
		text-align: center;
		padding: 10px;
		font-family: var(--display);
		font-weight: 700;
		letter-spacing: 0.04em;
	}
	.stamp:nth-child(3n + 1) {
		transform: rotate(-4deg);
	}
	.stamp:nth-child(3n + 2) {
		transform: rotate(3deg);
	}
	.sname {
		font-size: 0.95rem;
		line-height: 1.1;
	}
	.sdate,
	.strain {
		font-size: 0.72rem;
	}
</style>
