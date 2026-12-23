import type { HandleClientError } from '@sveltejs/kit/hooks';

// An error inside a page reaches the error page (routes/+error.svelte) with what actually went wrong,
// so a player can screenshot it, and the last one is kept on the device for the same reason.
export const handleError: HandleClientError = (input) => {
	if (input.kind !== 'unknown') return;
	const raw = input.error;
	const e = raw instanceof Error ? raw : new Error(String(raw));
	const where = (e.stack ?? '')
		.split('\n')
		.slice(0, 4)
		.map((l) => l.trim())
		.join(' / ');
	const detail = `${e.name}: ${e.message}`;
	// While the app is still starting, a file that can't be fetched means starting over (app.html).
	(window as { startOver?: (message: string) => void }).startOver?.(e.message);
	try {
		localStorage.setItem('bx.lastError', JSON.stringify({ at: new Date().toISOString(), route: input.event.url.hash || input.event.url.pathname, detail, where }));
	} catch {
		/* ignore */
	}
	console.error(raw);
	return { message: detail, where };
};
