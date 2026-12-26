// Inks a clean drawing: every outline drawn twice in an unsteady hand, the colour a hair out of register, and
// engraved hatching on the side away from the light. It reads the drawing's own shapes and works out plain paths, so
// a room is drawn once (RoomArt.svelte) and inked wherever it is shown (Inked.svelte). The hand is a fixed
// noise over the room, not a random one: a room inked twice comes out the same.

type Pt = [number, number];
type Mat = [number, number, number, number, number, number];
export interface Trace {
	pts: Pt[];
	closed: boolean;
}

const NS = 'http://www.w3.org/2000/svg';
const INK = '#263238';
/** Wider than any room: a wall, a floor, the light. Left as drawn. */
const WALL = 200;
/** Skin, hair, glass and lit things stay flat: hatching reads as dirt on a face and as frost on a pane. */
const FLAT = new Set(
	`${INK} #3E2A1E #2B2321 #EBC09A #C98F63 #8A5638 #A86F47 #7A4B30 #F0C9A0 #6B4A3B #3A2A22 #2A1E1A #B5652B #C9C4B6 #9FB7BA #E6EEEC #C8503C #D9705A #F2D88E #E8C97A none transparent`.split(' ')
);

// ---- the shapes ----

const NUMS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Reads path data into points: straight lines by their ends, curves in short steps (longer in a small drawing). */
export function flatten(d: string, step = 0.45): Trace[] {
	const out: Trace[] = [];
	let pts: Pt[] = [];
	let [x, y, sx, sy, cx, cy] = [0, 0, 0, 0, 0, 0];
	let last = '';
	const end = (closed: boolean) => {
		if (pts.length > 1) out.push({ pts, closed });
		pts = [];
	};
	const curve = (n: number, at: (t: number) => Pt) => {
		for (let i = 1; i <= n; i++) pts.push(at(i / n));
	};
	const steps = (...p: Pt[]) => {
		let l = 0;
		for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
		return Math.min(24, Math.max(3, Math.ceil(l / step)));
	};
	for (const [, letter, body] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
		const up = letter.toUpperCase();
		const rel = letter !== up;
		const v = numbers(body, up === 'A');
		const n = NUMS[up];
		if (up === 'Z') {
			end(true);
			[x, y] = [sx, sy];
			last = 'Z';
			continue;
		}
		for (let i = 0; i + n <= v.length; i += n) {
			const a = v.slice(i, i + n);
			const X = (k: number) => a[k] + (rel ? x : 0);
			const Y = (k: number) => a[k] + (rel ? y : 0);
			const from: Pt = [x, y];
			const op = up === 'M' && i ? 'L' : up;
			if (op !== 'M' && !pts.length) pts.push(from);
			if (op === 'M') {
				end(false);
				[x, y] = [X(0), Y(1)];
				[sx, sy] = [x, y];
				pts.push([x, y]);
			} else if (op === 'L' || op === 'H' || op === 'V') {
				if (op === 'L') [x, y] = [X(0), Y(1)];
				else if (op === 'H') x = X(0);
				else y = Y(0);
				pts.push([x, y]);
			} else if (op === 'C' || op === 'S') {
				const k = op === 'C' ? 2 : 0;
				const c1: Pt = op === 'C' ? [X(0), Y(1)] : 'CS'.includes(last) ? [2 * x - cx, 2 * y - cy] : from;
				const c2: Pt = [X(k), Y(k + 1)];
				const to: Pt = [X(k + 2), Y(k + 3)];
				curve(steps(from, c1, c2, to), (t) => {
					const u = 1 - t;
					const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
					return [p * from[0] + q * c1[0] + r * c2[0] + s * to[0], p * from[1] + q * c1[1] + r * c2[1] + s * to[1]];
				});
				[cx, cy] = c2;
				[x, y] = to;
			} else if (op === 'Q' || op === 'T') {
				const c: Pt = op === 'Q' ? [X(0), Y(1)] : 'QT'.includes(last) ? [2 * x - cx, 2 * y - cy] : from;
				const to: Pt = op === 'Q' ? [X(2), Y(3)] : [X(0), Y(1)];
				curve(steps(from, c, to), (t) => {
					const u = 1 - t;
					return [u * u * from[0] + 2 * u * t * c[0] + t * t * to[0], u * u * from[1] + 2 * u * t * c[1] + t * t * to[1]];
				});
				[cx, cy] = c;
				[x, y] = to;
			} else {
				const to: Pt = [X(5), Y(6)];
				arc(from, to, a, curve);
				[x, y] = to;
			}
			last = op;
		}
	}
	end(false);
	return out;
}

