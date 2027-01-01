// settle(): every player action and tick goes through here.
import { AGENCY, BRANCH_ROOMS, branchCost, isBranchRoom, officeCost } from '../company.ts';
import { CITIES, type CityPack, type Feature, type PackMode, bostonClock, conditions, featureTier, homeOf, homeTier, kindTier, levelTier, modeTier, tierIn, unlocked, upgradeTier } from '../meta.ts';
import { dayOf } from './clock.ts';
import { catchUp, modeAllowed, reroute, startShipment, tick, troubleOn } from './movement.ts';
import { probationOf, probationWords } from './standing.ts';
import { allowanceWhy, disruptionAllowance } from './planning.ts';
import { branchCity, branchesIn, depotUsed, hasBranch, totalRent } from './pay.ts';
import { afterChange } from './progress.ts';
import { ENGINE_VERSION, migrate } from './save.ts';
import { log, name, routeName } from './text.ts';
import { perks } from './career.ts';
import { bookingSlots, loadTaken, signBooking } from './bookings.ts';
import { fitOut } from '../hq/showpieces.ts';
import { fittings, isHeadquarters, moveDowntown, moveOpen, moveTier, stageIn } from './building.ts';
import { CARGO, MAIL_SIGNING_FEE, RUSH_GRACE_MS, UPGRADES, mailSlots, mailTerms, slots } from './tuning.ts';
import { companyWide, isHome, levelsIn, setLevel, setLine, shopFor } from './levels.ts';
import type { Ctx, GameEvent, GameState } from './types.ts';
import { GameError } from './errors.ts';
import { authorizeAccept, authorizeBooking, authorizeMail, cleanRules, isUpgrade, wasTaken } from './verify.ts';
import { newGame } from './save.ts';
import { START_WITHIN_MIN, boardTrain, carrying, checkIn, dropStaleCarries, giveUp } from './messenger.ts';

export { GameError };

// ---------- the reducer ----------

