<script lang="ts" module>
	// Each picture's own extent (in its 64-unit grid), measured once in the page and reused.
	type Extent = { r: number; x0: number; y0: number; x1: number; y1: number };
	const extents = new Map<string, Extent>();

	function measure(g: SVGGElement): Extent | null {
		const base = g.getCTM();
		if (!base) return null;
		const inv = base.inverse();
		const svg = g.ownerSVGElement!;
		let r = 0,
			x0 = Infinity,
			y0 = Infinity,
			x1 = -Infinity,
			y1 = -Infinity;
		for (const el of g.querySelectorAll<SVGGeometryElement>('path,line,polyline,polygon,circle,ellipse,rect')) {
			const ctm = el.getCTM();
			if (!ctm) return null;
			const m = inv.multiply(ctm);
			const cs = getComputedStyle(el);
			const pad = cs.stroke && cs.stroke !== 'none' ? ((parseFloat(cs.strokeWidth) || 0) * Math.hypot(m.a, m.b)) / 2 : 0;
			const len = el.getTotalLength();
			const n = Math.max(8, Math.ceil(len / 1.5));
			for (let i = 0; i <= n; i++) {
				const q = el.getPointAtLength((len * i) / n);
				const pt = svg.createSVGPoint();
				pt.x = q.x;
				pt.y = q.y;
				const p = pt.matrixTransform(m);
				r = Math.max(r, Math.hypot(p.x - 32, p.y - 32) + pad);
				x0 = Math.min(x0, p.x - pad);
				y0 = Math.min(y0, p.y - pad);
				x1 = Math.max(x1, p.x + pad);
				y1 = Math.max(y1, p.y + pad);
			}
		}
		return Number.isFinite(x0) ? { r, x0, y0, x1, y1 } : null;
	}

	/**
	 * Shrink a line of text until it fits `max` units; very long names are condensed instead of
	 * going below `min`. Re-runs once the display font has loaded.
	 */
	export function fit(node: SVGTextElement, opts: { max: number; size: number; min?: number; text: string }) {
		function run(o: typeof opts) {
			node.removeAttribute('textLength');
			node.removeAttribute('lengthAdjust');
			node.setAttribute('font-size', String(o.size));
			const len = node.getComputedTextLength();
			if (!len || len <= o.max) return;
			const f = (o.size * o.max) / len;
			const min = o.min ?? o.size * 0.6;
			if (f >= min) node.setAttribute('font-size', f.toFixed(2));
			else {
				node.setAttribute('font-size', String(min));
				const target = node.querySelector('textPath') ?? node;
				target.setAttribute('textLength', String(o.max));
				target.setAttribute('lengthAdjust', 'spacingAndGlyphs');
			}
		}
		let cur = opts;
		run(cur);
		document.fonts?.ready.then(() => run(cur));
		return {
			update(o: typeof opts) {
				cur = o;
				run(o);
			}
		};
	}
</script>

