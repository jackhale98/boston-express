// The city on screen. Every tab shows one city at a time: its network, its trains, its board.
// Remembered on the device; a company that has no say yet shows its home city.
import { CITIES, DEFAULT_CITY, cityPack } from './game/meta.ts';
import type { CityPack } from './game/city/pack.ts';

const KEY = 'bx.city';

function stored(): string {
	try {
		const id = localStorage.getItem(KEY);
		return id && Object.hasOwn(CITIES, id) ? id : DEFAULT_CITY;
	} catch {
		return DEFAULT_CITY;
	}
}

class CityView {
	id = $state(typeof localStorage === 'undefined' ? DEFAULT_CITY : stored());
	get pack(): CityPack {
		return cityPack(this.id);
	}
	/** Whether this city's network and trains can be read from the MBTA directly. */
	get mbta(): boolean {
		return this.pack.feeds.kind === 'mbta';
	}
	/** Remember the choice; the caller reloads the network and trains (see goToCity). */
	set(id: string) {
		if (!Object.hasOwn(CITIES, id)) return;
		this.id = id;
		try {
			localStorage.setItem(KEY, id);
		} catch {
			/* storage blocked */
		}
	}
}

export const city = new CityView();