export function settle(prev: GameState, ev: GameEvent, ctx: Ctx): GameState {
	const s: GameState = prev.v === ENGINE_VERSION ? structuredClone(prev) : migrate(structuredClone(prev), ctx.now);
	const before = `${s.ledger.length}|${s.served.length}|${s.branches.length}|${s.medals.length}`;
	// The company's day (rent, its week) goes by its home city's clock; a city's own work by that city's.
	if (ev.type !== 'tick' && ev.type !== 'catchup') s.businessDay = dayOf(ctx.now, homeOf(s).timezone);
	switch (ev.type) {
		case 'accept': {
			const { contract: c, option, alerts } = authorizeAccept(s, ctx, ev);
			const city = ctx.city;
			const tier = tierIn(s, city);
			if (tier < 0) throw new GameError(`Open an office in ${city.name} to take work there.`);
			// The player's own messenger job doesn't take a place in the depot: they carry it. Each city's depot holds its own work.
			const here = levelsIn(s, city);
			const away = !isHome(s, city);
			if (c.carry) {
				if (carrying(s)) throw new GameError('You’re already carrying something. Deliver it first.');
				if (c.day !== dayOf(ctx.now, ctx.city.timezone)) throw new GameError('That job was for another day.');
				startShipment(s, ctx, c, option, 0, conditions(ctx.now, alerts, ctx.city.timezone), alerts);
				const sh = s.shipments[0];
				sh.carry = { stage: 'pickup', deadline: ctx.now + START_WITHIN_MIN * 60_000 };
				if (option.legs.some((l) => troubleOn(l, alerts))) sh.trouble = true;
				for (const lot of sh.lots) lot.state = 'waiting';
				s.taken.push(c.id);
				log(s, ctx, 'took', `Took ${c.goods} to carry yourself: ${name(ctx, c.from)} to ${name(ctx, c.to)}. Check in at ${name(ctx, c.from)} to pick it up.`, sh.id);
				break;
			}
			const needs = kindTier(city, c.kind);
			if (needs < 0) throw new GameError(`No one ships ${CARGO[c.kind].label.toLowerCase()} in ${city.name}.`);
			if (needs > tier) throw new GameError(`${CARGO[c.kind].label} needs the ${city.ladder[needs].name} charter.`);
			// A kind on probation: one job of it at a time, in this city.
			const prob = probationOf(s, city.id, c.kind);
			if (prob && s.shipments.some((x) => x.status === 'active' && !x.carry && x.contract.kind === c.kind && (x.city ?? s.city) === city.id))
				throw new GameError(`${probationWords(c.kind, prob)} Deliver the one on its way first.`);
			if (c.clock && !unlocked(city, tier, 'clock')) throw new GameError(needsFeature(city, 'clock', 'Jobs against the clock'));
			const locked = option.legs.find((l) => !modeAllowed(s, ctx, l.mode));
			if (locked) {
				const at = modeTier(city, locked.mode as PackMode);
				const what = locked.mode === 'bus' ? 'Buses' : locked.mode === 'ferry' ? 'Boats' : 'Those trains';
				throw new GameError(at > 0 ? `${what} come with the ${city.ladder[at].name} charter.` : `${what} don’t run for companies here.`);
			}
			if (depotUsed(s, city.id, c) > slots(here.depot) + perks(s).depot) throw new GameError(`Your depot${away ? ` in ${city.name}` : ''} is full. Deliver something or expand the depot.`);
			if (wasTaken(s, c.id, city.id)) throw new GameError('That contract is already taken.');
			if (c.hours) {
				const { hour } = bostonClock(ctx.now, ctx.city.timezone);
				if (hour < c.hours[0] || hour >= c.hours[1]) throw new GameError(`This job can only start between ${fmtHour(c.hours[0])} and ${fmtHour(c.hours[1])}.`);
			}
			// A rush job closes on the minute; a few minutes' grace covers a tap that reaches the server late.
			if (c.open && (ctx.now < c.open[0] || ctx.now > c.open[1] + RUSH_GRACE_MS)) throw new GameError('That rush job has closed.');
			if (c.needs && here[c.needs.upgrade] < c.needs.level)
				throw new GameError(`This job needs ${UPGRADES[c.needs.upgrade].name.toLowerCase()} at level ${c.needs.level}.`);
			if (c.branch && !hasBranch(s, c.branch)) throw new GameError('That job belongs to a branch you no longer run.');
			const tariff = option.tariff;
			if (s.cash < tariff) throw new GameError(`You need $${tariff} for the freight tariff.`);
			s.cash -= tariff;
			s.taken.push(c.id);
			if (c.booking) loadTaken(s, c);
			if (s.taken.length > 200) s.taken = s.taken.slice(-200);
			startShipment(s, ctx, c, option, tariff, conditions(ctx.now, alerts, ctx.city.timezone), alerts);
			const extra = disruptionAllowance(s, ctx, c, alerts);
			if (extra) {
				s.shipments[0].window += extra.minutes;
				s.shipments[0].allowance = extra.minutes;
			}
			// Through trouble from the start: a rescue (a line is down), a way made longer by trouble in force, or a
			// line on the way under an alert now.
			if (c.rescue || extra?.trouble || option.legs.some((l) => troubleOn(l, alerts))) s.shipments[0].trouble = true;
			log(
				s,
				ctx,
				'took',
				`Took ${c.crates} ${c.goods}: ${name(ctx, c.from)} to ${name(ctx, c.to)}. Tariff $${tariff}.${extra ? ` ${extra.minutes} extra minutes allowed for ${allowanceWhy(ctx, extra, ctx.now)}.` : ''}`,
				`S${s.seq}`
			);
			break;
		}
		case 'reroute': {
			const sh = s.shipments.find((x) => x.id === ev.shipmentId);
			if (!sh || sh.status !== 'active') break;
			// Held up: any way that gets it moving. Only running late: a quicker way, or none.
			if (!reroute(s, ctx, sh, new Set(ev.avoidRoutes), new Set(), false, !sh.stranded))
				throw new GameError(sh.stranded ? 'No other way round right now. Wait it out.' : 'No quicker way from here: it’s best left on the way it’s going.');
			break;
		}
		case 'buy': {
			const k = ev.upgrade;
			if (!isUpgrade(k)) throw new GameError('No such improvement.');
			// The Telegraph office and Insurance belong to the whole company and come with charters in its home city.
			// The rest are each city's own, bought in the city being played and opened by the charters held there; away
			// from home they cost more (OFFICE_PRICE).
			const { city, tier, lvl, away, cost } = shopFor(s, ctx.city, k);
			const there = away ? ` in ${city.name}` : '';
			if (tier < 0) throw new GameError(`Open an office in ${city.name} first.`);
			const own = upgradeTier(city, k);
			if (own < 0) throw new GameError(`${UPGRADES[k].name} aren’t sold in ${city.name}.`);
			if (own > tier) throw new GameError(`${UPGRADES[k].name} come with the ${city.ladder[own].name} charter${there}.`);
			if (lvl >= UPGRADES[k].max) throw new GameError('Already at the top level.');
			const next = levelTier(city, k, lvl);
			if (next > tier) throw new GameError(`Level ${lvl + 1} of ${UPGRADES[k].name} comes with the ${city.ladder[next].name} charter${there}.`);
			if (s.cash < cost) throw new GameError(`You need $${cost}.`);
			s.cash -= cost;
			setLevel(s, city, k, lvl + 1);
			// Where the company works in more than one city, say which city's.
			const where = !companyWide(k) && Object.keys(s.offices).length ? ` in ${city.name}` : '';
			log(s, ctx, 'upgraded', `${UPGRADES[k].name} upgraded to level ${lvl + 1}${where}.`);
			break;
		}
		case 'charter':
			if (!levelsIn(s, ctx.city).charters) throw new GameError(isHome(s, ctx.city) ? 'Buy a charter first.' : `Buy a charter in ${ctx.city.name} first.`);
			if (!ctx.net.routes.some((r) => r.id === ev.routeId)) throw new GameError('No such line.');
			setLine(s, ctx.city, ev.routeId);
			log(s, ctx, 'chartered-line', `Leased space on the ${routeName(ctx.net, ev.routeId)}.`);
			break;
		case 'rules':
			if (!unlocked(homeOf(s), homeTier(s), 'rules')) throw new GameError(needsFeature(homeOf(s), 'rules', 'Dispatcher rules'));
			s.rules = cleanRules(ev.rules);
			log(s, ctx, 'rules', 'Dispatcher rules updated.');
			break;
		case 'sign-mail': {
			const offer = mailTerms(s, authorizeMail(ctx, ev.offer));
			if (s.mail.length >= mailSlots(s))
				throw new GameError(!unlocked(homeOf(s), homeTier(s), 'mail') ? needsFeature(homeOf(s), 'mail', 'Mail routes') : needsMore(s));
			if (s.mail.some((m) => m.id === offer.id)) throw new GameError('You already run that route.');
			if (s.cash < MAIL_SIGNING_FEE) throw new GameError(`Signing costs $${MAIL_SIGNING_FEE}.`);
			s.cash -= MAIL_SIGNING_FEE;
			s.mail.push({ ...offer, nextAt: ctx.now, runs: 0 });
			log(s, ctx, 'mail-signed', `Signed the mail route ${name(ctx, offer.from)} to ${name(ctx, offer.to)}, every ${Math.round(offer.everyMin / 60)} hours.`);
			break;
		}
		case 'sign-booking': {
			const offer = authorizeBooking(ctx, ev.offer);
			const city = ctx.city;
			const tier = tierIn(s, city);
			if (tier < 0) throw new GameError(`Open an office in ${city.name} to take work there.`);
			const needs = kindTier(city, offer.kind);
			if (needs < 0 || needs > tier) throw new GameError(`${CARGO[offer.kind].label} needs the ${city.ladder[Math.max(0, needs)].name} charter.`);
			signBooking(s, ctx, offer, bookingSlots(unlocked(homeOf(s), homeTier(s), 'rules')));
			break;
		}
		case 'drop-mail':
			s.mail = s.mail.filter((m) => m.id !== ev.id);
			break;
		case 'check-in':
			checkIn(s, ctx, ev.shipmentId, ev.station);
			break;
		case 'give-up':
			giveUp(s, ctx, ev.shipmentId);
			break;
		case 'board':
			boardTrain(s, ctx, ev.shipmentId, ev.vehicleId, ev.label, ev.routeId, ev.at);
			break;
		case 'open-branch': {
			const st = ctx.net.stations[ev.station];
			if (!st) throw new GameError('No such station.');
			if (!unlocked(ctx.city, tierIn(s, ctx.city), 'branches')) throw new GameError(needsFeature(ctx.city, 'branches', 'Branch offices'));
			if (hasBranch(s, ev.station)) throw new GameError(`You already have a branch at ${st.name}.`);
			// Priced by the branches in this city: a new city's first branch costs a first branch's price.
			const cost = branchCost(branchesIn(s, ctx.city.id).length);
			if (s.cash < cost) throw new GameError(`A branch costs $${cost}.`);
			s.cash -= cost;
			if (!s.branches.length) s.upkeepDay = dayOf(ctx.now, homeOf(s).timezone);
			s.branches.push({ station: ev.station, openedAt: ctx.now, day: dayOf(ctx.now, ctx.city.timezone), ...(ctx.city.id !== s.city ? { city: ctx.city.id } : {}) });
			log(s, ctx, 'branch-opened', `Opened a branch office at ${st.name} for $${cost}. Upkeep is now $${totalRent(s)} a day.`);
			break;
		}
		case 'open-office': {
			const there = CITIES[ev.at];
			if (!there || !Object.hasOwn(CITIES, ev.at)) throw new GameError('No such city.');
			if (ev.at === s.city || s.offices[ev.at]) throw new GameError(`The company already has an office in ${there.name}.`);
			const home = homeOf(s);
			if (!unlocked(home, homeTier(s), 'offices')) throw new GameError(needsFeature(home, 'offices', 'Offices in other cities'));
			const cost = officeCost(Object.keys(s.offices).length);
			if (s.cash < cost) throw new GameError(`An office in ${there.name} costs $${cost.toLocaleString('en-US')}.`);
			s.cash -= cost;
			s.offices[ev.at] = { charters: [there.ladder[0].id], openedAt: ctx.now };
			log(s, ctx, 'office-opened', `Opened an office in ${there.name} for $${cost.toLocaleString('en-US')}. Work there starts on the ${there.ladder[0].name} charter and climbs ${there.name}'s own ladder.`);
			break;
		}
		case 'move': {
			// The move downtown, bought in the city being played (building.ts).
			const city = ctx.city;
			if (tierIn(s, city) < 0) throw new GameError(`Open an office in ${city.name} first.`);
			if (stageIn(s, city.id) >= 3) throw new GameError('Headquarters is already downtown.');
			if (!moveOpen(s, city)) {
				const at = moveTier(city);
				throw new GameError(at < 0 ? `The move downtown isn’t offered in ${city.name} yet.` : `The move downtown comes with the ${city.ladder[at].name} charter.`);
			}
			const refused = moveDowntown(s, ctx, typeof ev.station === 'string' ? ev.station : undefined);
			if (refused) throw new GameError(refused);
			break;
		}
		case 'fit-out': {
			const refused = fitOut(s, ctx, ev.room);
			if (refused) throw new GameError(refused);
			break;
		}
		case 'close-branch': {
			const i = s.branches.findIndex((b) => b.station === ev.station);
			if (i < 0) break;
			if (isHeadquarters(s, s.branches[i])) throw new GameError('Headquarters stands at this branch.');
			const [b] = s.branches.splice(i, 1);
			const back = fittings(s, b, branchCity(s, b));
			s.cash += back;
			log(s, ctx, 'branch-closed', `Closed the branch office at ${name(ctx, ev.station)}.${back ? ` Its fittings sold for $${back.toLocaleString('en-US')}.` : ''}`);
			break;
		}
		case 'branch-room': {
			const b = s.branches.find((x) => x.station === ev.station);
			if (!b) throw new GameError('You have no branch there.');
			if (branchCity(s, b) !== ctx.city.id) throw new GameError('That branch is in another city.');
			if (!isBranchRoom(ev.room)) throw new GameError('No such room.');
			if (b.room === ev.room) break;
			if (!b.room && isHeadquarters(s, b)) throw new GameError('Headquarters has its own rooms.');
			const cost = b.room ? AGENCY.change : AGENCY.price;
			const room = BRANCH_ROOMS[ev.room].name.toLowerCase();
			if (s.cash < cost) throw new GameError(`${b.room ? `A ${room}` : 'An agency'} costs $${cost.toLocaleString('en-US')}.`);
			s.cash -= cost;
			const at = name(ctx, b.station);
			if (b.room) log(s, ctx, 'branch-room', `The ${at} agency has a ${room} now, for $${cost.toLocaleString('en-US')}.`);
			else log(s, ctx, 'branch-raised', `The ${at} branch is an agency now, with a ${room}, for $${cost.toLocaleString('en-US')}. It posts a third job a day.`);
			b.room = ev.room;
			break;
		}
		case 'catchup':
			catchUp(s, ctx, ev.vehicles ? { vehicles: ev.vehicles, alerts: ev.alerts ?? [], silent: ev.silent } : undefined);
			break;
		case 'reset': {
			// Start over: a new company from this moment. The log keeps counting so no entry id is reused.
			// It may start over somewhere else: a New York company, say.
			const fresh = newGame(ctx.now, ev.home && Object.hasOwn(CITIES, ev.home) ? ev.home : s.city);
			fresh.log[0].id = fresh.logSeq = s.logSeq + 1;
			return fresh;
		}
		case 'tick':
			tick(s, ev.vehicles, ev.alerts, ctx, ev.silent);
			dropStaleCarries(s, ctx);
			break;
	}
	// Medals, milestones and the best week only move when the ledger or the company does.
	const changed = ev.type !== 'tick' || before !== `${s.ledger.length}|${s.served.length}|${s.branches.length}|${s.medals.length}`;
	afterChange(s, ctx, changed);
	return s;
}

/** Why a company with a mail route can't sign another: its charter, or its depot. */
const needsMore = (s: GameState) =>
	unlocked(homeOf(s), homeTier(s), 'mailroutes') ? 'Expand the depot to run more mail routes.' : needsFeature(homeOf(s), 'mailroutes', 'More mail routes');

/** "Mail routes come with the Street routes charter", or that the city never offers them. */
function needsFeature(city: CityPack, f: Feature, what: string): string {
	const at = featureTier(city, f);
	return at < 0 ? `${what} aren’t offered in ${city.name}.` : `${what} come with the ${city.ladder[at].name} charter.`;
}

export function fmtHour(h: number) {
	return h === 0 ? 'midnight' : h < 12 ? `${h} am` : h === 12 ? 'noon' : `${h - 12} pm`;
}

