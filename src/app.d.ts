// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			where?: string;
		}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** The sheet open over the page, for the back button to close (Sheet.svelte). */
			sheet?: string;
		}
		// interface Platform {}
	}
}

export {};
