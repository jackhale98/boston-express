// The app's screens and the bottom bar: Office (the building, Jobs, On the way), Network (Board, Timetable,
// Almanac) and Passport; Settings is the gear in the header. Every address is a hash route (#/...), and the old
// ones (#/board, #/timetable, #/almanac, #/express) keep working. A room opens over the building as a sheet and
// carries its own address, #/?room=porters, so it can be linked to.
import { isRoomId, ROOM, type RoomId } from '#lib/game/hq/rooms.ts';

/** The route of a hash address, without its query or anchor: '#/?room=depot' is '/'. */
export function pathOf(hash: string): string {
	const p = hash.replace(/^#/, '').replace(/[?#].*$/, '');
	return p || '/';
}

/** What opens over the building: a room, the next move (the scaffold over the roof), or headquarters' showpieces. */
export type SheetId = RoomId | 'move' | 'pieces';

/** The room an address opens over the building, if any. */
export function roomOf(hash: string): SheetId | null {
	if (pathOf(hash) !== '/') return null;
	const q = /\?([^#]*)/.exec(hash.replace(/^#/, ''));
	const id = q ? new URLSearchParams(q[1]).get('room') : null;
	return isRoomId(id) || id === 'move' || id === 'pieces' ? id : null;
}

export const roomHref = (id: SheetId) => `#/?room=${id}`;

export const JOBS = '#/jobs';
export const ON_THE_WAY = '#/on-the-way';
/** A shipment's own address on On the way: its waybill, or the trip's story once it is in. Notifications open it. */
export const jobHref = (id: string) => `${ON_THE_WAY}?job=${encodeURIComponent(id)}`;
/** The shipment an address asks for, if any. */
export function jobOf(hash: string): string | null {
	if (pathOf(hash) !== '/on-the-way') return null;
	const q = /\?([^#]*)/.exec(hash.replace(/^#/, ''));
	return q ? new URLSearchParams(q[1]).get('job') : null;
}
/** The telegraph's log, in its room. */
export const TELEGRAPH = roomHref('telegraph');

/** The three views of the Network screen, each its own address (the old tabs' addresses). */
export const NETWORK_VIEWS = [
	{ id: 'board', href: '#/board', label: 'Board' },
	{ id: 'timetable', href: '#/timetable', label: 'Timetable' },
	{ id: 'almanac', href: '#/almanac', label: 'Almanac' }
] as const;
export type NetworkView = (typeof NETWORK_VIEWS)[number]['id'];

export function networkView(path: string): NetworkView | null {
	const v = NETWORK_VIEWS.find((x) => path === `/${x.id}` || path.startsWith(`/${x.id}/`));
	return v ? v.id : null;
}

export type Tab = 'office' | 'network' | 'passport';

/** Which tab of the bottom bar a route belongs to (Settings and unknown pages light none). */
export function tabOf(path: string): Tab | null {
	if (path === '/' || path === '/jobs' || path === '/on-the-way' || path.startsWith('/express')) return 'office';
	if (path === '/network' || networkView(path) || /^\/(line|train|station)(\/|$)/.test(path)) return 'network';
	if (path.startsWith('/passport')) return 'passport';
	return null;
}

/** The Office's own screens use the whole width (the building, Jobs, On the way), as do the Board and a line's page, with their map beside the list; the rest keep a reading column. */
export const fullWidth = (path: string) => tabOf(path) === 'office' || networkView(path) === 'board' || path.startsWith('/line/');

/** The two addresses show the same screen (only a room or an anchor differs): no fade, no jump to the top. */
export const samePage = (a: string, b: string) => pathOf(a) === pathOf(b);

const VIEW_KEY = 'bx.netview';
/** The Network view last looked at, for the tab to go back to. */
export function lastNetworkView(): NetworkView {
	try {
		const v = localStorage.getItem(VIEW_KEY);
		if (NETWORK_VIEWS.some((x) => x.id === v)) return v as NetworkView;
	} catch {
		/* storage blocked */
	}
	return 'board';
}
export function rememberNetworkView(v: NetworkView) {
	try {
		localStorage.setItem(VIEW_KEY, v);
	} catch {
		/* storage blocked */
	}
}

/** A way back from a station, train or line page to the Office screen (or room) it was opened from. */
export interface Origin {
	href: string;
	label: string;
}
/** The Network's own pages for one thing: a station, a train, a line. */
export const isDetail = (hash: string) => /^\/(station|train|line)\//.test(pathOf(hash));

/**
 * The way back to keep on arriving at `to` from `from`: an Office screen (the building, a room's sheet, Jobs, On
 * the way) gives one; going on from one station, train or line to another keeps it; anything else (the Board,
 * the Timetable, the Almanac, a link from outside) gives none. `via` is the room's address when the link was in
 * a room's sheet, which closes before the page changes.
 */
export function backTo(from: string | null | undefined, to: string, kept: Origin | null, via?: string | null): Origin | null {
	if (!isDetail(to) || from == null) return null;
	if (isDetail(from)) return kept;
	const f = pathOf(from);
	if (tabOf(f) !== 'office') return null;
	if (f === '/jobs') return { href: JOBS, label: 'Jobs' };
	if (f === '/on-the-way') return { href: ON_THE_WAY, label: 'On the way' };
	const room = roomOf(via && pathOf(via) === '/' ? via : from);
	if (room && isRoomId(room)) return { href: roomHref(room), label: ROOM[room].short ?? ROOM[room].name };
	return { href: '#/', label: 'Office' };
}
