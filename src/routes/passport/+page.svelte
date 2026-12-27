<script lang="ts">
	import Chip from '#lib/components/Chip.svelte';
	import StationStamp from '#lib/components/StationStamp.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { isCityRail, isRail, network, stripFor } from '#lib/network.svelte.ts';
	import { passport } from '#lib/passport.svelte.ts';
	import { cap, trainOn } from '#lib/game/engine.ts';
	import { isSilverLine, stampRoutes, stampStations } from '#lib/netbuild.ts';
	import { loadNycArt, nycArtLoaded, stationInfo } from '#lib/stationArt.ts';

	const net = $derived(network.net!);
	// New York's card backs live in a separate chunk, fetched once a New York station is in the book.
	let nycReady = $state(nycArtLoaded());
	$effect(() => {
		if (!nycReady && Object.keys(net.stations).some((k) => k.startsWith('nyc:'))) loadNycArt().then(() => (nycReady = true));
	});
	const infoFor = (id: string) => (void nycReady, stationInfo(id));
	let status = $state<'idle' | 'locating' | 'found' | 'far' | 'error'>('idle');
	let found = $state<string | null>(null);
	let distance = $state(0);
	let nearest = $state<string | null>(null);
	let accuracy = $state(0);
	let near = $state<string[]>([]);
	let foundAt = 0;
	let errorText = $state('');
	let train = $state('');

	async function checkIn() {
		status = 'locating';
		found = null;
		near = [];
		train = '';
		try {
			const r = await passport.locate(net);
			distance = r.distanceKm;
			nearest = r.nearest;
			accuracy = r.accuracyKm;
			near = r.near;
			found = r.station;
			foundAt = Date.now();
			status = r.station ? 'found' : 'far';
		} catch (e) {
			const code = (e as GeolocationPositionError)?.code;
			errorText =
				code === 1
					? 'Location permission was declined. Allow it for this app in your phone’s settings to check in.'
					: code === 2 || code === 3
						? 'Your phone couldn’t find where you are. Underground that can take a moment: try again, or step to the entrance.'
						: `Something went wrong reading your location (${e instanceof Error ? e.message : String(e)}).`;
			status = 'error';
		}
	}
	// Stations in reach can share a name (New York's complexes): the lines tell them apart.
	const nearLabel = (id: string) => {
		const st = net.stations[id];
		if (!st) return id;
		if (near.filter((x) => net.stations[x]?.name === st.name).length < 2) return st.name;
		const ok = stampRoutes(net);
		const lines = st.routes
			.filter((r) => ok.has(r))
			.map((r) => net.routes.find((x) => x.id === r)?.short ?? r)
			.join(' ');
		return `${st.name} (${lines})`;
	};
	// Trains and boats standing at the station, for the book's train log: other lines' buses passing the door aren't logged.
	const here = $derived.by(() => {
		if (!found) return [];
		const ok = stampRoutes(net);
		return Object.values(live.vehicles).filter((v) => v.stop === found && ok.has(v.routeId));
	});
	function confirm() {
		if (!found) return;
		const v = here.find((x) => x.id === train);
		passport.stamp(found, v ? { label: v.label, routeId: v.routeId } : undefined);
		peek = found;
		status = 'idle';
		train = '';
	}
	// A check-in answer is for where the player stood then: after a few minutes away (the app in a pocket,
	// a ride to the next stop) it is dropped, so the next tap asks the phone again.
	$effect(() => {
		const stale = () => {
			if (status === 'found' && Date.now() - foundAt > 3 * 60_000) status = 'idle';
		};
		const t = setInterval(stale, 15_000);
		document.addEventListener('visibilitychange', stale);
		return () => {
			clearInterval(t);
			document.removeEventListener('visibilitychange', stale);
		};
	});

	// The book: one page per line, stations in line order.
	// Ferry landings share one page, west to east: the boats are few and their landings fewer.
	const FERRIES = { id: 'ferries', name: 'Ferry landings', color: '#1d5f7a' };
	const SILVER = 'silver';
	const books = $derived.by(() => {
		const lines = net.routes
			.filter((r) => r.id !== 'CR-Foxboro' && isRail(r.mode))
			.map((r) => {
				const s = stripFor(net, r.id);
				// Each station once, even where a branch's run repeats one of the main line's (a keyed list can't hold twins).
				const ids = [...new Set([...s.main, ...s.branches.flatMap((b) => b.stops)])];
				return { r: r as { id: string; name: string; color: string }, ids, have: ids.filter((id) => passport.stamps[id]).length };
			});
		const boats = new Set(net.routes.filter((r) => r.mode === 'ferry').map((r) => r.id));
		// The Silver Line's branches share one page: the waterfront and Chelsea, then Washington Street.
		const takes = stampStations(net);
		const calls = (of: (id: string) => boolean) => net.patterns.filter((p) => of(p.routeId)).flatMap((p) => p.stops);
		const downtown = calls((r) => isSilverLine(r)).sort((a, b) => net.stations[b].lat - net.stations[a].lat);
		const silver = [...new Set([...calls((r) => r === '743'), ...downtown])].filter((id) => takes.has(id));
		if (silver.length) lines.push({ r: { id: SILVER, name: 'Silver Line', color: net.routes.find((r) => isSilverLine(r.id))!.color }, ids: silver, have: silver.filter((id) => passport.stamps[id]).length });
		const landings = Object.values(net.stations)
			.filter((x) => x.routes.some((r) => boats.has(r)))
			.sort((a, b) => a.lon - b.lon)
			.map((x) => x.id);
		if (landings.length) lines.push({ r: FERRIES, ids: landings, have: landings.filter((id) => passport.stamps[id]).length });
		return lines;
	});
	let page = $state('Red');

	// New York's book goes by borough and neighbourhood: a station is "86 St" on four lines, but only one of
	// them is on the Upper East Side. Used wherever the network knows its stations' areas.
	const BOROUGHS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island', 'Long Island', 'Metro-North', 'Ferry landings'];
	// Railroad stations beyond the five boroughs go by railroad, and within it by line.
	const placeOf = (s: (typeof net.stations)[string]) => {
		if (s.borough) return { borough: s.borough, area: s.area ?? s.borough };
		// A landing with no railway beside it: the ferries' own page, by route.
		const boat = net.routes.find((r) => s.routes.includes(r.id) && r.mode === 'ferry');
		if (boat && !s.routes.some((r) => net.routes.find((x) => x.id === r && isRail(x.mode)))) return { borough: 'Ferry landings', area: boat.name };
		const line = net.routes.find((r) => s.routes.includes(r.id) && r.mode === 'commuter');
		if (!line) return null;
		return { borough: s.id.startsWith('nyc:LI') ? 'Long Island' : 'Metro-North', area: line.name.replace(/^(LIRR|Metro-North) /, '') };
	};
	const railIds = $derived(stampRoutes(net));
	const ferryIds = $derived(new Set(net.routes.filter((r) => r.mode === 'ferry').map((r) => r.id)));
	const byArea = $derived(Object.values(net.stations).some((s) => s.borough));
	const boroughs = $derived.by(() => {
		if (!byArea) return [];
		const out = new Map<string, Map<string, { ids: string[]; lat: number }>>();
		for (const s of Object.values(net.stations)) {
			const at = placeOf(s);
			if (!at || !s.routes.some((r) => railIds.has(r))) continue;
			const areas = out.get(at.borough) ?? out.set(at.borough, new Map()).get(at.borough)!;
			const a = areas.get(at.area) ?? areas.set(at.area, { ids: [], lat: 0 }).get(at.area)!;
			a.ids.push(s.id);
			a.lat += s.lat;
		}
		return [...out.entries()]
			.sort(([a], [b]) => (BOROUGHS.indexOf(a) + 99) % 99 - ((BOROUGHS.indexOf(b) + 99) % 99) || a.localeCompare(b))
			.map(([name, areas]) => {
				// North to south, as the map reads; stations within a neighbourhood the same way.
				const list = [...areas.entries()]
					.map(([area, x]) => ({ area, lat: x.lat / x.ids.length, ids: x.ids.sort((p, q) => net.stations[q].lat - net.stations[p].lat) }))
					.sort((p, q) => q.lat - p.lat);
				const ids = list.flatMap((a) => a.ids);
				return { name, areas: list, total: ids.length, have: ids.filter((id) => passport.stamps[id]).length };
			});
	});
	let boroughPage = $state('Manhattan');
	const borough = $derived(boroughs.find((b) => b.name === boroughPage) ?? boroughs[0]);
	const railChips = (id: string) => (net.stations[id]?.routes ?? []).filter((r) => railIds.has(r)).slice(0, 6);
	const areaOf = (id: string) => {
		const s = net.stations[id];
		return s?.area ? (s.borough && s.borough !== s.area ? `${s.area}, ${s.borough}` : s.area) : '';
	};
	const book = $derived(books.find((b) => b.r.id === page) ?? books[0]);
	let peek = $state<string | null>(null);
	let sheet = $state<HTMLDialogElement>();
	$effect(() => {
		if (!sheet) return;
		try {
			if (peek && !sheet.open) sheet.showModal();
			if (!peek && sheet.open) sheet.close();
		} catch {
			// Already open some other way: leave it be.
		}
	});
	let flipped = $state(false);
	$effect(() => {
		void peek;
		flipped = false;
	});
	const total = $derived(Object.keys(passport.stamps).length);
	const inkFor = (id: string) => {
		const rs = net.routes.filter((x) => net.stations[id]?.routes.includes(x.id));
		return (rs.find((x) => isCityRail(x.mode)) ?? rs.find((x) => isRail(x.mode)) ?? rs.find((x) => isSilverLine(x.id)) ?? rs[0])?.color ?? '#7d2121';
	};
	const lineName = (id: string) =>
		net.routes.find((x) => isRail(x.mode) && net.stations[id]?.routes.includes(x.id))?.name ?? (net.stations[id]?.routes.some((r) => ferryIds.has(r)) ? 'Ferry' : net.stations[id]?.routes.some(isSilverLine) ? 'Silver Line' : '');
