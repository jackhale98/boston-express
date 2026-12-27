// A new company's first steps: take a job, see it ride a real train, hire porters. Which one comes next is read off
// the company and the screen it is on, never counted, so it is right after a reload, on another device, or when the
// player does things their own way. The words are the least that name the next thing to tap (Guide.svelte says them,
// and what they mean is ringed on the screen: `[data-point]` in app.css).

/** What gets the ring: a tab, a room, a row or a button. The rooms go by their own ids. */
export type Spot = 'office' | 'counter' | 'job' | 'take' | 'follow' | 'dock' | 'waybill' | 'porters' | 'hire';

export interface Facts {
	/** Improvements bought, of any kind. */
	improved: boolean;
	deliveries: number;
	/** Shipments on their way. */
	active: number;
	/** A waybill has been looked at while its cargo rode. */
	seen: boolean;
	/** The screen's route: '/', '/jobs', '/on-the-way' or another. */
	path: string;
	/** The job open on the counter, and whether it can be taken. */
	job: 'open' | 'stuck' | null;
	/** The job to open is the company's trial job (contracts.ts, starterContract). */
	trial: boolean;
	/** A shipment's waybill is open. */
	waybill: boolean;
	/** The room open over the building. */
	room: string | null;
	cash: number;
	/** What the first porters cost, and what the last delivery paid. */
	price: number;
	paid: number;
	/** The home city's name, when the city on screen is another with no office. */
	away: string | null;
}

export interface Step {
	stage: 1 | 2 | 3;
	say: string;
	spot: Spot | null;
	/** Where to go when the spot isn't on this screen. */
	href?: string;
	/** Back to the home city. */
	home?: true;
	/** Nothing to do but wait for the train: the slip says how long. */
	wait?: true;
}

/** Past this many deliveries with nothing bought, the player knows the way and is saving up. */
export const KNOWS = 4;

/** Is this company still at its first steps? */
export const isNew = (f: Pick<Facts, 'improved' | 'deliveries'>) => !f.improved && f.deliveries < KNOWS;

export function nextStep(f: Facts): Step | null {
	if (!isNew(f)) return null;
	const stage = f.deliveries ? 3 : f.active ? 2 : 1;
	if (f.away) return { stage, say: `Back to ${f.away}`, spot: null, home: true };

	if (stage === 2) {
		if (f.waybill) return { stage, say: 'It rides the real train', spot: null };
		if (f.seen) return { stage, say: '', spot: null, wait: true };
		if (f.path === '/on-the-way') return { stage, say: 'Open the waybill', spot: 'waybill' };
		return { stage, say: 'Go to the loading dock', spot: f.path === '/' ? 'dock' : f.path === '/jobs' ? 'follow' : 'office', href: '#/on-the-way' };
	}

	const paid = f.paid > 0 ? `Paid $${f.paid}. ` : '';
	if (stage === 3 && f.cash >= f.price) {
		if (f.path === '/' && f.room === 'porters') return { stage, say: `Hire them for $${f.price}`, spot: 'hire' };
		return { stage, say: `${paid}Now hire porters`, spot: f.path === '/' ? 'porters' : 'office', href: '#/?room=porters' };
	}

	// A job to take: the first one, or another to pay for the porters.
	const save = stage === 3 ? `Porters cost $${f.price}` : '';
	if (save && f.active) return { stage, say: save, spot: null, wait: true };
	if (f.path === '/jobs') {
		if (f.job === 'open') return { stage, say: 'Pick a train, then take it', spot: 'take' };
		if (f.job === 'stuck') return { stage, say: 'No way through: try another', spot: null };
		return { stage, say: save || (f.trial ? 'Open the trial parcels' : 'Open a job'), spot: 'job' };
	}
	return { stage, say: save || 'Open the front counter', spot: f.path === '/' ? 'counter' : 'office', href: '#/jobs' };
}