<script lang="ts">
	// A rubber stamp for one station: its picture comes from the name, its ink from the line.
	import { ICONS, stampFor } from '../stamps';
	import { loadNycArt, nycArtLoaded } from '../stationArt';

	let {
		id,
		name,
		color = '#7d2121',
		date = null,
		line = '',
		area = '',
		ghost = false,
		size = 140
	}: { id: string; name: string; color?: string; date?: number | null; line?: string; area?: string; ghost?: boolean; size?: number } = $props();
	// Where a name repeats across a city (New York's 86 Sts), the neighbourhood tells the stamps apart.
	const areaText = $derived(area.toUpperCase());

	// New York's pictures arrive in their own chunk; until then the name rules stand in.
	let artReady = $state(nycArtLoaded());
	$effect(() => {
		if (!artReady && id.startsWith('nyc:')) loadNycArt().then(() => (artReady = true));
	});
	const d = $derived((void artReady, stampFor(id, name)));
	const uid = $derived('st' + id.replace(/[^a-z0-9]/gi, ''));
	const upper = $derived(name.toUpperCase());
	const fs = $derived(Math.min(21, 230 / Math.max(6, upper.length * 0.56)));
	const lineText = $derived(area ? area.toUpperCase() : line ? line.toUpperCase() : 'ADMIT ONE');
	// Long names on the octagon go on two lines, split at the space nearest the middle.
	const octLines = $derived.by(() => {
		if (upper.length <= 12 || !upper.includes(' ')) return null;
		let best = -1;
		for (let i = 0; i < upper.length; i++) if (upper[i] === ' ' && (best < 0 || Math.abs(i - upper.length / 2) < Math.abs(best - upper.length / 2))) best = i;
		return [upper.slice(0, best), upper.slice(best + 1)];
	});

	// Fit the picture inside its frame: the inner ring, the octagon's band, or the ticket's stub.
	let iconG = $state<SVGGElement>();
	let ext = $state<Extent | null>(null);
	$effect(() => {
		const icon = d.icon;
		if (!iconG || ghost) return;
		const known = extents.get(icon);
		if (known) {
			ext = known;
			return;
		}
		// Safari refuses to measure a picture that isn't on screen yet (a stamp in a card that is still
		// opening throws "invalid state"), so a failed measure waits a frame and tries again, a few times,
		// keeping the standard placement meanwhile. It never takes the page down.
		const g = iconG;
		let tries = 0;
		let frame = 0;
		const attempt = () => {
			let m: Extent | null = null;
			try {
				m = measure(g);
			} catch {
				m = null;
			}
			if (m) {
				extents.set(icon, m);
				ext = m;
			} else if (++tries < 6) frame = requestAnimationFrame(attempt);
		};
		attempt();
		return () => cancelAnimationFrame(frame);
	});
	function place(shape: string, e: Extent | null): string {
		if (shape === 'circle') {
			const sc = e ? Math.min(1.19, 43.5 / e.r) : 1.0;
			return `translate(${100 - 32 * sc} ${100 - 32 * sc}) scale(${sc.toFixed(3)})`;
		}
		const [cx, cy, w, h, max] = shape === 'octagon' ? [100, 102, 132, 72, 1.15] : [45, 100, 50, 80, 0.9];
		if (!e) {
			const sc = Math.min(max, w / 64, h / 64);
			return `translate(${cx - 32 * sc} ${cy - 32 * sc}) scale(${sc.toFixed(3)})`;
		}
		const sc = Math.min(max, w / (e.x1 - e.x0), h / (e.y1 - e.y0));
		return `translate(${(cx - ((e.x0 + e.x1) / 2) * sc).toFixed(2)} ${(cy - ((e.y0 + e.y1) / 2) * sc).toFixed(2)}) scale(${sc.toFixed(3)})`;
	}
	const when = $derived(
		date ? new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }).toUpperCase() : ''
	);
</script>

<svg
	viewBox="0 0 200 200"
	width={size}
	height={size}
	class:ghost
	style:color
	style:transform="rotate({ghost ? 0 : d.tilt}deg)"
	role="img"
	aria-label={ghost ? `${name}, not stamped yet` : `${name} stamp${when ? `, ${when}` : ''}`}