</script>

<section class="pad">
	<h1>The Ticket Book</h1>
	<p>Collect a stamp at every station you visit in person. Your phone finds the station and your position never leaves it; the station and the day are kept with your company (<a href="#/privacy">privacy</a>). Stamped stations become local agents for your express company and add 10% to contracts that start or end there.</p>

	<div class="checkin">
		{#if status === 'idle' || status === 'error' || status === 'far'}
			<button class="btn primary" onclick={checkIn}>Check in at this station</button>
			{#if status === 'far'}<p class="small">
					Your phone puts you about {distance < 1 ? `${Math.round(distance * 1000 / 10) * 10} m` : `${distance.toFixed(1)} km`} from {nearest ? net.stations[nearest]?.name : 'the nearest station'}{accuracy >= 0.1 ? `, give or take ${Math.round(accuracy * 1000 / 10) * 10} m` : ''}.
					Underground the phone can lag behind you: step to the entrance or wait a moment, then try again.
				</p>{/if}
			{#if status === 'error'}<p class="small">{errorText}</p>{/if}
		{:else if status === 'locating'}
			<p class="muted">Asking your phone where you are…</p>
		{:else if status === 'found' && found}
			{#if near.length > 1}
				<p>You’re near {near.length} stations. Which one?</p>
				<div class="near" role="radiogroup" aria-label="Your station">
					{#each near as id (id)}
						<button class="btn small" role="radio" aria-checked={found === id} onclick={() => ((found = id), (train = ''))}>{nearLabel(id)}</button>
					{/each}
				</div>
			{:else}
				<p>You’re at <b>{net.stations[found].name}</b>.</p>
			{/if}
			{#if here.length}
				<label class="small" for="train">Boarding a train? Log it in your book:</label>
				<select id="train" bind:value={train}>
					<option value="">No train</option>
					{#each here as v (v.id)}<option value={v.id}>{cap(trainOn(net.routes.find((r) => r.id === v.routeId)?.name ?? '', v.label))} to {v.headsign}</option>{/each}
				</select>
			{/if}
			<p class="near">
				<button class="btn primary" onclick={confirm}>Stamp {nearLabel(found)}</button>
				<button class="btn" onclick={checkIn}>Not here? Look again</button>
			</p>
		{/if}
	</div>

	<!-- A stamp opens over the book, so the page stays where you were. -->
	<dialog bind:this={sheet} class="stamp-sheet" onclose={() => (peek = null)} onclick={(e) => e.target === sheet && (peek = null)} aria-label={peek && net.stations[peek] ? net.stations[peek].name : 'Stamp'}>
	{#if peek && net.stations[peek]}
		{@const st = passport.stamps[peek]}
		{@const info = infoFor(peek)}
		<div class="peek">
			{#if st && info}
				<!-- A collected stamp is a card: the back has the station's story. -->
				<button class="card" class:flipped onclick={() => (flipped = !flipped)} aria-pressed={flipped} aria-label={flipped ? 'Show the stamp' : 'Turn the card over for facts about this station'}>
					<span class="face front">
						<StationStamp id={peek} name={net.stations[peek].name} color={inkFor(peek)} date={st.firstAt} line={lineName(peek)} size={220} />
					</span>
					<span class="face back" aria-hidden={!flipped}>
						<span class="back-title">{net.stations[peek].name}</span>
						{#if info.opened}<span class="opened">Opened {info.opened}</span>{/if}
						<span class="why">{info.note}</span>
					</span>
				</button>
			{:else}
				<StationStamp id={peek} name={net.stations[peek].name} color={inkFor(peek)} date={st?.firstAt ?? null} line={lineName(peek)} ghost={!st} size={220} />
			{/if}
			<div>
				<h2>{net.stations[peek].name}</h2>
				{#if net.stations[peek].area}<p class="small muted">{areaOf(peek)}</p>{/if}
				{#if st}
					<p>Stamped {new Date(st.firstAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })}, {st.visits} visit{st.visits === 1 ? '' : 's'}.</p>
					{#if st.trains.length}<p class="small">Trains logged here: {st.trains.map((t) => t.label).join(', ')}.</p>{/if}
					{#if info}
						{#if flipped}
							<ul class="facts">
								{#each info.facts as f (f)}<li>{f}</li>{/each}
							</ul>
							{#if info.lines?.length}<p class="small">Also here: {info.lines.join(', ')}.</p>{/if}
							<p class="small"><a href={info.source} target="_blank" rel="noopener">Read more about this station</a></p>
						{:else}
							<p class="small muted">Tap the stamp to turn it over.</p>
						{/if}
					{/if}
				{:else}
					<p class="muted">Not collected yet. Visit to reveal its stamp.</p>
				{/if}
				<p class="row"><a href="#/station/{peek}" onclick={() => (peek = null)}>Station details</a> <button class="btn small" onclick={() => (peek = null)}>Close</button></p>
			</div>
		</div>
	{/if}
	</dialog>

	<h2>Your book</h2>
	<p class="small muted">{total} station{total === 1 ? '' : 's'} stamped so far. Each station has its own stamp, revealed when you visit.</p>
	{#if byArea}
		<div class="tabs" role="tablist" aria-label="Choose a borough">
			{#each boroughs as b (b.name)}
				<button role="tab" class="word" aria-selected={borough?.name === b.name} onclick={() => (boroughPage = b.name)}>
					<b>{b.name}</b>
					<span class="num small">{b.have}/{b.total}</span>
				</button>
			{/each}
		</div>
		{#if borough}
			{#each borough.areas as a (a.area)}
				<h3 class="area">{a.area} <span class="num small muted">{a.ids.filter((id) => passport.stamps[id]).length}/{a.ids.length}</span></h3>
				<div class="grid">
					{#each a.ids as id (id)}
						<!-- Named by what it shows (the station and its lines), with whether it's stamped for screen readers. -->
						<button class="cell" onclick={() => (peek = id)}>
							<span aria-hidden="true"><StationStamp {id} name={net.stations[id]?.name ?? id} color={inkFor(id)} date={passport.stamps[id]?.firstAt ?? null} area={a.area} ghost={!passport.stamps[id]} size={112} /></span>
							<span class="cap small">{net.stations[id]?.name}</span>
							<span class="chips">{#each railChips(id) as r (r)}<Chip id={r} link={false} />{/each}</span>
							<span class="sr-only">, {a.area}{passport.stamps[id] ? ', stamped' : ', not stamped yet'}</span>
						</button>
					{/each}
				</div>
			{/each}
		{/if}
	{:else}
	<div class="tabs" role="tablist" aria-label="Choose a line">
		{#each books as b (b.r.id)}
			<button role="tab" aria-selected={page === b.r.id} onclick={() => (page = b.r.id)} title={b.r.name}>
				{#if b.r.id === FERRIES.id}<b class="boats">Boats</b>{:else if b.r.id === SILVER}<b class="boats">Silver</b>{:else}<Chip id={b.r.id} link={false} />{/if}
				<span class="num small">{b.have}/{b.ids.length}</span>
			</button>
		{/each}
	</div>
	{#if book}
		<h3>{book.r.name}</h3>
		<div class="grid">
			{#each book.ids as id (id)}
				<button class="cell" onclick={() => (peek = id)}>
					<span aria-hidden="true"
						><StationStamp
							{id}
							name={net.stations[id]?.name ?? id}
							color={book.r.color}
							date={passport.stamps[id]?.firstAt ?? null}
							line={book.r.name}
							ghost={!passport.stamps[id]}
							size={112}
						/></span
					>
					<span class="cap small">{net.stations[id]?.name}</span>
					<span class="sr-only">{passport.stamps[id] ? ', stamped' : ', not stamped yet'}</span>
				</button>
			{/each}
		</div>
	{/if}
	{/if}
</section>

<style>
	.pad {
		padding: 16px;
	}
	.near {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 8px 0;
	}
	.near [aria-checked='true'] {
		background: var(--ink);
		color: var(--paper);
	}
	.boats {
		font-family: var(--display);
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
	.stamp-sheet {
		width: min(92vw, 560px);
		max-height: 90vh;
		padding: 20px;
		border: 2px solid var(--ink);
		border-radius: 6px;
		background: var(--paper);
		color: var(--ink);
		overflow-y: auto;
	}
	.stamp-sheet::backdrop {
		background: color-mix(in srgb, var(--ink) 55%, transparent);
	}
	.peek {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 16px;
		align-items: center;
	}
	.peek h2 {
		margin-top: 0;
	}
	.card {
		position: relative;
		width: 236px;
		height: 236px;
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
		perspective: 900px;
	}
	.face {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		backface-visibility: hidden;
		transition: transform 0.5s ease;
	}
	.back {
		transform: rotateY(180deg);
		background: var(--paper);
		border: 2px solid var(--ink);
		border-radius: 4px;
		padding: 16px;
		align-content: center;
		gap: 6px;
		text-align: center;
	}
	.card.flipped .front {
		transform: rotateY(-180deg);
	}
	.card.flipped .back {
		transform: rotateY(0);
	}
	.back-title {
		font-family: var(--display);
		font-weight: 800;
		font-size: 1.35rem;
		line-height: 1.1;
	}
	.opened {
		font-family: var(--display);
		font-weight: 600;
		color: color-mix(in srgb, var(--brass) 60%, var(--ink));
	}
	.why {
		font-size: 0.88rem;
		line-height: 1.35;
	}
	.facts {
		margin: 0 0 8px;
		padding-left: 1.1em;
		text-align: left;
	}
	.facts li + li {
		margin-top: 4px;
	}
	@media (prefers-reduced-motion: reduce) {
		.face {
			transition: none;
		}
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
	.tabs button.word {
		padding: 6px 12px;
		border-color: color-mix(in srgb, var(--ink) 25%, transparent);
	}
	.tabs button.word[aria-selected='true'] {
		border-color: var(--ink);
	}
	h3.area {
		margin: 20px 0 8px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 2px;
		transform: scale(0.8);
	}
</style>
