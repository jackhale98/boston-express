// Passport stamp art: every station gets a rubber stamp whose picture comes from its name
// ("Aquarium" gets a fish, "Wonderland" a Ferris wheel, "Forest Hills" pines on hills).
// Icons are drawn on a 64 x 64 grid as strokes, like a carved rubber stamp.

const S = 'fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"';
const F = 'fill="currentColor"';

export const ICONS: Record<string, string> = {
	plane: `<path ${S} d="M8 36 L56 22 M30 30 L20 14 L26 13 L40 26 M34 33 L40 50 L34 51 L28 35 M12 35 L8 28 L12 27 L18 33"/>`,
	fish: `<path ${S} d="M10 32 C20 18 38 18 48 32 C38 46 20 46 10 32 Z M48 32 L58 22 L58 42 Z"/><circle cx="20" cy="29" r="2.4" ${F}/><path ${S} d="M30 24 C33 30 33 34 30 40"/>`,
	atom: `<ellipse cx="32" cy="32" rx="24" ry="9" ${S}/><ellipse cx="32" cy="32" rx="24" ry="9" transform="rotate(60 32 32)" ${S}/><ellipse cx="32" cy="32" rx="24" ry="9" transform="rotate(-60 32 32)" ${S}/><circle cx="32" cy="32" r="3.6" ${F}/>`,
	mortarboard: `<path ${S} d="M6 26 L32 16 L58 26 L32 36 Z M16 30 V42 C24 48 40 48 48 42 V30 M58 26 V40"/><circle cx="58" cy="43" r="2.6" ${F}/>`,
	medical: `<circle cx="32" cy="32" r="24" ${S}/><path ${S} d="M27 18 H37 V27 H46 V37 H37 V46 H27 V37 H18 V27 H27 Z"/>`,
	tree: `<path ${S} d="M32 54 V38 M32 38 C16 40 12 28 20 22 C18 12 30 8 34 14 C42 8 52 16 48 24 C56 30 48 42 32 38 M26 54 H38"/>`,
	pines: `<path ${S} d="M20 54 V46 M20 46 L8 46 L20 14 L32 46 Z M44 54 V48 M44 48 L34 48 L44 22 L54 48 Z M6 54 H58"/>`,
	hills: `<path ${S} d="M4 50 L22 26 L34 40 L44 30 L60 50 Z M22 26 L26 32 M44 30 L47 34"/><circle cx="48" cy="14" r="5" ${S}/>`,
	waves: `<path ${S} d="M6 30 C12 24 18 24 24 30 C30 36 36 36 42 30 C48 24 54 24 58 28 M6 42 C12 36 18 36 24 42 C30 48 36 48 42 42 C48 36 54 36 58 40 M24 20 L32 8 L40 20 Z M32 8 V20"/>`,
	lighthouse: `<path ${S} d="M26 54 L28 24 H36 L38 54 Z M24 24 H40 M28 24 V16 H36 V24 M32 16 V10 M22 54 H42 M10 14 L22 18 M54 14 L42 18 M27 36 H37 M26.5 46 H37.5"/>`,
	stream: `<path ${S} d="M22 6 C14 18 30 22 22 34 C14 46 30 50 24 58 M42 6 C34 18 50 22 42 34 C34 46 50 50 44 58"/>`,
	clocktower: `<path ${S} d="M22 58 V24 L32 10 L42 24 V58 Z M18 58 H46"/><circle cx="32" cy="32" r="7" ${S}/><path ${S} d="M32 28 V32 L35 34 M28 46 H36 V58 H28 Z"/>`,
	lamp: `<path ${S} d="M32 58 V24 M24 58 H40 M26 24 H38 L40 14 H24 Z M28 14 L32 8 L36 14 M28 40 H36"/>`,
	signpost: `<path ${S} d="M32 58 V10 M32 16 H52 L58 21 L52 26 H32 M32 32 H14 L8 37 L14 42 H32 M24 58 H40"/>`,
	baseball: `<circle cx="32" cy="32" r="22" ${S}/><path ${S} d="M18 15 C26 24 26 40 18 49 M46 15 C38 24 38 40 46 49 M22 22 L26 20 M22 30 L27 29 M22 38 L27 39 M42 22 L38 20 M42 30 L37 29 M42 38 L37 39"/>`,
	paperlantern: `<path ${S} d="M32 6 V12 M24 12 H40 M24 52 H40 M32 52 V58 M22 14 C14 22 14 42 22 50 H42 C50 42 50 22 42 14 Z M32 14 V50 M24 16 C20 26 20 38 24 48 M40 16 C44 26 44 38 40 48"/>`,
	cart: `<path ${S} d="M8 22 H16 L22 44 H50 L56 26 H18 M26 52 A3 3 0 1 0 26.1 52 M46 52 A3 3 0 1 0 46.1 52"/><circle cx="30" cy="20" r="4" ${S}/><circle cx="40" cy="18" r="4" ${S}/><circle cx="48" cy="21" r="3.5" ${S}/>`,
	dome: `<path ${S} d="M10 56 H54 M14 56 V36 H50 V56 M22 56 V42 M32 56 V42 M42 56 V42 M18 36 C18 22 46 22 46 36 M32 24 V12 M28 12 H36"/>`,
	columns: `<path ${S} d="M8 56 H56 M12 50 H52 M10 24 L32 10 L54 24 Z M10 24 H54 M18 28 V48 M28 28 V48 M36 28 V48 M46 28 V48"/>`,
	locomotive: `<path ${S} d="M8 44 V30 H30 V20 H44 V44 Z M44 30 H54 L58 44 H44 M14 30 V22 H20 V30 M6 44 H58"/><circle cx="18" cy="50" r="5" ${S}/><circle cx="34" cy="50" r="5" ${S}/><circle cx="50" cy="50" r="4" ${S}/>`,
	ferriswheel: `<circle cx="32" cy="28" r="20" ${S}/><path ${S} d="M32 8 V48 M12 28 H52 M18 14 L46 42 M46 14 L18 42 M24 58 L32 30 L40 58 M18 58 H46"/><circle cx="32" cy="28" r="3" ${F}/>`,
	note: `<path ${S} d="M24 46 V14 L50 8 V40"/><ellipse cx="19" cy="46" rx="6" ry="5" ${S}/><ellipse cx="45" cy="40" rx="6" ry="5" ${S}/><path ${S} d="M24 22 L50 16"/>`,
	gear: `<circle cx="32" cy="32" r="13" ${S}/><circle cx="32" cy="32" r="5" ${S}/><path ${S} d="M32 8 V16 M32 48 V56 M8 32 H16 M48 32 H56 M15 15 L21 21 M43 43 L49 49 M49 15 L43 21 M21 43 L15 49"/>`,
	bridge: `<path ${S} d="M4 30 H60 M4 30 C16 30 20 48 32 48 C44 48 48 30 60 30 M14 30 V44 M50 30 V44 M24 30 V40 M40 30 V40 M4 54 C12 50 20 58 28 54 C36 50 44 58 52 54"/>`,
	steeple: `<path ${S} d="M32 6 V12 M29 9 H35 M24 30 L32 12 L40 30 Z M22 58 V30 H42 V58 Z M16 58 H48 M29 58 V48 C29 44 35 44 35 48 V58"/>`,
	flower: `<circle cx="32" cy="24" r="5" ${S}/><path ${S} d="M32 19 C28 8 36 8 32 19 M37 24 C48 20 48 28 37 24 M32 29 C36 40 28 40 32 29 M27 24 C16 28 16 20 27 24 M32 30 V56 M32 46 C24 40 18 44 18 44 M32 42 C40 36 46 40 46 40"/>`,
	switch: `<path ${S} d="M14 58 L14 6 M28 58 L28 6 M28 40 C34 28 44 18 54 8 M14 46 C24 32 36 20 46 8"/><path ${S} d="M10 14 H32 M10 26 H32 M10 50 H32"/>`,
	semaphore: `<path ${S} d="M28 58 V8 M20 58 H36 M28 14 L54 6 V14 L28 20 Z"/><circle cx="28" cy="34" r="5" ${S}/>`,
	crossing: `<path ${S} d="M10 14 L54 38 M54 14 L10 38 M32 26 V58 M24 58 H40"/><circle cx="24" cy="46" r="3.5" ${S}/><circle cx="40" cy="46" r="3.5" ${S}/>`,
	lantern: `<path ${S} d="M24 14 H40 M26 14 C22 4 42 4 38 14 M22 18 H42 L40 48 H24 Z M20 52 H44 M32 26 C28 32 28 38 32 40 C36 38 36 32 32 26 Z"/>`,
	trunk: `<path ${S} d="M10 24 H54 V52 H10 Z M10 34 H54 M24 24 V18 H40 V24 M20 24 V52 M44 24 V52"/><rect x="29" y="31" width="6" height="7" ${S}/>`,
	horseshoe: `<path ${S} d="M18 10 V30 C18 46 24 54 32 54 C40 54 46 46 46 30 V10 M12 10 H24 M40 10 H52"/><circle cx="18" cy="20" r="1.6" ${F}/><circle cx="18" cy="32" r="1.6" ${F}/><circle cx="46" cy="20" r="1.6" ${F}/><circle cx="46" cy="32" r="1.6" ${F}/>`,
	palette: `<path ${S} d="M32 8 C14 8 6 22 8 34 C10 46 22 50 26 44 C30 38 22 34 30 32 C40 30 56 36 56 24 C56 14 46 8 32 8 Z"/><circle cx="20" cy="22" r="3" ${S}/><circle cx="32" cy="17" r="3" ${S}/><circle cx="44" cy="21" r="3" ${S}/><path ${S} d="M40 58 L52 40"/>`,
	book: `<path ${S} d="M32 16 C24 10 14 10 8 12 V50 C14 48 24 48 32 54 C40 48 50 48 56 50 V12 C50 10 40 10 32 16 Z M32 16 V54 M14 22 C18 21 22 21 26 22 M14 30 C18 29 22 29 26 30 M38 22 C42 21 46 21 50 22 M38 30 C42 29 46 29 50 30"/>`,
	skyscraper: `<path ${S} d="M22 58 V20 H42 V58 M28 20 V10 H36 V20 M32 10 V4 M16 58 H48 M27 28 H37 M27 36 H37 M27 44 H37"/>`,
	masks: `<path ${S} d="M8 14 C16 10 26 10 32 14 V30 C32 42 24 48 20 48 C16 48 8 42 8 30 Z M14 24 H18 M22 24 H26 M14 36 C18 32 22 32 26 36 M36 24 C42 20 52 20 58 24 V38 C58 50 50 56 46 56 C42 56 36 50 36 40 M42 32 H46 M50 32 H54 M42 46 C46 42 50 42 54 46"/>`,
	ticket: `<path ${S} d="M8 18 H56 V28 A4 4 0 0 0 56 36 V46 H8 V36 A4 4 0 0 0 8 28 Z M20 18 V46"/><circle cx="38" cy="32" r="5" ${S}/>`
};