/** The numbers after a command. An arc's two flags may run into what follows them: "a4 4 0 018 0". */
function numbers(s: string, arcs: boolean): number[] {
	const out: number[] = [];
	const num = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy;
	const flag = /[\s,]*([01])/y;
	for (let at = 0; ; ) {
		const re = arcs && (out.length % 7 === 3 || out.length % 7 === 4) ? flag : num;
		re.lastIndex = at;
		const m = re.exec(s);
		if (!m) return out;
		out.push(+m[1]);
		at = re.lastIndex;
	}
}

function arc(from: Pt, to: Pt, a: number[], curve: (n: number, at: (t: number) => Pt) => void) {
	let [rx, ry] = [Math.abs(a[0]), Math.abs(a[1])];
	const phi = (a[2] * Math.PI) / 180;
	const [c, s] = [Math.cos(phi), Math.sin(phi)];
	const [dx, dy] = [(from[0] - to[0]) / 2, (from[1] - to[1]) / 2];
	const [px, py] = [c * dx + s * dy, -s * dx + c * dy];
	if (!rx || !ry || (!px && !py)) return curve(1, () => to);
	const big = Math.sqrt((px * px) / (rx * rx) + (py * py) / (ry * ry));
	if (big > 1) [rx, ry] = [rx * big, ry * big];
	const den = rx * rx * py * py + ry * ry * px * px;
	const k = (a[3] === a[4] ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
	const [qx, qy] = [(k * rx * py) / ry, (-k * ry * px) / rx];
	const [mx, my] = [c * qx - s * qy + (from[0] + to[0]) / 2, s * qx + c * qy + (from[1] + to[1]) / 2];
	const t0 = Math.atan2((py - qy) / ry, (px - qx) / rx);
	let sweep = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - t0;
	if (a[4] && sweep < 0) sweep += 2 * Math.PI;
	if (!a[4] && sweep > 0) sweep -= 2 * Math.PI;
	curve(Math.min(32, Math.max(4, Math.ceil((Math.abs(sweep) * Math.max(rx, ry)) / 0.4))), (t) => {
		const [ex, ey] = [rx * Math.cos(t0 + sweep * t), ry * Math.sin(t0 + sweep * t)];
		return [c * ex - s * ey + mx, s * ex + c * ey + my];
	});
}

function shape(el: Element, step: number): Trace[] {
	const n = (k: string) => parseFloat(el.getAttribute(k) ?? '0') || 0;
	switch (el.localName) {
		case 'path':
			return flatten(el.getAttribute('d') ?? '', step);
		case 'rect': {
			const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
			if (!w || !h) return [];
			const r = Math.min(n('rx'), w / 2, h / 2);
			if (!r) return [{ closed: true, pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }];
			return flatten(`M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`);
		}
		case 'circle':
		case 'ellipse': {
			const [cx, cy] = [n('cx'), n('cy')];
			const [rx, ry] = el.localName === 'circle' ? [n('r'), n('r')] : [n('rx'), n('ry')];
			const k = Math.min(40, Math.max(8, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / step)));
			return [{ closed: true, pts: Array.from({ length: k }, (_, i): Pt => [cx + rx * Math.cos((i / k) * 2 * Math.PI), cy + ry * Math.sin((i / k) * 2 * Math.PI)]) }];
		}
	}
	return [];
}

