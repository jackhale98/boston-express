// The company log and the words it uses.
import type { Network } from '../../network.svelte';
import { WALK } from '../routing.ts';
import type { Ctx, GameState, LogEntry, VehicleView } from './types.ts';

// ---------- the company log ----------

/**
 * What each kind of log entry is, and how it reads: the kind sets its colour in the telegraph.
 * Code reads `code`, never the words, so the wording can change freely.
 */
export const LOG_CODES = {
	opened: 'info',
	edition: 'info',
	/** Written before entries had codes. */
	legacy: 'info',
	took: 'info',
	loaded: 'info',
	carted: 'info',
	'first-drop': 'info',
	rerouted: 'info',
	'mail-run': 'info',
	'rent-paid': 'info',
	'chartered-line': 'info',
	rules: 'info',
	'branch-closed': 'info',
	delivered: 'good',
	upgraded: 'good',
	'mail-signed': 'good',
	'branch-opened': 'good',
	/** A branch made an agency, and an agency's room changed. */
	'branch-raised': 'good',
	'branch-room': 'good',
	/** The company moved: into its own building, or headquarters downtown (building.ts). */
	moved: 'good',
	/** A showpiece bought for a room at headquarters (hq/showpieces.ts). */
	fitted: 'good',
	'office-opened': 'good',
	'new-charter': 'good',
	/** A logbook entry met (standing.ts). */
	logbook: 'good',
	/** A cargo kind off probation: a full licence. */
	licensed: 'good',
	objective: 'good',
	promoted: 'good',
	'booking-signed': 'info',
	'booking-done': 'good',
	'booking-lapsed': 'bad',
	'carry-started': 'info',
	'carry-dropped': 'bad',
	medal: 'good',
	history: 'good',
	'delivered-late': 'warn',
	cracked: 'warn',
	night: 'warn',
	'last-call': 'warn',
	'running-late': 'warn',
	held: 'bad',
	'branch-lost': 'bad'
} as const satisfies Record<string, 'info' | 'good' | 'warn' | 'bad'>;
export type LogCode = keyof typeof LOG_CODES;

/** What is worth a notification on the player's phone: news from while they were away, never their own actions. */
export const NOTIFY_CODES: ReadonlySet<LogCode> = new Set<LogCode>([
	'booking-done',
	'booking-lapsed',
	'promoted',
	'delivered',
	'delivered-late',
	'held',
	'running-late',
	'last-call',
	'night',
	'branch-lost',
	'new-charter',
	'logbook',
	'licensed',
	'objective',
	'medal',
	'history'
]);
export const notifies = (e: LogEntry) => NOTIFY_CODES.has(e.code);

export const LOG_KEEP = 80;

export function log(s: GameState, ctx: Ctx, code: LogCode, text: string, shipment?: string) {
	s.logSeq = (s.logSeq ?? 0) + 1;
	s.log.unshift({ id: s.logSeq, t: ctx.now, code, kind: LOG_CODES[code], text, shipment });
	if (s.log.length > LOG_KEEP) s.log.length = LOG_KEEP;
}

/** Entries written after the one with id `after`, newest first. */
export const logSince = (s: GameState, after: number): LogEntry[] => s.log.filter((e) => e.id > after);
/** The id of the newest entry: hand it to logSince later to get what came after. */
export const logHead = (s: GameState): number => s.log[0]?.id ?? 0;
export const name = (ctx: Ctx, id: string) => ctx.net.stations[id]?.name ?? id;
export const routeName = (net: Network, id: string) => {
	if (id === WALK) return 'porter’s cart';
	const r = net.routes.find((x) => x.id === id);
	if (!r) return id;
	return r.mode === 'commuter' ? `${r.name} train` : r.mode === 'bus' && !/ bus$/i.test(r.name) ? `${r.name} bus` : r.name;
};
/** A train known by when it set out, as New York's are, and a boat placed from the timetable; not by a number. */
export const byClock = (label: string) => /^\d+:\d\d [ap]m$/.test(label);
/** A line's train by name: "Red Line 1854", "Route 28 bus 1702", "the 7:40 am Hingham/Hull Ferry", "the 5:26 pm 4 train". */
export const trainOn = (line: string, label = '') => (byClock(label) ? `the ${label} ${line}` : `${line} ${label}`.trim());
export const vehicleWords = (net: Network, v: VehicleView): string => trainOn(routeName(net, v.routeId), v.label);


export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