const RULES: [RegExp, string][] = [
	[/airport/i, 'plane'],
	[/alewife/i, 'fish'],
	[/porter/i, 'trunk'],
	[/braintree/i, 'tree'],
	[/downs/i, 'horseshoe'],
	[/museum|fine arts/i, 'palette'],
	[/copley|library/i, 'book'],
	[/prudential|tower/i, 'skyscraper'],
	[/broadway|theat/i, 'masks'],
	[/shawmut|ashmont|mont$/i, 'hills'],
	[/aquarium/i, 'fish'],
	[/science/i, 'atom'],
	[/college|university|harvard|mit\b|tufts|northeastern|campus|school/i, 'mortarboard'],
	[/medical|hospital|longwood/i, 'medical'],
	[/fenway|kenmore/i, 'baseball'],
	[/chinatown/i, 'paperlantern'],
	[/haymarket|market/i, 'cart'],
	[/^state$|state house/i, 'dome'],
	[/government|court|city hall/i, 'columns'],
	[/wonderland/i, 'ferriswheel'],
	[/symphony|music|orchestra/i, 'note'],
	[/kendall|assembly|mill|works|foundry/i, 'gear'],
	[/bridge/i, 'bridge'],
	[/church|chapel|abbey/i, 'steeple'],
	[/garden|flower|rose/i, 'flower'],
	[/beach|harbor|harbour|wharf|shore|point|cove|landing|ferry|rockport|gloucester|beverly|salem|plymouth|hull|greenbush|manchester/i, 'lighthouse'],
	[/bay|sea|ocean|revere|beachmont|maverick|suffolk/i, 'waves'],
	[/river|brook|pond|lake|spring|falls|water|riverside/i, 'stream'],
	[/forest|wood|pine|cedar/i, 'pines'],
	[/hill|heights|highland|mount|mt\.?\s|ridge|summit/i, 'hills'],
	[/park|common|grove|oak|elm|maple|orchard|arboretum|meadow|field|farm|green\b/i, 'tree'],
	[/junction|union|transfer/i, 'switch'],
	[/station/i, 'locomotive'],
	[/square|center|centre|downtown|crossing|village/i, 'clocktower'],
	[/corner|four|five|six/i, 'signpost'],
	[/street|avenue|road|way|place|st\.?$|ave\.?$/i, 'lamp']
];
const FALLBACK = ['locomotive', 'lantern', 'ticket', 'semaphore', 'crossing', 'switch'];

export function hashOf(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
}

export interface StampDesign {
	icon: string;
	shape: 'circle' | 'octagon' | 'ticket';
	tilt: number;
	serial: string;
}

export function stampFor(id: string, name: string): StampDesign {
	const h = hashOf(id);
	const icon = RULES.find(([re]) => re.test(name))?.[1] ?? FALLBACK[h % FALLBACK.length];
	const shape = (['circle', 'circle', 'octagon', 'ticket'] as const)[(h >>> 3) % 4];
	const tilt = ((h >>> 7) % 13) - 6;
	const serial = String(h % 10000).padStart(4, '0');
	return { icon, shape, tilt, serial };
}
