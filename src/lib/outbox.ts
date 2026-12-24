// The player's actions on their way to the server, numbered, kept on the device until it has applied them. Every tab
// of the app shares one queue: an action takes its number in the same storage transaction that queues it, so two tabs
// never number two actions alike (the server skips a number it has seen), and none writes over what another queued.
// Any tab sends what is waiting, so an action from a tab since closed goes with the next one open.
import { get, update } from 'idb-keyval';
import type { GameEvent } from './game/engine';

export const OUTBOX_KEY = 'bx.outbox';

/** The device's name to the server, the last number given out, and the actions waiting. The three are never lost apart. */
interface Box {
	device: string;
	seq: number;
	pending: { seq: number; ev: GameEvent }[];
}

const newDevice = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `d${Date.now()}${Math.random().toString(36).slice(2)}`);
const isBox = (x: unknown): x is Box => !!x && !!(x as Box).device && Array.isArray((x as Box).pending);

export class Outbox {
	/** The queue as this tab last saw it. */
	private box: Box = { device: newDevice(), seq: 0, pending: [] };
	/** Actions taken here whose number is still being given out. */
	private fresh: GameEvent[] = [];
	/** Storage can't be used (private browsing, a full disk): the queue lives in this tab alone. */
	private broken = false;
	/** The company has left this device: nothing more is kept. */
	closed = false;
	private work: Promise<unknown> = Promise.resolve();

	/** Told how many actions are waiting whenever that may have changed. */
	constructor(private changed: (waiting: number) => void = () => {}) {}

	get device() {
		return this.box.device;
	}
	/** The number of the last action queued, by any tab. */
	get seq() {
		return this.box.seq;
	}
	/** Everything waiting that has its number, oldest first. */
	get pending() {
		return this.box.pending;
	}
	/** Every action the server may not have yet, oldest first. */
	get events(): GameEvent[] {
		return [...this.box.pending.map((p) => p.ev), ...this.fresh];
	}
	get waiting() {
		return this.box.pending.length + this.fresh.length;
	}
	/** Actions here still without a number. */
	get unnumbered() {
		return this.fresh.length;
	}

	/** Change the stored queue in one go, from what it holds now: another tab may have added to it. */
	private change(fn: (b: Box) => void, stored: () => void = () => {}): Promise<void> {
		const run = async () => {
			if (this.closed) return;
			let next = this.box;
			const from = (old: unknown) => {
				next = structuredClone(isBox(old) ? old : this.box);
				fn(next);
				return next;
			};
			if (!this.broken)
				await update(OUTBOX_KEY, from).catch(() => {
					this.broken = true;
				});
			if (this.broken) from(this.box);
			this.box = next;
			stored();
			this.changed(this.waiting);
		};
		const p = this.work.then(run);
		this.work = p;
		return p;
	}

	/** Queue an action just taken. */
	add(ev: GameEvent) {
		const plain = JSON.parse(JSON.stringify(ev)) as GameEvent;
		this.fresh.push(plain);
		this.changed(this.waiting);
		void this.change(
			(b) => {
				b.pending.push({ seq: ++b.seq, ev: plain });
			},
			() => {
				this.fresh = this.fresh.filter((x) => x !== plain);
			}
		);
	}

	/** Once every action here has its number: the queue as it stands, other tabs' actions included. */
	async ready(): Promise<void> {
		const p = this.work.then(async () => {
			if (this.broken || this.closed) return;
			try {
				const kept = await get(OUTBOX_KEY);
				if (isBox(kept)) this.box = kept;
			} catch {
				this.broken = true;
			}
			this.changed(this.waiting);
		});
		this.work = p;
		return p;
	}

	/** The server has everything up to this number. */
	done(seq: number): Promise<void> {
		return this.change((b) => {
			b.pending = b.pending.filter((p) => p.seq > seq);
		});
	}
	/** Nothing waiting is wanted any more (another company joined, or syncing turned off). */
	clear(): Promise<void> {
		return this.change((b) => {
			b.pending = [];
		});
	}
}
