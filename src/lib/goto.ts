// Moving the whole app to another city: its network, its trains, its jobs.
import { city } from './city.svelte';
import { game } from './game/store.svelte';
import { live } from './live.svelte';
import { network } from './network.svelte';
import { CITIES, DEFAULT_CITY } from './game/meta';

export async function goToCity(id: string): Promise<void> {
	if (id === city.id) return;
	city.set(id);
	// Nothing of the last city stays on screen while the next one loads.
	live.reset();
	game.cityChanged();
	await network.load();
	if (city.id !== id || !network.net) return;
	live.reset();
	game.cityChanged();
}

/** The city a line or station id belongs to: New York's carry a `nyc:` prefix, Boston's MBTA ids none. */
export function cityOfId(id: string): string {
	const m = /^([a-z]+):/.exec(id);
	return m && Object.hasOwn(CITIES, m[1]) ? m[1] : DEFAULT_CITY;
}

/** A link to a line or station in another city (a shared link, the other city's passport) moves the app there. */
export function followId(id: string, known: boolean) {
	if (!known && network.net && !network.loading && cityOfId(id) !== city.id) void goToCity(cityOfId(id));
}
