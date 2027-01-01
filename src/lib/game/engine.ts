// Stand Clear's game engine. Pure and deterministic: settle(state, event, ctx) -> state.
// The browser runs it now; the Cloudflare Dispatcher and the balance simulator run the same code.
// The code lives in ./engine/, one file per concern; this file is the public face, so imports stay put.

export type { Contract, LiveEventType, LiveEvent, Lot, Shipment, LogEntry, LedgerEntry, Upgrades, Rules, MailRoute, BookingOffer, Booking, GameState, VehicleView, AlertView, Ctx, GameEvent, Standing, Tally } from './engine/types.ts';
export { CARGO, UPGRADES, capacity, handlingMinutes, slots, onTimeBonus, payFloor, refundShare, walkRadius, hoistMinutes, crackShare, upgradeCost, mailSlots, mailTerms, MAIL_SIGNING_FEE, RUSH, CLOCK, RUSH_GRACE_MS, etaSpread, WINDOW, PORTER_SHARE, EARLY, LATE, BASE_HANDLING, ECONOMY_WAIT, BALANCE, classRates, CLASS_RATE, UPGRADE_PRICES, ECONOMY_CROWD, ECONOMY_CUTOFF, COMPANY_WIDE, OFFICE_PRICE, NO_UPGRADES } from './engine/tuning.ts';
export { ENGINE_VERSION, newGame, migrate } from './engine/save.ts';
export { atCity, companyWide, CITY_UPGRADES, isHome, levelsAllowed, levelsIn, lineIn, shopFor, withLevel } from './engine/levels.ts';
export { timeFactor, basePay, jobValue, priorityBack, repBonus, payAt, payMulFor, quotedPay, medalBonus, hasBranch, branchesIn, branchCity, branchRents, totalRent, depotUsed } from './engine/pay.ts';
export { routeName, byClock, trainOn, cap, LOG_CODES, NOTIFY_CODES, notifies, logSince, logHead } from './engine/text.ts';
export type { LogCode } from './engine/text.ts';
export { NIGHT_START, NIGHT_END, LAST_TRAINS, endOfServiceMinute, serviceOver, isNight, serviceEnd, afterNight, nightMinutes, activeMinutes, lastCall, endOfServiceWords, dayOf } from './engine/clock.ts';
export { changeMinutes, graphFor, modeAllowed, weatherOf, routeFamily, legAccepts, nextMail, vehicleServes, carries, crowdPct, trainSpace, porterShare, windowFor, forCompany, postedWindow, passesUp, alertsOnWay } from './engine/movement.ts';
export { progressOf, foldLedger, totalsOf, LEDGER_KEEP_DAYS, linesFor, milestoneStats, objectivesFor, objectiveMet, weekProfit } from './engine/progress.ts';
export { GameError, settle } from './engine/reducer.ts';
export { optionKey, cleanRules, checkUpload, wasTaken } from './engine/verify.ts';
export type { Authority } from './engine/verify.ts';
export { routeOptionsFor, optionsForContract, gaugedOptions, missChanceOf, gaugeOptions, tripsOf, disruptionAllowance, allowanceWhy, isTrial, type Allowance, quickTrip, noRoute, whyNoRoute, type NoRoute, etaMinutes, kmBetween } from './engine/planning.ts';
export { projection, trackWords, recordMargin, whereIs } from './engine/track.ts';
export { storyLines, storyLegs, beatClock, STORY_CAP, type Beat, type StoryCode, type StoryLine, type StoryTone } from './engine/story.ts';
export type { Track, Projection, LotWhere } from './engine/track.ts';
export type { CargoKind, UpgradeKey } from './meta.ts';
export type { RouteOption, Leg, Service } from './routing.ts';
export { SERVICE, tariffFor } from './routing.ts';
export { CAREER, careerProfit, careerRank, perks, type CareerRank } from './engine/career.ts';
export { PLAYER_EVENTS } from './engine/verify.ts';
export { charterReached, goodDays, logbookFor, probationOf, probationWords, entryWords, dayNumber, type LogbookLine } from './engine/standing.ts';
export { LOGBOOK, PROBATION_DAYS, type LogbookEntry } from './engine/tuning.ts';
export { HQ, HQ_PRICE, buildingIn, stageIn, stageFor, stageHeld, moveTier, moveCost, moveOpen, nearness, busiestStation, fittings, isHeadquarters, type Building, type Stage } from './engine/building.ts';
