// Draws the front page's pictures into build/welcome/index.html after each build, from the game's own drawings
// (src/lib/hq/art/), so the page always shows the game as it is. The page (static/welcome/index.html) marks each
// place with a comment: <!-- art:house -->, art:car, art:growth, art:skyline, art:walk:<who>. Their styles go where art:styles is.
import { readFileSync, writeFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer } from 'vite';

const PAGE = 'build/welcome/index.html';
const vite = await createServer({
	configFile: false,
	appType: 'custom',
	logLevel: 'error',
	server: { middlewareMode: true, hmr: false, ws: false, watch: null },
	optimizeDeps: { noDiscovery: true },
	plugins: [svelte({ configFile: false, compilerOptions: { runes: true, css: 'injected' }, emitCss: false })]
});
const styles = new Set();
try {
	const { render } = await vite.ssrLoadModule('svelte/server');
	const draw = async (file, props = {}) => {
		const { default: Part } = await vite.ssrLoadModule(file);
		const { head, body } = render(Part, { props });
		for (const [, css] of head.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) styles.add(css);
		// Svelte's marks for taking the page over in a browser, which nothing does here.
		return body.replace(/<!--[\s\S]*?-->/g, '');
	};
	const { cities } = JSON.parse(readFileSync('static/welcome/cities.json', 'utf8'));
	const parts = {
		house: () => draw('/src/lib/welcome/House.svelte'),
		growth: () => draw('/src/lib/welcome/Growth.svelte', { cities }),
		skyline: () => draw('/src/lib/hq/art/Skyline.svelte'),
		defs: () => draw('/src/lib/hq/art/Defs.svelte'),
		car: () => draw('/src/lib/hq/art/Streetcar.svelte', { car: { id: '', at: 0, route: 'Orange', color: 'currentColor', line: 'OL', sign: 'Oak Grove', dir: -1, load: 2 }, wired: true })
	};
	let html = readFileSync(PAGE, 'utf8');
	for (const [mark, name] of [...html.matchAll(/<!-- art:([\w:]+) -->/g)]) {
		if (name === 'styles') continue;
		const act = /^walk:(\w+)$/.exec(name)?.[1];
		if (!act && !parts[name]) throw new Error(`${PAGE}: no picture called ${name}`);
		const drawn = act ? await draw('/src/lib/hq/art/Passer.svelte', { act }) : await parts[name]();
		html = html.replace(mark, () => drawn);
	}
	const motion = readFileSync('src/lib/hq/art/motion.css', 'utf8');
	html = html.replace('<!-- art:styles -->', () => `<style>${[motion, ...styles].join('\n')}</style>`);
	writeFileSync(PAGE, html);
	console.log(`${PAGE}: ${Math.round(html.length / 1024)} KB with its pictures`);
} finally {
	await vite.close();
}
