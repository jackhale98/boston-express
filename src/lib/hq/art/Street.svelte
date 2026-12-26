<script lang="ts">
	// The life of the street beside the building, on a wide screen: those who pass by, the company's wagon while it
	// has work, and a streetcar at the stop when a real train is predicted there (street.ts says who, when and
	// where; this draws them, eight positions a second). The stop's plate is the way to its station's page.
	import { untrack } from 'svelte';
	import Chip from '#lib/components/Chip.svelte';
	import { live } from '#lib/live.svelte.ts';
	import { desk } from '../desk.svelte.ts';
	import { serverNow } from '#lib/dispatcher.svelte.ts';
	import type { RoomLive } from '#lib/game/hq/rooms.ts';
	import { alive, held } from './alive.ts';
	import { horse, van, wagon } from './Bits.svelte';
	import Folk from './Folk.svelte';
	import Inked from './Inked.svelte';
	import Passer from './Passer.svelte';
	import Streetcar from './Streetcar.svelte';
	import { carAt, crowd, dueAt, STAND, stopFor, Street, type Due, type Passer as Someone } from './street.ts';

	let { room, dusk, theme, running }: { room: RoomLive; dusk: boolean; theme?: string; running: () => boolean } = $props();

	const TALL = 56;
	let w = $state(0);
	let h = $state(0);
	const unit = $derived(h / TALL);
	const wide = $derived(unit ? w / unit : 0);
	const wired = $derived(theme !== 'nyc');
	const motor = $derived(desk.here.wagons >= 4);
	const station = $derived(desk.s ? stopFor(desk.s, desk.city) : null);
	const due = $derived(station && desk.net ? dueAt(Object.values(live.vehicles), station, desk.net.routes) : []);
	const hour = $derived(Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: desk.city.timezone }).format(room.now)));

	let street: Street | null = null;
	// What is drawn now; where it stands is set straight on the elements, eight times a second.
	let people = $state.raw<Someone[]>([]);
	let car = $state.raw<Due | null>(null);
	let cart = $state.raw<1 | -1 | null>(null);
	/** Minutes to the next car, for the stop's plate; 0 at the stop. */
	let wait = $state<number | null>(null);
	/** The train on the plate: the one coming or standing here, then the next. */
	let next = $state.raw<Due | null>(null);
	let stop = $state(0);
	/** The car is at the stop. */
	let standing = $state(false);
	let turn = -1;
	const at = new Map<string, HTMLElement>();
	const outside = () => ({ now: serverNow(), night: dusk && (hour >= 19 || hour < 6), crowd: Math.max(1, Math.round((crowd(hour) * Math.min(wide, 400)) / 400)), due, wagon: room.active.length > 0 });

	function show() {
		if (!street) return;
		if (street.turn !== turn) {
			turn = street.turn;
			people = [...street.people];
			car = street.coming ? street.car : null;
			cart = street.wagon?.dir ?? null;
		}
		const now = serverNow();
		const here = street.car && now < street.car.at + STAND ? street.car : (due.find((d) => d.at > now + 5_000 && d.id !== street!.car?.id) ?? null);
		if (here?.id !== next?.id) next = here;
		wait = here ? Math.max(0, Math.round((here.at - now) / 60_000)) : null;
		standing = !!street.car && now >= street.car.at && now < street.car.at + STAND;
		for (const p of street.people) place(`p${p.key}`, p.x, p.dir);
		if (street.wagon) place('wagon', street.wagon.x, street.wagon.dir);
		if (street.car) place('car', carAt(now - street.car.at, street.stop, street.width, street.car.dir), 1);
	}
	function place(key: string, x: number, dir: 1 | -1) {
		const el = at.get(key);
		if (el) el.style.transform = `translateX(${(x * unit).toFixed(1)}px)${dir < 0 ? ' scaleX(-1)' : ''}`;
	}
	/** Keeps an element under its key, and puts it in its place as it arrives. */
	const keep = (key: string) => (el: HTMLElement) => {
		at.set(key, el);
		untrack(show);
		return () => void at.delete(key);
	};
	$effect(() => {
		if (!wide) return;
		void station;
		untrack(() => {
			street = new Street(wide, outside());
			stop = street.stop;
			turn = -1;
			show();
		});
	});
	// The plate keeps to the feed when nothing moves too: with Moving pictures off, or under an open room.
	$effect(() => {
		void live.clock;
		void due;
		untrack(show);
	});
	function step(ms: number) {
		if (!street) return;
		street.tick(ms, outside());
		show();
	}
	const lamps = $derived(Array.from({ length: Math.ceil(wide / 118) }, (_, i) => 52 + i * 118));
</script>

