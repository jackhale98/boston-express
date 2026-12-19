/// <reference types="node" />
// A Dispatcher in Node: its own SQLite from node:sqlite, an in-memory D1 with the real schema, and an alarm
// that is only recorded. Enough to drive the tick and the player paths without the Workers runtime.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { Dispatcher } from '../../src/dispatcher';
import type { Env } from '../../src/env';

const norm = (v: unknown) => (v instanceof Uint8Array ? new Uint8Array(v) : v);

/** Just enough of D1: prepare/bind/run/first/all and batch, on the real schema. */
export function fakeD1(): D1Database & { db: DatabaseSync } {
	const db = new DatabaseSync(':memory:');
	db.exec(readFileSync(new URL('../../schema.sql', import.meta.url).pathname, 'utf8') as string);
	const stmt = (sql: string, args: unknown[] = []): any => ({
		bind: (...a: unknown[]) => stmt(sql, a),
		run: async () => ({ success: true, meta: { changes: Number(db.prepare(sql).run(...(args.map(norm) as never[])).changes) } }),
		first: async () => db.prepare(sql).get(...(args.map(norm) as never[])) ?? null,
		all: async () => ({ results: db.prepare(sql).all(...(args.map(norm) as never[])) })
	});
	return {
		db,
		prepare: (sql: string) => stmt(sql),
		batch: async (list: { run(): Promise<unknown> }[]) => {
			const out = [];
			for (const s of list) out.push(await s.run());
			return out;
		}
	} as unknown as D1Database & { db: DatabaseSync };
}

export function makeDispatcher(env: Partial<Env> = {}) {
	const sqlite = new DatabaseSync(':memory:');
	let alarm: number | null = null;
	const ctx = {
		blockConcurrencyWhile: async <T>(fn: () => Promise<T>) => fn(),
		storage: {
			sql: {
				exec: (query: string, ...args: unknown[]) => {
					const rows = sqlite.prepare(query).all(...(args as never[]));
					return { toArray: () => rows };
				}
			},
			getAlarm: async () => alarm,
			setAlarm: async (t: number) => void (alarm = t)
		}
	};
	const db = fakeD1();
	const fullEnv = { DB: db, ALLOWED_ORIGINS: 'https://standclear.org', TICK_SECONDS: '15', VAPID_SUBJECT: 'mailto:test@example.com', ...env } as Env;
	const d = new Dispatcher(ctx as unknown as DurableObjectState, fullEnv);
	return { d, priv: d as any, db, alarm: () => alarm };
}