const mul = (m: Mat, n: Mat): Mat => [
	m[0] * n[0] + m[2] * n[1],
	m[1] * n[0] + m[3] * n[1],
	m[0] * n[2] + m[2] * n[3],
	m[1] * n[2] + m[3] * n[3],
	m[0] * n[4] + m[2] * n[5] + m[4],
	m[1] * n[4] + m[3] * n[5] + m[5]
];
export function matrix(t: string | null): Mat {
	let m: Mat = [1, 0, 0, 1, 0, 0];
	for (const [, k, body] of (t ?? '').matchAll(/(\w+)\(([^)]*)\)/g)) {
		const [a = 0, b, c, d, e, f] = numbers(body, false);
		if (k === 'translate') m = mul(m, [1, 0, 0, 1, a, b ?? 0]);
		else if (k === 'scale') m = mul(m, [a, 0, 0, b ?? a, 0, 0]);
		else if (k === 'matrix') m = mul(m, [a, b, c, d, e, f]);
		else if (k === 'rotate') {
			const [co, si] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
			m = mul(mul(mul(m, [1, 0, 0, 1, b ?? 0, c ?? 0]), [co, si, -si, co, 0, 0]), [1, 0, 0, 1, -(b ?? 0), -(c ?? 0)]);
		}
	}
	return m;
}

// ---- the hand ----

const rnd = (i: number, j: number, s: number) => {
	let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1274126177);
	h = Math.imul(h ^ (h >>> 13), 1103515245);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise over the room, -.5 to .5. */
function noise(x: number, y: number, s: number): number {
	const [i, j] = [Math.floor(x), Math.floor(y)];
	const [fx, fy] = [x - i, y - j];
	const [u, v] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
	const top = rnd(i, j, s) * (1 - u) + rnd(i + 1, j, s) * u;
	return top * (1 - v) + (rnd(i, j + 1, s) * (1 - u) + rnd(i + 1, j + 1, s) * u) * v - 0.5;
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Where hatching falls on a shape: lines across it on one grid for the whole room, kept where the shape is in shade.
 * The light is from the upper right; a wide piece (a counter, a floor) darkens towards its foot.
 */
export function hatch(polys: Pt[][], slope: number, gap: number, over: number, big: boolean, box = bounds(polys)): [Pt, Pt][] {
	const [x0, y0, x1, y1] = box;
	const lines = new Map<number, number[]>();
	for (const p of polys)
		for (let i = 0; i < p.length; i++) {
			const [a, b] = [p[i], p[(i + 1) % p.length]];
			const [fa, fb] = [(a[0] - slope * a[1]) / gap, (b[0] - slope * b[1]) / gap];
			if (fa === fb) continue;
			for (let k = Math.ceil(Math.min(fa, fb)); k < Math.max(fa, fb); k++) {
				const at = a[1] + ((k - fa) / (fb - fa)) * (b[1] - a[1]);
				const l = lines.get(k);
				if (l) l.push(at);
				else lines.set(k, [at]);
			}
		}
	const shade = (x: number, y: number) => {
		const v = (y - y0) / (y1 - y0);
		return (big ? 1.25 * v - 0.3 : 0.72 * (1 - (x - x0) / (x1 - x0)) + 0.42 * v) + noise(x * 1.7, y * 1.7, 21) * 0.16;
	};
	const out: [Pt, Pt][] = [];
	for (const [k, ys] of lines) {
		ys.sort((a, b) => a - b);
		const at = (y: number): Pt => [k * gap + y * slope + noise(k * 3.1, y * 0.6, 4) * 0.12, y];
		for (let i = 0; i + 1 < ys.length; i += 2) {
			let from: number | null = null;
			let to = 0;
			const stop = () => {
				if (from !== null && to - from > 0.3) out.push([at(from), at(to)]);
				from = null;
			};
			const n = Math.max(1, Math.ceil((ys[i + 1] - ys[i]) / 0.3));
			for (let j = 0; j <= n; j++) {
				const y = ys[i] + ((ys[i + 1] - ys[i]) * j) / n;
				if (shade(k * gap + y * slope, y) > over) {
					from ??= y;
					to = y;
				} else stop();
			}
			stop();
		}
	}
	return out;
}

function bounds(polys: Pt[][]): [number, number, number, number] {
	const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const p of polys)
		for (const [x, y] of p) {
			b[0] = Math.min(b[0], x);
			b[1] = Math.min(b[1], y);
			b[2] = Math.max(b[2], x);
			b[3] = Math.max(b[3], y);
		}
	return b;
}