<div class="life hqa" class:dusk class:nyc={theme === 'nyc'} bind:clientWidth={w} bind:clientHeight={h} style:--unit="{unit}px" {@attach (n) => held(n, step, running)} {@attach (n) => alive(n, { running })}>
	<div aria-hidden="true">
		{#if wired}<span class="wire"></span>{/if}
		{#each lamps as x (x)}
			<svg class="post" style:left="{(x - 6) * unit}px" viewBox="0 0 12 56" focusable="false">
				<g stroke="#263238" stroke-width=".4">
					<circle class="glow" cx="6" cy="22" r="9" fill="#F2D88E" fill-opacity=".22" stroke="none" /><circle class="glow" cx="6" cy="22" r="5" fill="#F2D88E" fill-opacity=".35" stroke="none" />
					{#if wired}<path d="M6 21V6.4" stroke-width="1" /><path d="M2 8.4H10" stroke-width=".6" />{/if}
					<path d="M5.4 25H6.6L7 50H5Z" fill="#33403F" /><path d="M3.8 56 4.6 50H7.4L8.2 56Z" fill="#33403F" /><path d="M4 25.4H8" stroke-width=".9" />
					<path d="M4.4 24.6 3.8 19.6H8.2L7.6 24.6Z" class="pane" /><path d="M3.2 19.6 6 16.8 8.8 19.6Z" fill="#33403F" />
				</g>
			</svg>
		{/each}
		<svg class="post" style:left="{(stop - 6) * unit}px" viewBox="0 0 12 56" focusable="false"><path d="M5.4 5H6.6V56H5.4Z" fill="#33403F" stroke="#263238" stroke-width=".3" /></svg>
		{#each people as p (p.key)}
			<div class="who" {@attach keep(`p${p.key}`)}><Inked grain={false}><Passer act={p.act} walk={!p.still} /></Inked></div>
		{/each}
		{#if car}
			{#key car.id}<div class="car" {@attach keep('car')}><Inked grain={false}><Streetcar {car} {wired} still={standing} /></Inked></div>{/key}
		{/if}
		{#if cart !== null}
			<div class="who wagon" {@attach keep('wagon')}>
				<Inked grain={false}><svg viewBox="-26 -16 52 48" focusable="false">
					{#if motor}{@render van(-12, true, true)}{:else}<g class="mv-bob">{@render horse(1.4)}</g>{@render wagon(-15, true, true, false, true)}{/if}
				</svg></Inked>
			</div>
		{/if}
	</div>
	{#if station}
		<a class="plate" style:left="{stop * unit}px" href="#/station/{station}">
			<b>{desk.name(station)}</b>
			{#if next && wait !== null}
				<span class="next"><Chip id={next.route} link={false} /><span class="to">{next.sign}</span><span class="num">{wait ? `${wait} min` : 'now'}</span></span>
			{/if}
		</a>
	{/if}
</div>

<style>
	/* A strip as high as the lamp posts, its foot on the pavement; as wide as the street. */
	.life {
		position: absolute;
		left: 0;
		right: 0;
		bottom: calc(var(--foot) - 8px);
		height: calc(var(--fl) / 32 * 56);
		pointer-events: none;
	}
	.who,
	.car,
	.post {
		position: absolute;
		bottom: 0;
	}
	.post {
		height: 100%;
		width: calc(12 * var(--unit));
		overflow: visible;
	}
	.who {
		left: calc(-26 * var(--unit));
		bottom: 4px;
		width: calc(52 * var(--unit));
		height: calc(48 * var(--unit));
		will-change: transform;
	}
	.car {
		left: calc(-44 * var(--unit));
		bottom: 1px;
		width: calc(88 * var(--unit));
		height: calc(48 * var(--unit));
		will-change: transform;
	}
	.wagon {
		bottom: 0;
	}
	/* What rolls goes evenly from each of its eight places a second to the next; those on foot step. */
	.car,
	.wagon {
		transition: transform 0.125s linear;
	}
	.who :global(svg),
	.car :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.wire {
		position: absolute;
		left: 0;
		right: 0;
		bottom: calc(47.4 * var(--unit) + 1px);
		border-top: 1px solid #263238;
	}
	.pane {
		fill: #e6eeec;
	}
	.dusk .pane {
		fill: #f2d88e;
	}
	/* Lamplight on them all, as in the rooms. */
	.dusk .who,
	.dusk .car {
		filter: brightness(0.86) sepia(0.18);
	}
	.plate {
		position: absolute;
		bottom: calc(49 * var(--unit));
		transform: translateX(-50%);
		box-sizing: border-box;
		min-height: 24px;
		max-width: 230px;
		padding: 2px 8px 3px;
		border: 2px solid #263238;
		background: #f7f3e6;
		color: #263238;
		font-family: var(--display);
		font-size: 0.95rem;
		line-height: 1.25;
		text-align: center;
		text-decoration: none;
		white-space: nowrap;
		pointer-events: auto;
	}
	.plate:hover {
		background: #fff;
	}
	.plate:focus-visible {
		outline: 3px solid #d9b66a;
		outline-offset: 1px;
	}
	.plate b,
	.to {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.next {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		font-size: 0.88rem;
	}
</style>
