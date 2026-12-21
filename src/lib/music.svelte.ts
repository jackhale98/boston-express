// The game's music: "The Express Office Two-Step", in three versions of the same 124.8-second loop (see
// docs/music-source/README.md). Each screen has its version; changing screens starts the new one at the same
// point in the loop and crossfades, so the tune carries on. Off until the player turns it on (a phone on a train
// shouldn't start playing, or spend data on music, unasked), and stopped whenever the app is out of sight. The top
// bar's note button and Settings both turn it on and off, through music.set(), and both read music.on.
//
// The iPhone's ringer switch: music left on from an earlier visit starts as an "ambient" audio session, which
// plays alongside a podcast and goes quiet with the ringer off. Turning it on with a tap is asking to hear it now,
// so that switches to a "playback" session, which plays with the ringer off (and pauses other apps' audio, as any
// player does). Turned off, it goes back to ambient.
//
// Nothing is downloaded while it's off. The files are fetched only when first played and kept by the service worker; decoded, each takes about
// 44 MB of memory, so versions not heard for a couple of minutes are let go.

/** Raised whenever the music files are re-recorded (here and in the service worker's cache name). */
const MUSIC_EDITION = 3;
export const MUSIC_KEY = 'bx.music';
type Version = 'office' | 'line' | 'ledger';
const LOOP = 124.8;
const FADE = 1.5;
const LEVEL = 0.3;
const FORGET_MS = 120_000;

/** Only a player who chose the music hears it: never having chosen counts as off. */
export function musicOn(): boolean {
	try {
		return localStorage.getItem(MUSIC_KEY) === 'on';
	} catch {
		return false;
	}
}

/** Which version goes with a page, by its route: the office's two-step, the open line, or the quiet ledger. */
export function versionFor(route: string | null): Version {
	if (!route) return 'office';
	// Route groups ("/(network)/board") don't change what a page is.
	route = route.replace(/\/\([^)]+\)/g, '');
	if (/^\/(almanac|timetable)/.test(route)) return 'ledger';
	if (/^\/(board|line|train|station)/.test(route)) return 'line';
	return 'office';
}

class Music {
	private ctx: AudioContext | null = null;
	private bus: GainNode | null = null;
	private buffers = new Map<string, { buf: AudioBuffer; used: number }>();
	private loading = new Map<string, Promise<AudioBuffer | null>>();
	// The files themselves (about 1.5 MB each), kept once fetched: decoding is quick, the download is what lags.
	private bytes = new Map<string, Promise<ArrayBuffer>>();
	private prefetched = false;
	private playing: { version: Version; src: AudioBufferSourceNode; g: GainNode } | null = null;
	private t0: number | null = null;
	private want: Version = 'office';
	private unlocked = false;
	private ext = 'm4a';
	/** Whether the player has the music on (musicOn(), kept reactive for the top bar and Settings). */
	on = $state(false);

