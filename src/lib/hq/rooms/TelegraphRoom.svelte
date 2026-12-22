<script lang="ts">
	// The telegraph room: the company's wire (what happened to its work, newest first, a day to a heading) with the
	// ask to be telegraphed in the background, under the Telegraph office upgrade. The wire is always here; only the
	// upgrade waits for its charter. A delivery on the wire tells its trip again in place. Moved from On the way.
	import { tick } from 'svelte';
	import type { Room } from '#lib/game/hq/rooms.ts';
	import type { LogEntry, Shipment } from '#lib/game/engine/types.ts';
	import { cargoTitle } from '#lib/game/engine/messenger.ts';
	import { clockWords } from '#lib/game/engine/clock.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import CargoIcon from '#lib/game/ui/CargoIcon.svelte';
	import TripStory from '#lib/game/ui/TripStory.svelte';
	import { desk } from '../desk.svelte.ts';
	import UpgradeRow from './UpgradeRow.svelte';
	import ToLet from './ToLet.svelte';

	let { room, finished, onladder }: { room: Room; finished: boolean; onladder: () => void } = $props();

	const s = $derived(desk.s!);
	const zone = $derived(desk.city.timezone);
	const FIRST = 10;
	let all = $state(false);
	// By when each thing happened: one from before midnight can reach the log after it.
	const wire = $derived([...s.log].sort((a, b) => b.t - a.t));
	const slips = $derived(wire.slice(0, all ? wire.length : FIRST));

	// The wire a day at a time, under the day's name.
	const dateOf = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
	function dayWords(t: number) {
		const d = dateOf(t);
		if (d === dateOf(Date.now())) return 'Today';
		if (d === dateOf(Date.now() - 86_400_000)) return 'Yesterday';
		return new Date(t).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: zone });
	}
	const days = $derived.by(() => {
		const out: { day: string; slips: LogEntry[] }[] = [];
		for (const m of slips) {
			const day = dayWords(m.t);
			if (out.at(-1)?.day === day) out.at(-1)!.slips.push(m);
			else out.push({ day, slips: [m] });
		}
		return out;
	});

	/** A delivery on the wire, still kept, in the city on screen: its trip can be told again. */
	const replayable = (m: LogEntry) =>
		(m.code === 'delivered' || m.code === 'delivered-late') && m.shipment
			? s.shipments.find((x) => x.id === m.shipment && x.status === 'delivered' && desk.cityOf(x) === view.id && !!x.story?.length)
			: undefined;
	let story = $state<Shipment | null>(null);
	let storyEl = $state<HTMLElement>();
	let opener: HTMLElement | null = null;
	async function tell(sh: Shipment, e: MouseEvent) {
		opener = e.currentTarget as HTMLElement;
		story = sh;
		await tick();
		storyEl?.scrollIntoView({ block: 'start' });
		storyEl?.focus({ preventScroll: true });
	}
	async function backToWire() {
		const id = story?.id;
		story = null;
		await tick();
		const again = id ? document.querySelector<HTMLElement>(`[data-trip="${id}"]`) : opener;
		again?.scrollIntoView({ block: 'center' });
		again?.focus({ preventScroll: true });
	}

	let notifyState = $state(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
	async function askNotify() {
		if (typeof Notification === 'undefined') return;
		notifyState = await Notification.requestPermission();
	}
</script>

{#if story}
	<section class="story" bind:this={storyEl} tabindex="-1" aria-label="The trip: {cargoTitle(story.contract)}">
		<button class="btn small back" onclick={backToWire}>
			<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="3" /></svg>
			The wire
		</button>
		<h2 class="story-head">
			<CargoIcon kind={story.contract.kind} size={22} />
			<span>{story.contract.goods} to {desk.name(story.contract.to)}</span>
		</h2>
		<p class="small"><b class="num">${story.payout}</b> <span class="muted">{story.onTime ? 'on time' : 'late'}</span></p>
		<TripStory sh={story} />
	</section>
{:else}
	<!-- The upgrade first, a row; the wire under it. -->
	{#if finished}
		<UpgradeRow key="telegraph" />
	{:else}
		<h2 class="first">Telegraph office</h2>
		<ToLet {room} {onladder} />
	{/if}
	<div class="wire-head">
		<h2>The wire</h2>
		{#if notifyState === 'default'}
			<button class="btn small" onclick={askNotify}>Telegraph me when cargo is held, late or delivered</button>
		{:else if notifyState === 'granted'}
			<span class="small muted">Telegraphs on</span>
		{/if}
	</div>
	{#if s.log.length}
		<div class="tape">
			{#each days as d, i (i)}
				<h3 class="day small">{d.day}</h3>
				<ol class="wirelog">
					{#each d.slips as m, k (`${m.id}|${k}`)}
						{@const trip = replayable(m)}
						<li class={m.kind}>
							<span class="t num">{clockWords(m.t, zone)}</span>
							<span class="w">{m.text}</span>
							{#if trip}
								<button class="wire-trip" data-trip={trip.id} onclick={(e) => tell(trip, e)}>The trip</button>
							{/if}
						</li>
					{/each}
				</ol>
			{/each}
		</div>
		{#if !all && s.log.length > FIRST}
			<button class="btn small earlier" onclick={() => (all = true)}>Earlier ({s.log.length - FIRST})</button>
		{/if}
	{:else}
		<p class="muted">Quiet so far.</p>
	{/if}

{/if}

<style>
	.wire-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 6px 12px;
		margin: 20px 0 8px;
	}
	.wire-head h2 {
		margin: 0;
	}
	/* The tape: telegraph slips on lamp-yellow paper, the same in both themes. */
	.tape {
		padding: 4px 12px 8px;
		background: var(--lamp);
		color: #2a2410;
	}
	.day {
		margin: 8px 0 2px;
		font-family: var(--display);
		font-weight: 700;
		font-size: 0.95rem;
		letter-spacing: 0.02em;
	}
	.wirelog {
		list-style: none;
		padding: 0;
		margin: 0;
		font-size: 0.88rem;
	}
	.wirelog li {
		display: grid;
		grid-template-columns: 4.4em minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 0 8px;
		padding: 4px 0 4px 8px;
		border-bottom: 1px dashed #c9b471;
		border-left: 3px solid transparent;
	}
	.wirelog li.good {
		border-left-color: #2e6b3f;
	}
	.wirelog li.warn {
		border-left-color: #855010;
	}
	.wirelog li.bad {
		border-left-color: #7d2121;
	}
	.wirelog .t {
		color: #5a4c1e;
	}
	.wire-trip {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		white-space: nowrap;
		text-decoration: underline;
		text-decoration-color: #7a5a14;
		text-underline-offset: 3px;
		cursor: pointer;
		min-height: 24px;
	}
	.wire-trip:focus-visible {
		outline-color: #2a2410;
	}
	.earlier {
		margin-top: 8px;
	}
	.first {
		margin-top: 0;
	}
	.story:focus {
		outline: none;
	}
	.back {
		margin-bottom: 10px;
	}
	.story-head {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 4px;
		font-size: 1.35rem;
	}
</style>
