// The first steps of a new company, as the screens see them: which step it is (game/guide.ts works that out), what to
// ring (`data-point`), and whether the player closed them. The counter, the loading dock and the building say here what
// they have open.
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { live } from './live.svelte.ts';
import { game } from './game/store.svelte.ts';
import { progressOf, shopFor } from './game/engine.ts';
import { cityPack } from './game/meta.ts';
import { isNew, nextStep, type Spot, type Step } from './game/guide.ts';
import { goToCity } from './goto.ts';
import { desk } from './hq/desk.svelte.ts';
import { pathOf } from './hq/nav.ts';

/** 'off' once closed, 'seen' once a waybill was looked at. Kept with the company: a new one starts afresh. */
const KEY = 'bx.guide';
const kept = () => {
	try {
		return localStorage.getItem(KEY) ?? '';
	} catch {
		return '';
	}
};
const keep = (v: string) => {
	try {
		if (v) localStorage.setItem(KEY, v);
		else localStorage.removeItem(KEY);
	} catch {
		/* storage blocked: the steps come back next time */
	}
};

class Guide {
	private note = $state(kept());
	/** The counter's: the job open there, and whether the one to open is the trial job. */
	job = $state<'open' | 'stuck' | null>(null);
	trial = $state(false);
	/** The loading dock's: a waybill is open. */
	waybill = $state(false);
	/** The building's: the room open over it. */
	room = $state<string | null>(null);

	improved = $derived(!!game.state && (Object.values(game.state.upgrades).some((n) => n > 0) || Object.keys(game.state.offices).length > 0));
	private deliveries = $derived(game.state ? progressOf(game.state).deliveries : 0);
	/** The company is still at its first steps, whether or not they show (Settings offers them again). */
	fresh = $derived(!!game.state && !game.founding && isNew({ improved: this.improved, deliveries: this.deliveries }));
	/** The steps are showing somewhere: other prompts wait their turn. */
	on = $derived(this.fresh && this.note !== 'off');

	step = $derived.by((): Step | null => {
		const s = game.state;
		if (!this.on || !s || !desk.net) return null;
		const path = pathOf(page.url.hash);
		if (path.startsWith('/settings') || path === '/privacy') return null;
		const last = s.ledger[0];
		return nextStep({
			improved: this.improved,
			deliveries: this.deliveries,
			active: desk.activeAll.length,
			seen: this.note === 'seen',
			path,
			job: this.job,
			trial: this.trial,
			waybill: this.waybill,
			room: this.room,
			cash: s.cash,
			price: shopFor(s, cityPack(s.city), 'porters').cost,
			paid: last ? Math.round(last.payout) : 0,
			away: desk.office ? null : cityPack(s.city).name
		});
	});
	spot = $derived<Spot | null>(this.step?.spot ?? null);
	/** The shipment waited for: the first still on its way. */
	riding = $derived.by(() => {
		void live.updatedAt;
		return desk.activeAll[0] ?? null;
	});

	/** For an element the steps may mean: `data-point={guide.at('take')}`. */
	at = (spot: string) => (this.spot === spot ? '' : undefined);

	saw() {
		if (this.on && this.note !== 'seen') keep((this.note = 'seen'));
	}
	close() {
		keep((this.note = 'off'));
	}
	/** Shown again from Settings. */
	open() {
		keep((this.note = ''));
	}

	/** A tap on the slip does what it says. A job is the player's own choice: there it only brings the button into view. */
	go() {
		const st = this.step;
		if (!st) return;
		if (st.home && game.state) return void goToCity(game.state.city);
		const el = document.querySelector<HTMLElement>('[data-point]');
		if (st.spot === 'take') {
			el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
			el?.focus({ preventScroll: true });
		} else if (el && st.spot !== 'office') el.click();
		else if (st.href) void goto(st.href);
	}
}

export const guide = new Guide();
