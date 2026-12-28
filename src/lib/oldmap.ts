// The old survey's sheets, toned to the ledger paper once and then only copied to the screen. Left to the browser as
// CSS filters and a blend over the photographs, the toning is done again for every frame of a zoom, on the processor
// in Safari, and the map crawls.

/** What `grayscale(1) sepia(0.45) contrast(0.85) brightness(1.04)`, multiplied onto a paper, makes of each grey. */
export function toneTable(paper: [number, number, number]): Uint8ClampedArray[] {
	const S = 0.45;
	// Sepia's rows summed: the picture is grey by then, so each channel is the grey times one number.
	const sepia = [0.393 + 0.607 * (1 - S) + (0.769 + 0.189) * S, 0.686 + 0.314 * (1 - S) + (0.349 + 0.168) * S, 0.131 + 0.869 * (1 - S) + (0.272 + 0.534) * S];
	return sepia.map((k, c) => {
		const out = new Uint8ClampedArray(256);
		for (let g = 0; g < 256; g++) {
			const tinted = Math.min(1, (g / 255) * k);
			const flat = Math.min(1, (tinted * 0.85 + 0.075) * 1.04);
			out[g] = flat * paper[c];
		}
		return out;
	});
}

/** Tone pixels in place. */
export function tone(px: Uint8ClampedArray, [r, g, b]: Uint8ClampedArray[]): void {
	for (let i = 0; i < px.length; i += 4) {
		const grey = (px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722 + 0.5) | 0;
		px[i] = r[grey];
		px[i + 1] = g[grey];
		px[i + 2] = b[grey];
	}
}

/** `rgb(…)` as getComputedStyle gives it, or a `#rrggbb`. */
export function rgbOf(css: string): [number, number, number] {
	const hex = /^#([0-9a-f]{6})$/i.exec(css.trim());
	if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as [number, number, number];
	const n = css.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
	return n.length === 3 ? (n as [number, number, number]) : [255, 255, 255];
}

/** Sheets kept toned, besides the overviews: a screenful at the sharpest level and what was last beside it (4 MB each). */
const KEEP = 20;
const sheets = new Map<string, HTMLCanvasElement>();
let paperNow = '';
let queue: { href: string; ready: () => void }[] = [];
/** The sheet being fetched and toned. */
let doing = '';
/** Where pixels are read back and toned, apart from the sheet itself: a canvas that is read from stays off the graphics card. */
let desk: CanvasRenderingContext2D | null = null;

/** The toned sheet, if it's ready. */
export function sheet(href: string, paper: string): HTMLCanvasElement | null {
	if (paper !== paperNow) {
		// Day to night: toned again on the new paper.
		sheets.clear();
		paperNow = paper;
	}
	const had = sheets.get(href);
	if (!had) return null;
	// Last used, last to go.
	sheets.delete(href);
	sheets.set(href, had);
	return had;
}
/** Fetch and tone these, in this order, calling `ready` as each comes; any still waiting that aren't among them are let go. */
export function wantSheets(hrefs: string[], ready: () => void): void {
	queue = hrefs.filter((href) => href !== doing && !sheets.has(href)).map((href) => ({ href, ready }));
	void work();
}

/** One sheet at a time, each in a moment of its own, so none holds up the finger on the map. */
async function work() {
	if (doing) return;
	for (let next = queue.shift(); next; next = queue.shift()) {
		const { href, ready } = next;
		doing = href;
		const paper = paperNow;
		let made: HTMLCanvasElement | null = null;
		try {
			const img = new Image();
			img.src = href;
			await img.decode();
			const [w, h] = [img.naturalWidth, img.naturalHeight];
			desk ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
			desk.canvas.width = w;
			desk.canvas.height = h;
			desk.drawImage(img, 0, 0);
			const data = desk.getImageData(0, 0, w, h);
			tone(data.data, toneTable(rgbOf(paper)));
			made = document.createElement('canvas');
			made.width = w;
			made.height = h;
			made.getContext('2d')!.putImageData(data, 0, 0);
		} catch {
			made = null; // offline, say
		}
		if (paper === paperNow && made) {
			sheets.set(href, made);
			const spare = [...sheets].filter(([h]) => !/z0\.\w+$/.test(h));
			for (const [h, old] of spare.slice(0, Math.max(0, spare.length - KEEP))) {
				sheets.delete(h);
				// Safari holds a canvas's memory until it is collected, unless it is emptied.
				old.width = old.height = 0;
			}
		}
		doing = ' ';
		if (made) ready();
		await new Promise((r) => requestAnimationFrame(r));
	}
	if (desk) desk.canvas.width = desk.canvas.height = 0;
	doing = '';
}