// ---- the drawing ----

interface Pen {
	fill: string;
	stroke: string;
	width: number;
	cap: string;
}

/** The classes that colour a fill by the hour (Defs.svelte). Any other class is a movement (motion.css). */
const TINT = /^(g|gl|lg|op|opd)$/;

/**
 * How broad a nib a drawing wants, by how many pixels one of its units is shown at. An opened room takes a fine one
 * (1). A room on the building is a quarter the size, where fine hatching would close up into gray: there the
 * strokes are fewer, wider apart and heavier, as an engraver cuts a small block. In steps, so a window dragged
 * wider isn't inked anew at every pixel.
 */
export function nib(px: number): number {
	return px > 0 ? Math.min(3, Math.max(1, Math.round((5 / px) * 4) / 4)) : 1;
}

/** An inked copy of a drawing, in a nib so many times as broad as an opened room's. The drawing itself isn't touched. */
export function inked(svg: SVGSVGElement, broad = 1): SVGSVGElement {
	const copy = svg.cloneNode(true) as SVGSVGElement;
	walk(copy, [1, 0, 0, 1, 0, 0], { fill: '#000000', stroke: 'none', width: 1, cap: 'butt' }, broad);
	return copy;
}

function walk(node: Element, m: Mat, pen: Pen, nib: number) {
	for (const el of [...node.children]) {
		if (el.localName === 'defs' || el.classList.contains('glow') || el.hasAttribute('stroke-dasharray')) continue;
		const at = el.hasAttribute('transform') ? mul(m, matrix(el.getAttribute('transform'))) : m;
		const p: Pen = {
			fill: el.getAttribute('fill') ?? pen.fill,
			stroke: el.getAttribute('stroke') ?? pen.stroke,
			width: parseFloat(el.getAttribute('stroke-width') ?? '') || pen.width,
			cap: el.getAttribute('stroke-linecap') ?? pen.cap
		};
		if (el.localName === 'g' || el.localName === 'svg') walk(el, at, p, nib);
		else if (parseFloat(el.getAttribute('width') ?? '0') < WALL) draw(el, at, p, nib);
	}
}

