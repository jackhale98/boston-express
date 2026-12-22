// What is kept about a company beyond its save, and for how long: the daily copies, signing its other devices out,
// and deleting it for good.
import { datesOnly, type Book } from '../../src/lib/book';
import { blobBytes, gunzipJson, gzipJson, sha256Hex } from './codec';

/** Every table with rows of a company's own, by player_id (its players row aside). A new one belongs here. */
export const companyRows = ['saves', 'save_backups', 'devices', 'sessions', 'passkeys', 'day_results'];

/** Daily copies are kept this long; a company's latest copy is always kept. */
export const BACKUP_KEEP_MS = 7 * 86_400_000;
/** How long a deleted company's hash is remembered, for a device that hasn't been opened since. */
export const DELETED_KEEP_MS = 400 * 86_400_000;
/** Saves copied in one statement. */
const BACKUP_PAGE = 200;

/**
 * Take the time of day off the stamps in every save written before stamps were dates only (book.ts, dayOnly), for
 * companies nobody has opened since. Run once (dispatcher.ts, sweep). The save's revision and time stay, and one
 * written meanwhile is left to its own write. Returns how many changed.
 */
export async function dateSaves(db: D1Database): Promise<number> {
	let n = 0;
	for (let after = ''; ; ) {
		const { results } = await db
			.prepare('SELECT player_id, updated_at, rev, state FROM saves WHERE player_id > ? ORDER BY player_id LIMIT 50')
			.bind(after)
			.all<{ player_id: string; updated_at: number; rev: number; state: unknown }>();
		if (!results?.length) return n;
		after = results.at(-1)!.player_id;
		const writes: D1PreparedStatement[] = [];
		for (const r of results) {
			try {
				const kept = await gunzipJson<{ book?: Book }>(blobBytes(r.state));
				const book = datesOnly(kept.book);
				if (JSON.stringify(book) === JSON.stringify(kept.book ?? {})) continue;
				writes.push(
					db.prepare('UPDATE saves SET state = ? WHERE player_id = ? AND rev = ? AND updated_at = ?').bind(await gzipJson({ ...kept, book }), r.player_id, r.rev, r.updated_at)
				);
			} catch (e) {
				console.error('damaged save', r.player_id, e);
			}
		}
		if (writes.length) await db.batch(writes);
		n += writes.length;
	}
}

/** Copy every save that has changed since its last copy, as `day`'s. Returns how many. */
export async function backUpSaves(db: D1Database, day: string): Promise<number> {
	let n = 0;
	for (let page = 0; page < 250; page++) {
		const r = await db
			.prepare(
				`INSERT OR REPLACE INTO save_backups (player_id, day, rev, engine, state, saved_at)
				 SELECT s.player_id, ?, s.rev, s.engine, s.state, s.updated_at FROM saves s
				 WHERE NOT EXISTS (SELECT 1 FROM save_backups b WHERE b.player_id = s.player_id AND b.saved_at >= s.updated_at) LIMIT ?`
			)
			.bind(day, BACKUP_PAGE)
			.run();
		const done = r.meta?.changes ?? 0;
		n += done;
		if (done < BACKUP_PAGE) break;
	}
	return n;
}

/** Clear copies past their week (never a company's latest) and the hashes of companies deleted long ago. */
export async function sweepKept(db: D1Database, now: number): Promise<void> {
	const day = new Date(now - BACKUP_KEEP_MS).toISOString().slice(0, 10);
	await db.batch([
		db.prepare('DELETE FROM save_backups WHERE day < ? AND EXISTS (SELECT 1 FROM save_backups n WHERE n.player_id = save_backups.player_id AND n.day > save_backups.day)').bind(day),
		db.prepare('DELETE FROM deleted WHERE at < ?').bind(now - DELETED_KEEP_MS)
	]);
}

/** The newest daily copy of a company that `open` can read, or null. */
export async function readBackups<T>(db: D1Database, id: string, open: (blob: unknown) => Promise<T>): Promise<T | null> {
	const { results } = await db.prepare('SELECT day, state FROM save_backups WHERE player_id = ? ORDER BY day DESC').bind(id).all<{ day: string; state: unknown }>();
	for (const r of results ?? []) {
		try {
			return await open(r.state);
		} catch (e) {
			console.error('damaged copy', id, r.day, e);
		}
	}
	return null;
}

/** Delete everything of a company's, in one transaction, leaving only the hash of its random id. */
export async function deleteCompany(db: D1Database, id: string, now: number): Promise<void> {
	await db.batch([
		...companyRows.map((t) => db.prepare(`DELETE FROM ${t} WHERE player_id = ?`).bind(id)),
		db.prepare('DELETE FROM players WHERE id = ?').bind(id),
		db.prepare('INSERT OR REPLACE INTO deleted (hash, at) VALUES (?, ?)').bind(await sha256Hex(id), now)
	]);
}

export async function wasDeleted(db: D1Database, id: string): Promise<boolean> {
	return !!(await db.prepare('SELECT 1 AS yes FROM deleted WHERE hash = ?').bind(await sha256Hex(id)).first());
}

/**
 * Leave one device signed in: `hash` (its secret's) becomes the company's own, every other device's key and
 * notifications go, and with `passkeys` the saved passkeys too, so none can sign back in.
 */
export async function signOutOthers(db: D1Database, id: string, hash: string, keepDevice: string, passkeys: boolean): Promise<void> {
	await db.batch([
		db.prepare('UPDATE players SET secret_hash = ? WHERE id = ?').bind(hash, id),
		db.prepare('DELETE FROM sessions WHERE player_id = ?').bind(id),
		db.prepare('DELETE FROM devices WHERE player_id = ? AND id != ?').bind(id, keepDevice),
		...(passkeys ? [db.prepare('DELETE FROM passkeys WHERE player_id = ?').bind(id)] : [])
	]);
}
