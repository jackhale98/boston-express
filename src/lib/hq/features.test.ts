// The feature checklist (audit/09's feature-to-room table): every feature the Office had still lives somewhere
// a player can reach, in the room or screen the table names. Each room's panel must hold the feature's code,
// the room must sit in every city's frame, and its sheet (or screen) must open that panel.
import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FEATURES, ROOM, type RoomId } from '#lib/game/hq/rooms.ts';
import { FRAMES, roomsOf } from '#lib/game/hq/frames.ts';

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
const PANEL: Record<RoomId, string[]> = {
	counter: ['./Jobs.svelte', './desk.svelte.ts'],
	dock: ['./OnTheWay.svelte'],
	counting: ['./rooms/CountingHouse.svelte'],
	porters: ['./rooms/UpgradeRoom.svelte'],
	depot: ['./rooms/UpgradeRoom.svelte'],
	telegraph: ['./rooms/TelegraphRoom.svelte'],
	wagons: ['./rooms/UpgradeRoom.svelte'],
	hoist: ['./rooms/UpgradeRoom.svelte'],
	cold: ['./rooms/UpgradeRoom.svelte'],
	line: ['./rooms/LeasedLine.svelte'],
	maproom: ['./rooms/MapRoom.svelte', './rooms/BranchCard.svelte'],
	trophy: ['./rooms/TrophyCase.svelte'],
	dispatcher: ['./rooms/DispatcherOffice.svelte'],
	mail: ['./rooms/MailRoom.svelte'],
	parlour: ['./rooms/Parlour.svelte']
};
const ROUTES = { network: '../../routes/(network)/+layout.svelte', passport: '../../routes/passport/+page.svelte', settings: '../../routes/settings/+page.svelte' };

describe('the feature checklist', () => {
	for (const f of FEATURES) {
		it(`${f.feature}: ${f.where}`, () => {
			if (f.where === 'network' || f.where === 'passport' || f.where === 'settings') {
				const dir = f.where === 'network' ? `../../routes/(network)/${f.marks[0]}/+page.svelte` : ROUTES[f.where];
				expect(existsSync(new URL(dir, import.meta.url)), dir).toBe(true);
				return;
			}
			const text = PANEL[f.where].map(read).join('\n');
			for (const m of f.marks) expect(text.includes(m), `${f.feature} (${m}) in ${PANEL[f.where].join(', ')}`).toBe(true);
			for (const frames of Object.values(FRAMES)) expect(roomsOf(frames[3])).toContain(f.where);
		});
	}

	it('opens each room: its screen, or its panel in its sheet', () => {
		const sheet = read('./RoomSheet.svelte');
		for (const [id, files] of Object.entries(PANEL) as [RoomId, string[]][]) {
			if (ROOM[id].screen) {
				expect(existsSync(new URL(`../../routes${ROOM[id].screen!.slice(1)}/+page.svelte`, import.meta.url)), id).toBe(true);
				continue;
			}
			const name = files[0].replace(/^.*\/(\w+)\.svelte$/, '$1');
			expect(sheet.includes(`<${name}`), id).toBe(true);
		}
		expect(read('../../routes/jobs/+page.svelte')).toContain('<Jobs');
		expect(read('../../routes/on-the-way/+page.svelte')).toContain('<OnTheWay');
	});
});
