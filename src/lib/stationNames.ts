// Finding a station by the name a rider knows it by. The network files some places under another name: the
// Long Wharf ferry piers are folded into Aquarium, Lovejoy Wharf into North Station. The names below are the
// MBTA's own names for the stops folded in (checked against its stops list), plus the airport, which riders
// call Logan. Stations keep their names; these only help search find them.

/** Other names, by station id. */
export const ALIASES: Record<string, string[]> = {
	'place-aqucl': ['Long Wharf', 'Central Wharf'],
	'place-north': ['Lovejoy Wharf'],
	'place-aport': ['Logan Airport'],
	'17091': ['Logan Airport Terminal A']
};

/** Lower case, accents and punctuation gone: "Hingham (Hewitts Cove)" reads as "hingham hewitts cove". */
export function fold(s: string): string {
	return s
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

/** Whether a name has a word from which the search reads on: "wharf" and "long wh" both find "Long Wharf". */
function startsAWord(name: string, q: string): boolean {
	const words = fold(name).split(' ');
	return words.some((_, i) => words.slice(i).join(' ').startsWith(q));
}

/**
 * Does a station answer a search? '' when it doesn't; its own name when that matches; otherwise the other
 * name that did, for the list to show beside the station's ("Aquarium, for Long Wharf").
 */
export function stationMatch(id: string, name: string, query: string): string {
	const q = fold(query);
	if (!q || startsAWord(name, q)) return name;
	return ALIASES[id]?.find((a) => startsAWord(a, q)) ?? '';
}
