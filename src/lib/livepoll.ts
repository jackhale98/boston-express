// Reading /live the light way. The trains come from /live?v=3 with If-None-Match, so an unchanged snapshot is
// a 304 of a few hundred bytes. The alerts (most of the bytes, changing only now and then) come from /alerts,
// fetched only when the tag the trains answer names differs from the one held. An older Dispatcher that answers
// ?v=3 with the old shape (alerts inside) is read as before.
import type { Alert, LiveSnapshot } from './feed';
import { unpackLive, unpackTrains, type PackedAlerts, type PackedLive, type PackedTrains } from './livewire';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
/**
 * A tag without its weak marker. Cloudflare marks an ETag weak (W/"…") when it compresses the answer on the way,
 * while /live's body names the alerts by the plain tag: compared as sent they never match, and the alerts would
 * never count as current.
 */
const strong = (tag: string) => tag.replace(/^W\//, '');

export class LiveClient {
	private trainsTag = '';
	private alertsTag = '';
	private alerts: Alert[] = [];
	/** When the server last read the alerts held here (alertsAt of the answer whose tag they match). */
	private alertsAt = 0;
	/** When the server said it looks at the trains next (its clock), from the last answer; null if it didn't say. */
	next: number | null = null;

	constructor(
		private base: string,
		private city: string,
		private fetcher: Fetch = (u, i) => fetch(u, i),
		/** Every answer, for the server's clock (Date). */
		private seen?: (res: Response, sentAt: number) => void
	) {}

	private async ask(path: string, tag: string): Promise<Response> {
		const sentAt = Date.now();
		const city = this.city === 'boston' ? '' : `${path.includes('?') ? '&' : '?'}city=${encodeURIComponent(this.city)}`;
		// no-store: the browser leaves the If-None-Match alone and hands a 304 back as it is.
		const res = await this.fetcher(`${this.base}${path}${city}`, { cache: 'no-store', headers: tag ? { 'if-none-match': tag } : {} });
		this.seen?.(res, sentAt);
		return res;
	}

	/** The latest snapshot, or null if it is the one already given. `fresh` asks for it whatever was given before. */
	async get(fresh = false): Promise<LiveSnapshot | null> {
		const res = await this.ask('/live?v=3', fresh ? '' : this.trainsTag);
		if (res.status === 304) return null;
		if (!res.ok) throw new Error(`Dispatcher ${res.status}`);
		const w = (await res.json()) as PackedTrains | PackedLive;
		if (w.v !== 3) {
			// A Dispatcher from before v3: everything in one, as before.
			this.trainsTag = '';
			this.next = null;
			return unpackLive(w);
		}
		this.trainsTag = res.headers.get('etag') ?? '';
		this.next = w.next ?? null;
		const named = strong(w.alertsTag);
		if (named !== this.alertsTag) await this.loadAlerts(named);
		if (named === this.alertsTag) this.alertsAt = w.alertsAt;
		return unpackTrains(w, this.alerts, this.alertsAt);
	}

	/** The alerts, if they changed. A failure keeps the ones held (and their age): the next answer tries again. */
	private async loadAlerts(named: string) {
		try {
			const res = await this.ask('/alerts', this.alertsTag);
			if (res.status === 304 || !res.ok) return;
			const tag = strong(res.headers.get('etag') ?? named);
			this.alerts = ((await res.json()) as PackedAlerts).alerts;
			this.alertsTag = tag;
		} catch {
			/* offline for a moment: the alerts held stand */
		}
	}
}
