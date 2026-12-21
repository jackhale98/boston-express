// When a company's save goes to D1. The Durable Object's copy is the one that counts; D1 is where it is kept.
// A tick that moves cargo changes the save nearly every minute (a train seen, a minute of margin), and every
// such change still moves the revision, so open devices see it at their next pull. Writing each one to D1 was
// about 57 writes an hour for a busy company; now only the changes that matter go straight in (money, a shipment
// taken or finished, news worth a notification, a lot boarding, leaving or missing a train), and the rest (the
// margin, a train seen again) wait for a checkpoint every few minutes.
import { notifies, type GameState } from '../../src/lib/game/engine';

/** Progress with nothing weighty in it is written at most this often. */
export const CHECKPOINT_MS = 8 * 60_000;
/** A save whose only change is the clock (lastTick) is written this often, so a restart has little to catch up. */
export const CLOCK_MS = 10 * 60_000;
/** players.last_seen is written at most this often per company (it only decides when idle companies are cleared). */
export const LAST_SEEN_MS = 15 * 60_000;

/**
 * The next revision. Revisions count up as ever, but never stand below the clock in seconds: a copy changed in
 * memory and not yet written can have handed devices a revision D1 never saw, and after a restart the next
 * change must still read as newer to them (one change a tick is far slower than one a second).
 */
export function nextRev(rev: number, now: number): number {
	return Math.max(rev + 1, Math.floor(now / 1000));
}

/**
 * What would hurt to lose: cash, each shipment and whether it is still moving, the newest log entry worth a
 * notification (so a notification never tells of something a restart then forgets), and every move a lot makes:
 * boarding a train, leaving one, changing, being left behind (its leg, state and train, and the trip's story so
 * far). A restart that lost one of those would turn a real trip into the dispatcher's estimate in its story.
 * A change here is written at once; anything else (the margin, a train seen again) at the checkpoint.
 */
export function weightKey(s: GameState): string {
	const lots = (x: GameState['shipments'][number]) => x.lots.map((l) => `${l.leg}${l.state[0]}${l.vehicleId ?? ''}`).join('/');
	return `${s.log.find(notifies)?.id ?? 0}|${s.cash}|${s.shipments.map((x) => `${x.id}:${x.status}:${lots(x)}:${x.story?.length ?? 0}`).join(',')}`;
}

export interface SaveMarks {
	rev: number;
	state: GameState;
	/** The revision D1 holds. */
	savedRev: number;
	/** weightKey of the state D1 holds. */
	savedWeight: string;
	/** When D1 was last written for this company. */
	savedAt: number;
	/** The state's lastTick as D1 holds it. */
	savedTick: number;
}

/** Whether this company's save should go to D1 in this tick's batch. */
export function saveDue(doc: SaveMarks, now: number): boolean {
	if (doc.rev !== doc.savedRev) return weightKey(doc.state) !== doc.savedWeight || now - doc.savedAt >= CHECKPOINT_MS;
	return doc.state.lastTick !== doc.savedTick && now - doc.savedAt >= CLOCK_MS;
}

/** Whether players.last_seen should be written: a device came by well after the time it holds. */
export function seenDue(touchedAt: number, seenAt: number, leaving = false): boolean {
	return touchedAt > seenAt && (leaving || touchedAt - seenAt >= LAST_SEEN_MS);
}
