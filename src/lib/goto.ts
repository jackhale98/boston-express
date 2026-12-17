// Moving the whole app to another city: its network, its trains, its jobs.
import { city } from './city.svelte';
import { game } from './game/store.svelte';
import { live } from './live.svelte';
import { network } from './network.svelte';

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
