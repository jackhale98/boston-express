import { defineConfig } from 'vitest/config';
export default defineConfig({
	// The Workers runtime module doesn't exist in Node; tests that build a Dispatcher get a small stand-in.
	resolve: { alias: { 'cloudflare:workers': new URL('./test/support/cloudflare-workers.ts', import.meta.url).pathname } },
	test: { include: ['test/**/*.test.ts'], environment: 'node' }
});
