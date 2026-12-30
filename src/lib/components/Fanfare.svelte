<script lang="ts" module>
	/** Whether milestones ring the station bell. On unless turned off in Settings. */
	export const SOUND_KEY = 'bx.sound';
	export function soundOn(): boolean {
		try {
			return localStorage.getItem(SOUND_KEY) !== 'off';
		} catch {
			return false;
		}
	}
</script>

<script lang="ts">
	// The moment something big changes: a new charter, a promotion, a line medal, an objective met, a page of
	// company history, a new office. A certificate is stamped across the screen, the station bell rings and
	// the phone gives a short buzz. Smaller things the player did themselves (an upgrade bought, a branch
	// opened, a mail route signed) get a stamp on a ribbon that clears itself.
	//
	// Only news since the last visit counts: the first time this runs on a device it notes where the company
	// log stands and cheers nothing, so a synced or restored company doesn't replay its whole history.
	import { game } from '#lib/game/store.svelte.ts';
	import type { LogEntry, Stage } from '#lib/game/engine/types.ts';
	import { stageIn } from '#lib/game/engine.ts';
	import { CITIES, type CityPack } from '#lib/game/meta.ts';
	import { city as view } from '#lib/city.svelte.ts';
	import { artFor } from '#lib/game/hq/frames.ts';
	import { FRONT_HEIGHT } from '#lib/hq/art/scene.ts';

	type Big = 'new-charter' | 'medal' | 'objective' | 'history' | 'office-opened' | 'promoted' | 'booking-done' | 'fitted' | 'moved';
	type Small = 'upgraded' | 'branch-opened' | 'branch-raised' | 'mail-signed' | 'booking-signed';
	interface Cheer {
		key: string;
		kind: Big;
		title: string;
		headline: string;
		body: string;
		/** Moving day's picture: the city, and the building it was a move into. */
		move?: { city: CityPack; to: Stage };
	}

	const BIG = new Set<string>(['new-charter', 'medal', 'objective', 'history', 'office-opened', 'promoted', 'booking-done', 'fitted', 'moved']);
	const SMALL = new Set<string>(['upgraded', 'branch-opened', 'branch-raised', 'mail-signed', 'booking-signed']);
	const SEEN_KEY = 'bx.cheered';
	/** News older than this when the app opens is left to the telegraph. */
	const FRESH_MS = 24 * 3600_000;

	const TITLES: Record<Big, string> = {
		'new-charter': 'A new charter',
		medal: 'Line medal',
		objective: 'Objective met',
		history: 'Company history',
		'office-opened': 'A new office',
		promoted: 'Promoted',
		'booking-done': 'Long contract complete',
		fitted: 'Installed',
		moved: 'Moving day'
	};

	let queue = $state<Cheer[]>([]);
	let ribbon = $state<{ key: string; text: string; kind: Small } | null>(null);
	let dlg = $state<HTMLDialogElement>();
	const shown = $derived(queue[0] ?? null);
	/** Pixels to a unit of the fronts in moving day's picture. */
	const SCALE = 1.35;

	function read(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	}
	function write(key: string, v: string) {
		try {
			localStorage.setItem(key, v);
		} catch {
			/* storage blocked: cheers may repeat, nothing worse */
		}
	}

	/** "New charter: Harbor. Boats join the board." becomes a headline and the sentence after it. */
	function split(e: LogEntry): Cheer {
		const kind = e.code as Big;
		const colon = e.text.indexOf(': ');
		let rest = colon > 0 && colon < 24 ? e.text.slice(colon + 2) : e.text;
		const stop = rest.search(/\.\s/);
		let headline = stop > 0 ? rest.slice(0, stop) : rest.replace(/\.$/, '');
		let body = stop > 0 ? rest.slice(stop + 2) : '';
		if (kind === 'fitted') {
			// "Marble counter. Front counter, Boston: 1 of 15 showpieces."
			const m = /^(.+?)\. (.+)$/.exec(e.text);
			if (m) [headline, body] = [m[1], m[2]];
		}
		if (kind === 'promoted') {
			// "Promoted to Route agent. Rush jobs pay 10% more."
			const m = /^Promoted to (.+?)\.\s*(.*)$/.exec(e.text);
			if (m) {
				headline = m[1];
				body = m[2];
			}
		}
		if (kind === 'medal' || kind === 'booking-done') headline = headline.charAt(0).toUpperCase() + headline.slice(1);
		if (kind === 'office-opened') {
			// "Opened an office in New York for $4,000. Work there starts…"
			const m = /in (.+?) for (\$[\d,]+)/.exec(headline);
			if (m) {
				body = `Bought for ${m[2]}. ${body}`;
				headline = m[1];
			}
		}
		if (kind === 'moved') return { key: `log${e.id}`, kind, title: TITLES[kind], ...moved(e.text) };
		return { key: `log${e.id}`, kind, title: TITLES[kind], headline, body };
	}

	/** A move, from its line in the log (engine/building.ts): into the company's own building, or downtown. */
	function moved(text: string): Pick<Cheer, 'headline' | 'body' | 'move'> {
		const packs = Object.values(CITIES);
		const down = text.startsWith('Headquarters');
		// The station's name in one piece: "14 St-Union Sq" never breaks at its hyphen.
		const at = (down ? /into the (.+) branch/ : /The old room at (.+?) stays/).exec(text)?.[1].replace(/ /g, '\u00a0').replace(/-/g, '\u2011');
		// The line downtown doesn't name the city: the one being played, unless only another has its headquarters.
		const there = packs.filter((c) => (down ? game.state && stageIn(game.state, c.id) === 3 : text.includes(` in ${c.name}.`)));
		const city = there.find((c) => c.id === view.id) ?? there[0];
		return {
			headline: down ? 'Headquarters downtown' : 'A building of your own',
			body: at ? (down ? `The company now runs from ${at}.` : `The old room at ${at} is your first branch.`) : '',
			move: city && { city, to: down ? 3 : 2 }
		};
	}

	// New company log entries.
	$effect(() => {
		const s = game.state;
		if (!s) return;
		const seq = s.logSeq;
		const raw = read(SEEN_KEY);
		const seen = raw === null ? null : Number(raw);
		write(SEEN_KEY, String(seq));
		// First run on this device, or a different company signed in: start from here.
		if (seen === null || !Number.isFinite(seen) || seen > seq) return;
		const now = Date.now();
		const fresh = s.log.filter((e) => e.id > seen && now - e.t < FRESH_MS).sort((a, b) => a.id - b.id);
		const big = fresh.filter((e) => BIG.has(e.code)).map(split);
		if (big.length) queue = [...queue, ...big];
		const small = fresh.filter((e) => SMALL.has(e.code)).at(-1);
		if (small && !big.length) showRibbon(small);
	});

	// Open the certificate when one is waiting, with the bell and a buzz.
	let rung = '';
	$effect(() => {
		if (!dlg) return;
		if (shown && !dlg.open) dlg.showModal();
		if (!shown && dlg.open) {
			dlg.close();
			resync();
		}
		if (shown && rung !== shown.key) {
			rung = shown.key;
			ring(shown.kind === 'new-charter' || shown.kind === 'promoted' || shown.kind === 'moved' ? 3 : 2);
			buzz([40, 60, 90]);
		}
	});

	/** Nothing to put back now the page scrolls in its own frame (scroller.ts); kept as the one place to do it. */
	function resync() {}

	function next() {
		queue = queue.slice(1);
	}

	let ribbonTimer: ReturnType<typeof setTimeout> | undefined;
	function showRibbon(e: LogEntry) {
		ribbon = { key: `log${e.id}`, text: e.text, kind: e.code as Small };
		ring(1);
		buzz([30]);
		clearTimeout(ribbonTimer);
		ribbonTimer = setTimeout(() => (ribbon = null), 4200);
	}

	function buzz(pattern: number[]) {
		try {
			navigator.vibrate?.(pattern);
		} catch {
			/* not on this device */
		}
	}

	// A station platform bell, struck `strikes` times: a few inharmonic partials that ring down.
	let audio: AudioContext | null = null;
	// Phones only let a page make sound after a tap, and news often lands between taps: wake the audio on
	// the first tap so the bell can ring later.
	$effect(() => {
		const wake = () => {
			if (!soundOn()) return;
			try {
				audio ??= new AudioContext();
				if (audio.state === 'suspended') void audio.resume();
			} catch {
				/* no audio here */
			}
		};
		addEventListener('pointerdown', wake, { once: true, capture: true });
		return () => removeEventListener('pointerdown', wake, { capture: true });
	});
	function ring(strikes: number) {
		if (!soundOn() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		try {
			audio ??= new AudioContext();
			if (audio.state === 'suspended') void audio.resume();
			const out = audio.createGain();
			out.gain.value = 0.16;
			out.connect(audio.destination);
			const t0 = audio.currentTime + 0.05;
			for (let k = 0; k < strikes; k++) {
				const t = t0 + k * 0.26;
				const base = k === strikes - 1 && strikes > 1 ? 784 : 659;
				for (const [ratio, level, decay] of [
					[1, 1, 1.6],
					[2.76, 0.42, 0.7],
					[5.4, 0.18, 0.35],
					[8.93, 0.08, 0.2]
				]) {
					const o = audio.createOscillator();
					const g = audio.createGain();
					o.type = 'sine';
					o.frequency.value = base * ratio;
					g.gain.setValueAtTime(0, t);
					g.gain.linearRampToValueAtTime(level, t + 0.004);
					g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
					o.connect(g).connect(out);
					o.start(t);
					o.stop(t + decay + 0.05);
				}
			}
		} catch {
			/* no audio here */
		}
	}
</script>

<!-- Escape is taken here: the browser keeps it from a certificate that a docked sheet was opened under. -->
<svelte:window
	onkeydown={(e) => {
		if (e.key !== 'Escape' || !shown || !dlg?.open) return;
		e.preventDefault();
		next();
	}}
/>
<dialog bind:this={dlg} class="fanfare" aria-labelledby="fanfare-head" onclose={() => {
		if (shown) next();
		resync();
	}} oncancel={(e) => (e.preventDefault(), next())}>
	{#if shown}
		{#key shown.key}
			<div class="burst" aria-hidden="true"></div>
			<div class="cert kind-{shown.kind}">
				<svg class="seal" viewBox="0 0 120 120" aria-hidden="true">
					<defs><path id="seal-ring" d="M60 60 m-41 0 a41 41 0 1 1 82 0 a41 41 0 1 1 -82 0" /></defs>
					<circle cx="60" cy="60" r="56" class="rim" />
					<circle cx="60" cy="60" r="50" class="tick" />
					<circle cx="60" cy="60" r="33" class="inner" />
					<text class="ring-text"><textPath href="#seal-ring" startOffset="0">Stand Clear express company, by charter</textPath></text>
					<g class="sym" transform="translate(60 60)">
						{#if shown.kind === 'new-charter'}
							<path d="M0-19 5.6-7.7 18-5.9 9-3.1 11.1 15.4 0 9.5-11.1 15.4-9 -3.1-18-5.9-5.6-7.7Z" />
						{:else if shown.kind === 'promoted'}
							<path d="M-16-4 0-15 16-4M-16 5 0-6 16 5M-16 14 0 3 16 14" class="stroke" />
						{:else if shown.kind === 'medal'}
							<path d="M-11-20h7l4 9 4-9h7l-7 13h-8Z" /><circle r="10.5" cy="7" /><circle r="6" cy="7" class="stroke thin" />
						{:else if shown.kind === 'objective'}
							<path d="M-14 1-4 11 15-10" class="stroke" />
						{:else if shown.kind === 'booking-done'}
							<path d="M-14-14h28v28h-28ZM-14-14 14 14M14-14-14 14" class="stroke" />
						{:else if shown.kind === 'fitted'}
							<path d="M-17 13h34M-13 13V6h26v7M-9 6C-9-6 9-6 9 6M0-3v-9M-5-12h10" class="stroke" />
						{:else if shown.kind === 'history'}
							<path d="M-16-12h13q3 0 3 3v22q0-3-3-3h-13ZM16-12h-13q-3 0-3 3v22q0-3 3-3h13Z" class="stroke" />
						{:else if shown.kind === 'moved'}
							<path d="M-17-9H5V8H-17ZM5-3H12L17 3V8H5M-10 12.5a2.6 2.6 0 1 0 .1 0M10 12.5a2.6 2.6 0 1 0 .1 0" class="stroke" />
						{:else}
							<path d="M-16 15V-3L0-15 16-3v18ZM-6 15V3h12v12" class="stroke" />
						{/if}
					</g>
				</svg>
				<p class="title">{shown.title}</p>
				<h2 id="fanfare-head">{shown.headline}</h2>
				{#if shown.move}
					{@const m = shown.move}
					<!-- Fetched when there's a move to show; the box is its size from the start, so the card never grows. -->
					<div class="moving" style:height="{FRONT_HEIGHT[artFor(m.city, m.to)] * SCALE + 14}px">
						{#await import('#lib/hq/art/MovePicture.svelte') then { default: MovePicture }}
							<MovePicture city={m.city} from={m.to === 3 ? 2 : 1} to={m.to} scale={SCALE} unveil />
						{/await}
					</div>
				{/if}
				{#if shown.body}<p class="body">{shown.body}</p>{/if}
				<form method="dialog">
					<button class="go" {@attach (b) => b.focus({ preventScroll: true })}>{queue.length > 1 ? 'Next' : 'Carry on'}</button>
				</form>
			</div>
		{/key}
	{/if}
</dialog>

{#if ribbon}
	{#key ribbon.key}
		<button class="ribbon" onclick={() => (ribbon = null)} aria-live="polite">
			<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M7 12.5l3.2 3.2L17 9" /></svg>
			<span>{ribbon.text}</span>
		</button>
	{/key}
{/if}

<style>
	.moving {
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		margin: 0 0 14px;
	}
	/* The dialog covers the screen exactly and clips the rays inside it: nothing may stick out past the
	   viewport, or iPhone grows the page under it and leaves the fixed bars adrift once it closes. */
	.fanfare {
		border: 0;
		padding: 0;
		margin: 0;
		background: transparent;
		color: var(--ink);
		max-width: none;
		max-height: none;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}
	.fanfare[open] {
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.fanfare::backdrop {
		background: color-mix(in srgb, var(--slate) 78%, transparent);
	}
	/* Poster rays behind the certificate, turning once as it lands. */
	.burst {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 150vmax;
		height: 150vmax;
		margin: -75vmax 0 0 -75vmax;
		z-index: 0;
		pointer-events: none;
		background: repeating-conic-gradient(from 0deg, color-mix(in srgb, var(--lamp) 30%, transparent) 0deg 7deg, transparent 7deg 18deg);
		mask: radial-gradient(circle, #000 18%, transparent 62%);
		animation: rays 2.4s cubic-bezier(0.2, 0.7, 0.2, 1) both;
	}
	@keyframes rays {
		from {
			transform: rotate(-30deg);
			opacity: 0;
		}
		30% {
			opacity: 1;
		}
		to {
			transform: none;
			opacity: 0.8;
		}
	}
	.cert {
		position: relative;
		width: min(92vw, 420px);
		z-index: 1;
		background: var(--paper);
		border: 2px solid var(--brass);
		outline: 1px solid var(--brass);
		outline-offset: -8px;
		padding: 64px 28px 24px;
		margin-top: 52px;
		text-align: center;
		box-shadow: 0 18px 50px rgb(0 0 0 / 0.35);
		animation: land 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.15) both;
	}
	@keyframes land {
		from {
			transform: translateY(40px) rotate(-2deg);
			opacity: 0;
		}
		to {
			transform: none;
			opacity: 1;
		}
	}
	.seal {
		position: absolute;
		left: 50%;
		top: -56px;
		width: 112px;
		height: 112px;
		margin-left: -56px;
		animation: stamp 0.45s 0.3s ease-out both;
	}
	@keyframes stamp {
		from {
			transform: rotate(-28deg);
			opacity: 0;
		}
		60% {
			opacity: 1;
		}
		to {
			transform: rotate(-8deg);
			opacity: 1;
		}
	}
	.rim {
		fill: var(--oxblood);
	}
	.kind-medal .rim,
	.kind-promoted .rim,
	.kind-moved .rim {
		fill: var(--brass);
	}
	.kind-office-opened .rim,
	.kind-objective .rim {
		fill: var(--signal);
	}
	.tick {
		fill: none;
		stroke: var(--paper);
		stroke-width: 1.2;
		stroke-dasharray: 1.5 3;
	}
	.inner {
		fill: none;
		stroke: var(--paper);
		stroke-width: 1.6;
	}
	.ring-text {
		fill: var(--paper);
		font: 600 8.6px var(--body);
		letter-spacing: 0.04em;
	}
	.sym path:not(.stroke) {
		fill: var(--paper);
	}
	.sym circle:not(.stroke) {
		fill: var(--paper);
	}
	.sym .thin {
		stroke: var(--brass) !important;
		stroke-width: 1.6 !important;
	}
	.sym .stroke {
		fill: none;
		stroke: var(--paper);
		stroke-width: 3.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.title {
		margin: 0;
		font-style: italic;
		color: color-mix(in srgb, var(--ink) 75%, transparent);
	}
	h2 {
		margin: 4px 0 10px;
		font: 800 clamp(2.1rem, 9vw, 2.9rem) / 1 var(--display);
		text-wrap: balance;
		animation: rise 0.5s 0.55s ease-out both;
	}
	/* Moved and faded only: anything that changes the letters' width can rewrap them, and the card would resize. */
	@keyframes rise {
		from {
			transform: translateY(8px);
			opacity: 0;
		}
		to {
			transform: none;
			opacity: 1;
		}
	}
	.body {
		margin: 0 auto 20px;
		max-width: 32ch;
		text-wrap: pretty;
	}
	form {
		margin: 0;
	}
	/* No line under the headline: the button keeps the same distance. */
	h2 + form {
		margin-top: 20px;
	}
	.go {
		font: 700 1.1rem var(--display);
		padding: 10px 26px;
		background: var(--ink);
		color: var(--paper);
		border: 0;
		box-shadow: 3px 3px 0 var(--brass);
		cursor: pointer;
	}
	.go:focus-visible {
		outline: 3px solid var(--brass);
		outline-offset: 3px;
	}

	.ribbon {
		position: fixed;
		left: 50%;
		bottom: calc(var(--nav-h) + 14px + env(safe-area-inset-bottom));
		z-index: 40;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 10px;
		width: max-content;
		max-width: min(92vw, 460px);
		padding: 10px 16px 10px 12px;
		background: var(--slate);
		color: var(--lamp);
		border: 0;
		border-left: 4px solid var(--brass);
		font: inherit;
		text-align: left;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.3);
		animation: ribbon 4.2s ease both;
		cursor: pointer;
	}
	.ribbon svg {
		flex: none;
		width: 26px;
		height: 26px;
		animation: stamp 0.45s 0.15s cubic-bezier(0.3, 1.6, 0.5, 1) both;
	}
	.ribbon circle {
		fill: var(--brass);
	}
	.ribbon path {
		fill: none;
		stroke: var(--slate);
		stroke-width: 2.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	@keyframes ribbon {
		from {
			transform: translate(-50%, 24px);
			opacity: 0;
		}
		8%,
		88% {
			transform: translate(-50%, 0);
			opacity: 1;
		}
		to {
			transform: translate(-50%, 12px);
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.burst,
		.cert,
		.seal,
		h2,
		.ribbon,
		.ribbon svg {
			animation-duration: 1ms;
			animation-delay: 0s;
		}
		.seal {
			transform: rotate(-8deg);
		}
	}
</style>