>
	{#if !ghost && d.note}<title>{d.note}</title>{/if}
	<defs>
		<!-- Uneven ink: a little displacement and speckle, like a hand-pressed rubber stamp. -->
		<filter id="{uid}-ink" x="-5%" y="-5%" width="110%" height="110%">
			<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={d.serial.charCodeAt(0)} result="n" />
			<feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" result="d" />
			<feTurbulence type="fractalNoise" baseFrequency="0.35" numOctaves="1" seed={d.serial.charCodeAt(2)} result="m" />
			<feColorMatrix in="m" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.75" result="mask" />
			<feComposite in="d" in2="mask" operator="in" />
		</filter>
		<path id="{uid}-top" d="M 34 100 A 66 66 0 0 1 166 100" />
		<path id="{uid}-bot" d="M 40 104 A 60 60 0 0 0 160 104" />
	</defs>

	<g filter={ghost ? undefined : `url(#${uid}-ink)`}>
		{#if ghost}
			<!-- Not collected: an empty blank so the art stays a surprise. -->
			<circle cx="100" cy="100" r="88" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="6 8" />
			<text x="100" y="112" text-anchor="middle" class="name" font-size="34">?</text>
		{:else if d.shape === 'circle'}
			<circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" stroke-width="5" />
			<circle cx="100" cy="100" r="84" fill="none" stroke="currentColor" stroke-width="1.6" />
			<circle cx="100" cy="100" r="46" fill="none" stroke="currentColor" stroke-width="1.6" />
			<text class="name" font-size={fs} use:fit={{ max: 184, size: fs, text: upper }}><textPath href="#{uid}-top" startOffset="50%" text-anchor="middle">{upper}</textPath></text>
			<text class="small" use:fit={{ max: 150, size: 12, text: areaText || when }}><textPath href="#{uid}-bot" startOffset="50%" text-anchor="middle">{areaText || when || 'STAND CLEAR'}</textPath></text>
			<g bind:this={iconG} transform={place('circle', ext)}>{@html ICONS[d.icon]}</g>
		{:else if d.shape === 'octagon'}
			<path d="M62 8 H138 L192 62 V138 L138 192 H62 L8 138 V62 Z" fill="none" stroke="currentColor" stroke-width="5" />
			<path d="M66 18 H134 L182 66 V134 L134 182 H66 L18 134 V66 Z" fill="none" stroke="currentColor" stroke-width="1.6" />
			{#if octLines}
				<text x="100" y="40" text-anchor="middle" class="name" font-size="15" use:fit={{ max: 80, size: 15, min: 11, text: octLines[0] }}>{octLines[0]}</text>
				<text x="100" y="57" text-anchor="middle" class="name" font-size="15" use:fit={{ max: 104, size: 15, min: 11, text: octLines[1] }}>{octLines[1]}</text>
			{:else}
				<text x="100" y="56" text-anchor="middle" class="name" font-size={Math.min(20, fs)} use:fit={{ max: 96, size: Math.min(20, fs), min: 12, text: upper }}>{upper}</text>
			{/if}
			<line x1="34" x2="166" y1="62" y2="62" stroke="currentColor" stroke-width="1.6" />
			<line x1="34" x2="166" y1="142" y2="142" stroke="currentColor" stroke-width="1.6" />
			<g bind:this={iconG} transform={place('octagon', ext)}>{@html ICONS[d.icon]}</g>
			<text x="100" y="160" text-anchor="middle" class="small" use:fit={{ max: 100, size: 12, text: areaText || when }}>{areaText || when || `NO. ${d.serial}`}</text>
		{:else}
			<!-- A railway ticket: the stub tears off along the perforation, with a bite at each end. -->
			<path d="M14 40 H66 A12 12 0 0 0 90 40 H186 V160 H90 A12 12 0 0 0 66 160 H14 Z" fill="none" stroke="currentColor" stroke-width="5" />
			<line x1="78" x2="78" y1="58" y2="142" stroke="currentColor" stroke-width="1.6" stroke-dasharray="4 4" />
			<g bind:this={iconG} transform={place('ticket', ext)}>{@html ICONS[d.icon]}</g>
			<text x="135" y="76" text-anchor="middle" class="small" use:fit={{ max: 90, size: 12, min: 8, text: lineText }}>{lineText}</text>
			<text x="135" y="108" text-anchor="middle" class="name" font-size={Math.min(19, 640 / Math.max(6, upper.length * 6.2))} use:fit={{ max: 92, size: 19, min: 11, text: upper }}>{upper}</text>
			<text x="135" y="140" text-anchor="middle" class="small" use:fit={{ max: 90, size: 12, text: when }}>{when || `NO. ${d.serial}`}</text>
		{/if}
	</g>
</svg>

<style>
	svg {
		display: block;
		overflow: visible;
	}
	svg.ghost {
		opacity: 0.35;
		color: var(--ink-2) !important;
	}
	text {
		fill: currentColor;
		font-family: var(--display);
	}
	.name {
		font-weight: 800;
		letter-spacing: 0.06em;
	}
	.small {
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.12em;
	}
</style>
