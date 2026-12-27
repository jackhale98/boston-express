/**
 * The line's colour, darkened only as far as its white lettering needs to stay readable (4.5 to 1). A light
 * colour that would have to darken a long way (orange turns brown, and reads as red beside the Red Line)
 * keeps its own colour and takes dark lettering instead.
 */
export function readable(color: string, ink: string): { bg: string; ink: string } {
	const hex = (c: string) => (/^#?[0-9a-f]{6}$/i.test(c) ? c.replace('#', '') : null);
	const bgHex = hex(color);
	if (!bgHex || hex(ink)?.toLowerCase() !== 'ffffff') return { bg: color, ink };
	const start = [0, 2, 4].map((i) => parseInt(bgHex.slice(i, i + 2), 16));
	let rgb = start;
	const lum = (c: number[]) => {
		const [a, b, d] = c.map((v) => {
			const x = v / 255;
			return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * a + 0.7152 * b + 0.0722 * d;
	};
	let steps = 0;
	for (; steps < 20 && 1.05 / (lum(rgb) + 0.05) < 4.5; steps++) rgb = rgb.map((v) => Math.round(v * 0.94));
	if (steps > 2 && (lum(start) + 0.05) / 0.05 >= 4.5) return { bg: color, ink: '#000' };
	return { bg: `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`, ink };
}