	/** Set up once: wait for the first tap (phones allow sound only after one), and go quiet when hidden. */
	init() {
		if (typeof window === 'undefined') return;
		this.on = musicOn();
		this.session('ambient');
		const a = document.createElement('audio');
		this.ext = a.canPlayType('audio/ogg; codecs="vorbis"') ? 'ogg' : 'm4a';
		// Every tap is a chance to (re)start: iPhone suspends the audio when the app goes to the background or a
		// call comes in, and only lets it resume from a tap. Cheap when already playing.
		const tap = () => {
			this.unlocked = true;
			if (!musicOn()) return;
			const ctx = this.audio();
			if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => {});
			if (!this.playing || this.playing.version !== this.want) void this.sync();
		};
		addEventListener('pointerdown', tap, { capture: true });
		addEventListener('keydown', tap, { capture: true });
		document.addEventListener('visibilitychange', () => {
			if (!this.ctx) return;
			if (document.hidden) void this.ctx.suspend();
			else if (musicOn() && this.playing) void this.ctx.resume();
		});
		setInterval(() => this.forget(), 30_000);
	}

	/** The page changed (or the setting did): play the version that goes with it. */
	show(version: Version) {
		this.want = version;
		void this.sync();
	}

	/** Turn the music on or off, remembered on this device. */
	set(on: boolean) {
		try {
			localStorage.setItem(MUSIC_KEY, on ? 'on' : 'off');
		} catch {
			/* ignore */
		}
		this.on = on;
		if (on) this.unlocked = true;
		this.session(on ? 'playback' : 'ambient');
		// A running context keeps the session it started with: suspended here, sync() resumes it under the new one.
		if (on && this.ctx?.state === 'running') void this.ctx.suspend().then(() => this.sync());
		else void this.sync();
	}

	/** The iPhone's audio session (Safari's audioSession; elsewhere nothing): see the note at the top. */
	private session(type: 'ambient' | 'playback') {
		try {
			const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
			if (s) s.type = type;
		} catch {
			/* not offered here */
		}
	}

	private async sync() {
		if (!musicOn()) {
			if (this.playing) this.fadeOut(this.playing);
			this.playing = null;
			return;
		}
		if (!this.unlocked || document.hidden) return;
		if (this.playing?.version === this.want) return;
		const version = this.want;
		const ctx = this.audio();
		if (!ctx) return;
		if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
		const buf = await this.load(`stand-clear-${version}`);
		// The page may have moved on, or the music been turned off, while this one was loading.
		if (!buf || this.want !== version || !musicOn() || this.playing?.version === version) return;
		const was = this.playing;
		this.playing = this.start(buf, version);
		if (was) this.fadeOut(was);
		this.whistleOnceADay();
		this.prefetch();
	}

	private audio(): AudioContext | null {
		try {
			if (!this.ctx) {
				this.ctx = new AudioContext();
				this.bus = this.ctx.createGain();
				this.bus.gain.value = LEVEL;
				this.bus.connect(this.ctx.destination);
			}
			return this.ctx;
		} catch {
			return null;
		}
	}

	private load(name: string): Promise<AudioBuffer | null> {
		const have = this.buffers.get(name);
		if (have) {
			have.used = Date.now();
			return Promise.resolve(have.buf);
		}
		let p = this.loading.get(name);
		if (!p) {
			p = this.fetchBytes(name)
				// Decoding takes the buffer over, so decode a copy and keep the file for next time.
				.then((data) => this.ctx!.decodeAudioData(data.slice(0)))
				.then((buf) => {
					this.buffers.set(name, { buf, used: Date.now() });
					return buf;
				})
				.catch(() => null)
				.finally(() => this.loading.delete(name));
			this.loading.set(name, p);
		}
		return p;
	}

	private fetchBytes(name: string): Promise<ArrayBuffer> {
		let p = this.bytes.get(name);
		if (!p) {
			// The edition in the query, so a re-recorded file isn't served from an old cache.
			p = fetch(new URL(`music/${name}.${this.ext}?v=${MUSIC_EDITION}`, document.baseURI)).then((r) =>
				r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))
			);
			p.catch(() => this.bytes.delete(name)); // a failed fetch is tried again next time
			this.bytes.set(name, p);
		}
		return p;
	}

	/**
	 * Once the music is playing, fetch the other versions quietly, so the first switch to each is as quick as
	 * any later one, whether by a tab or by a link from a job.
	 */
	private prefetch() {
		if (this.prefetched) return;
		this.prefetched = true;
		setTimeout(() => {
			for (const v of ['office', 'line', 'ledger'] as Version[]) void this.fetchBytes(`stand-clear-${v}`).catch(() => {});
		}, 4000);
	}

	/** One clock for every version: a new one starts where the loop has got to, fading in. */
	private start(buf: AudioBuffer, version: Version) {
		const ctx = this.ctx!;
		const src = ctx.createBufferSource();
		const g = ctx.createGain();
		src.buffer = buf;
		src.loop = true;
		src.loopStart = 0;
		src.loopEnd = LOOP; // skips the AAC padding at the end of the m4a files
		this.t0 ??= ctx.currentTime;
		const offset = (ctx.currentTime - this.t0) % LOOP;
		g.gain.setValueAtTime(0, ctx.currentTime);
		g.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE);
		src.connect(g).connect(this.bus!);
		src.start(ctx.currentTime, offset);
		return { version, src, g };
	}

	private fadeOut({ src, g }: { src: AudioBufferSourceNode; g: GainNode }) {
		const ctx = this.ctx!;
		g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
		g.gain.linearRampToValueAtTime(0, ctx.currentTime + FADE);
		src.stop(ctx.currentTime + FADE + 0.05);
	}

	/** A distant whistle, at most once a service day, a little after the music first starts. */
	private whistleOnceADay() {
		const day = new Date(Date.now() - 3 * 3600_000).toDateString();
		try {
			if (localStorage.getItem('bx.whistle') === day) return;
			localStorage.setItem('bx.whistle', day);
		} catch {
			return;
		}
		setTimeout(async () => {
			if (!musicOn() || document.hidden || !this.ctx) return;
			const buf = await this.load('distant-whistle');
			if (!buf || !this.ctx) return;
			const src = this.ctx.createBufferSource();
			src.buffer = buf;
			src.connect(this.bus!);
			src.start();
			src.onended = () => this.buffers.delete('distant-whistle');
		}, 9_000);
	}

	/** Let go of versions not heard for a while: each holds tens of megabytes once decoded. */
	private forget() {
		const now = Date.now();
		const keep = this.playing ? `stand-clear-${this.playing.version}` : null;
		for (const [name, b] of this.buffers) if (name !== keep && now - b.used > FORGET_MS) this.buffers.delete(name);
		if (keep) {
			const b = this.buffers.get(keep);
			if (b) b.used = now;
		}
	}
}

export const music = new Music();
