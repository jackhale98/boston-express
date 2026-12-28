import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

// The site is served from the root of standclear.org. BASE_PATH is for serving it from a folder.
const base = (process.env.BASE_PATH ?? '') as '' | `/${string}`;

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ pages: 'build', assets: 'build' }),
			paths: { base, relative: true },
			// Hash routing: every route lives under #/..., so GitHub Pages never sees a deep link
			// and the installed PWA works offline from a single index.html.
			router: { type: 'hash' },
			// The open app checks every few minutes for a newer release and swaps to it on the next page change.
			version: { name: process.env.GITHUB_SHA?.slice(0, 7) ?? 'dev', pollInterval: 5 * 60_000 }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'unit',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