function draw(el: Element, m: Mat, pen: Pen, nib: number) {
	const det = m[0] * m[3] - m[1] * m[2];
	// A small drawing's hand shakes wider and slower, or it wouldn't show, and needs fewer points to do it.
	const shake = Math.sqrt(nib);
	const traces = shape(el, 0.45 * shake);
	if (!traces.length || !det) return;
	const scale = Math.sqrt(Math.abs(det));
	const room = ([x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
	const tint = [...el.classList].filter((c) => TINT.test(c)).join(' ');
	const moves = [...el.classList].filter((c) => !TINT.test(c)).join(' ');
	const line = pen.stroke !== 'none' && pen.width > 0;
	const filled = tint !== '' || pen.fill !== 'none';
	// An arm, a wheel's felloe: one broad stroke, shaded like a filled shape.
	const broad = line && !filled && pen.width * scale >= 0.8;

	// Each point in the drawing's own units (p), in the room's (g), and how far the shape as a whole is out there (o).
	// Long straight edges take a few points along them, or the hand couldn't shake.
	const point = (p: Pt, g: Pt) => ({ p, g, o: [noise(g[0] * 0.42, g[1] * 0.42, 1) * 0.16, noise(g[0] * 0.42, g[1] * 0.42, 9) * 0.16] as Pt });
	const long = traces.map(({ pts, closed }) => {
		const out: ReturnType<typeof point>[] = [];
		pts.forEach((p, i) => {
			const g = room(p);
			out.push(point(p, g));
			const next = pts[i + 1] ?? (closed ? pts[0] : null);
			if (!next) return;
			const h = room(next);
			const n = Math.floor(Math.hypot(h[0] - g[0], h[1] - g[1]) / (1.1 * shake));
			for (let j = 1; j <= n; j++) {
				const t = j / (n + 1);
				out.push(point([p[0] + (next[0] - p[0]) * t, p[1] + (next[1] - p[1]) * t], [g[0] + (h[0] - g[0]) * t, g[1] + (h[1] - g[1]) * t]));
			}
		});
		return { closed, out };
	});
	const [fine, wide] = [1.1 / shake, shake];
	const by = (amp: number, seed: number) => {
		let d = '';
		for (const { closed, out } of long) {
			let to = 'M';
			for (const { p, g, o } of out) {
				const dx = o[0] + noise(g[0] * fine, g[1] * fine, seed) * amp * wide;
				const dy = o[1] + noise(g[0] * fine, g[1] * fine, seed + 3) * amp * wide;
				d += to + r2(p[0] + (m[3] * dx - m[2] * dy) / det) + ' ' + r2(p[1] + (m[0] * dy - m[1] * dx) / det);
				to = 'L';
			}
			if (closed) d += 'Z';
		}
		return d;
	};

	const g = document.createElementNS(NS, 'g');
	if (moves) g.setAttribute('class', moves);
	for (const k of ['transform', 'opacity']) if (el.hasAttribute(k)) g.setAttribute(k, el.getAttribute(k)!);
	const add = (d: string, attrs: Record<string, string | number>) => {
		const p = document.createElementNS(NS, 'path');
		p.setAttribute('d', d);
		for (const k in attrs) p.setAttribute(k, String(attrs[k]));
		g.append(p);
	};
	const alpha = el.getAttribute('fill-opacity');
	if (filled) add(by(0.07, 5), { ...(tint ? { class: tint } : { fill: pen.fill }), stroke: 'none', ...(alpha ? { 'fill-opacity': alpha } : {}) });
	if (broad) add(by(pen.stroke === INK ? 0.04 : 0.13, 5), { fill: 'none', stroke: pen.stroke, 'stroke-width': pen.width, 'stroke-linecap': pen.cap, 'stroke-linejoin': 'round' });

	const tone = (broad ? pen.stroke : tint ? 'none' : pen.fill).toUpperCase();
	if ((filled || broad) && !alpha && !tone.startsWith('URL') && !FLAT.has(tone) && !FLAT.has(tone.toLowerCase())) {
		const half = (pen.width * scale) / 2;
		const polys = broad ? long.flatMap(({ out }) => ribbon(out.map((o) => o.g), half)) : traces.map((t) => t.pts.map(room));
		const box = bounds(polys);
		const [w, h] = [box[2] - box[0], box[3] - box[1]];
		if (w > 1.1 * shake && (!broad || half > 0.55) && h > 0.9 * shake && h < 27 && w < 90) {
			const big = w > 15;
			const lines = hatch(polys, -0.55, (big ? 0.62 : 0.5) * nib, 0.58, big, box);
			if (!big) lines.push(...hatch(polys, 0.55, 0.6 * nib, 0.86, big, box));
			const back = ([x, y]: Pt) => {
				const [u, v] = [x - m[4], y - m[5]];
				return r2((m[3] * u - m[2] * v) / det) + ' ' + r2((m[0] * v - m[1] * u) / det);
			};
			if (lines.length) add(lines.map(([a, b]) => `M${back(a)}L${back(b)}`).join(''), { fill: 'none', stroke: INK, 'stroke-width': r2((0.13 * nib) / scale), 'stroke-linecap': 'round', opacity: 0.6 });
		}
	}
	// Twice round, in one path.
	if (line && !broad) add(by(0.12, 13) + by(0.12, 17), { fill: 'none', stroke: pen.stroke, 'stroke-width': r2(pen.width * 0.74), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
	el.replaceWith(g);
}

/** The outline of a broad stroke, both sides of it. */
function ribbon(pts: Pt[], half: number): Pt[][] {
	const [left, right]: [Pt[], Pt[]] = [[], []];
	pts.forEach(([x, y], i) => {
		const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]];
		const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
		const [nx, ny] = [(-(b[1] - a[1]) / l) * half, ((b[0] - a[0]) / l) * half];
		left.push([x + nx, y + ny]);
		right.push([x - nx, y - ny]);
	});
	return [[...left, ...right.reverse()]];
}
