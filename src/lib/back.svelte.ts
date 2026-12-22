// The way back from a station, train or line page to the Office screen or room it was opened from (nav.ts,
// backTo), kept as the player goes on from one such page to the next. `via` is the room a link was followed from:
// its sheet closes before the page changes.
import type { Origin } from '#lib/hq/nav.ts';

export const back = $state<{ to: Origin | null; via: string | null }>({ to: null, via: null });
