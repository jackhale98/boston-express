# The game: Stand Clear

A slow freight game played against the live MBTA. You run an express company in the 1890s style; your crates ride the real trains that are running now, so a broken elevator, a shuttle-bus diversion or a packed rush-hour train is your problem too. It is played in real time, a few minutes at a time, and it keeps running while you're away when the company is synced to the Dispatcher.

The engine is one pure function, `settle(state, event, ctx)`, exported from `src/lib/game/engine.ts`. The phone, the Cloudflare Dispatcher and the balance simulator all run the same code. Events: `tick` (live vehicles and alerts), `accept`, `buy`, `reroute`, `charter`, `rules`, `sign-mail`, `drop-mail`, branch actions, `move` (headquarters downtown), `reset` (start over) and `catchup` after time away (with the trains and alerts the app has, when it has them).

### How the engine is laid out

`engine.ts` is the public face; the code lives in `src/lib/game/engine/`, one file per concern:

| File | What it holds |
| --- | --- |
| `types.ts` | State, shipments, contracts, events, the context |
| `tuning.ts` | The numbers: cargo kinds, upgrades and their effects, the Commission's logbook (`LOGBOOK`) and probation. Balance changes go here |
| `reducer.ts` | `settle()`: every action and tick |
| `levels.ts` | Improvement levels city by city: a city's own and the company-wide ones, and where each is bought |
| `movement.ts` | Boarding, changing trains, delivering, rerouting, mail runs, catching up |
| `track.ts` | On track or not, and where cargo is |
| `planning.ts` | Route options for the screens |
| `pay.ts`, `progress.ts`, `clock.ts` | What a job pays; rent, medals, history, objectives; Boston service time |
| `standing.ts` | Good days, the logbook and probation: the charter ladder's slow gates |
| `text.ts` | The company log |
| `story.ts` | The trip's story: what happened to each shipment on its way |
| `save.ts` | New companies and save migration |
| `shape.ts` | How big and what shape an uploaded company may be |
| `verify.ts` | The server's check on what the app sends |

**City packs.** Everything city-specific that isn't live data lives in a pack under `src/lib/game/city/` (`boston.ts` is the first): the city's time zone, the services a new company may book and see, the charter ladder (each charter's needs, cargo kinds, upgrades, the services it adds and the features it opens: branches, mail, rules, rescue), clients and objectives. Rules ask the ladder by name (`reached(tier, 'harbor')`, `unlocked(tier, 'mail')`, `modesFor(tier)`), never by position, so a city without ferries simply has no Harbor charter. `checkPack()` checks a pack hangs together (every charter reachable, each kind, upgrade, feature and service on exactly one charter, every client's cargo carried) and runs in the tests. Packs are registered in `CITIES` (`meta.ts`). Every clock reading goes by a city's time zone: the service day (turning at 4 am local), the hour's timetable band, the rush and night, the last trains and when rush jobs post. A city's timetable is read in its own zone (`zoneOf(route)` in `schedule.ts`, from the schedule's city); the company's own days (rent, its week, the ledger) go by its home city's clock. Boston's zone is the default where nothing names a city.

**The ledger and lifetime totals.** The ledger keeps the last 60 service days of jobs line by line (`LEDGER_KEEP_DAYS`). On every settle, `foldLedger` moves older lines into `totals`, which hold lifetime counts city by city: deliveries, on-time jobs, mail runs, rescues, events, crates, commuter runs, the lines ridden and the stations delivered to. Anything lifelong, such as charter progress, milestones and "a station you've never delivered to", reads `totalsOf(s, city)` as well as the kept lines, so trimming never costs a player progress. Anything per day or per week reads only the kept lines. This keeps a save small however long it is played: D1 caps a row at about 2 MB, and the whole save is sent on each sync.

**Cities in a save.** A company has a home city (`city`, Boston for every save before engine 7) where its own charters apply, and may hold offices elsewhere (`offices`), each with its own charters on that city's ladder. Charters are stored by id, not position (`charters`, and `offices[city].charters`: every charter held, as `['cartage', 'heavy', 'street']`; engine 12, before which a position, `tier`, was stored), so a city pack can insert, reorder or take off charters without a save migration. `tierIn(s, city)` works out the charter in any city as a position on that city's ladder now (-1 where there's no office): the highest held id still on the ladder. An id no longer on the ladder is passed over, so the company keeps the highest remaining charter it held, at or below that one's old place, and never drops below a charter it still holds; a charter inserted below one a company holds counts as held. Upgrade levels ("each pair two charters on", `levelTier`) are worked out by position at runtime, never stored. The engine plays one city at a time, named by `ctx.city` (its network is `ctx.net`): jobs, services, branches and charters follow that city's ladder, and a city's charters rise on the work done there (ledger lines and shipments outside the home city carry their `city`). Dispatcher rules, mail routes, the Telegraph office and Insurance belong to the whole company and follow the home city's ladder; every other improvement is each city's own (below). Networks name their city (`net.city`), which job generation uses for clients. A company opens an office in another city from its home city's Dispatcher rules charter, for $50,000 (the next for $80,000; provisional, to be tuned in the simulator); the server runs every city, and the masthead switches between them.

**Improvements city by city** (engine 14, `engine/levels.ts`). Porters, the depot, wagons, the freight hoist, cold storage, charters and the chartered line are held in each city the company works in; the Telegraph office and Insurance (`COMPANY_WIDE` in `tuning.ts`) belong to the whole company. It is home against away, never one city against another, so a company founded in New York climbs again in Boston, and a third city needs only its pack.
- Where they are kept: the home city's levels in `upgrades` and `charterLine`, as before (the company-wide two live there too); an office's own in `offices[city].upgrades` (levels at 0 left out) and `offices[city].charterLine`.
- Reading them: `levelsIn(s, city)` gives the levels in a city (its own, with the company-wide two; none of its own where there is no office), `lineIn` the chartered line, `atCity` both, for `trainSpace` and the job card's gauge. Every engine read of a city's own level asks for the city in play: `ctx.city`, or a shipment's `city` where there is no context (`changeMinutes`, `payAt`). The tick runs per city, so an office's cargo boards by that office's porters and charter.
- Buying: a city's own level is bought in the city being played (`buy` with the event's `city`), opened by the charters held there (`upgradeTier`, `levelTier` on that city's ladder), at `OFFICE_PRICE` (2.5; 1.5 until 21 Dec) times the home price anywhere but the home city, under either balance. The Telegraph office and Insurance are bought from any city on the home city's ladder at the home price. Cash is one purse, so the first city's profits pay for the next; the premium keeps a company far along at home from buying a new city to the top in its first days there. Sized in the player simulation with the second city's own income counted (owner, 21 Dec): with $25k in hand a heavy player's shop there finishes a few days after its ladder; more savings bring it level with the ladder.
- Each city's depot holds its own work: the depot in use counts the shipments under way in that city.
- Each improvement has its own room in the Office's building (the porters' room, the depot, the wagon yard and so on; Insurance in the counting house): its sheet shows the level and price in the city on screen, marks the company-wide two "all cities", and says what the rest cost away from home.
- Saves from engine 13: the home city keeps every level it had. Each office keeps the company's levels as far as the charters it holds there allow (`levelsAllowed`: what that city's ladder would have let it buy); a level above that stays with the home city alone, and the office buys it again when its charters there open it. A line chartered in an office's city (its route id carries the city's prefix) moves to that office. Nothing is charged.

**The log.** Each entry has an `id` (counting up per company) and a `code` such as `delivered`, `held` or `running-late`; its colour and whether it is worth a notification follow from the code (`LOG_CODES`, `NOTIFY_CODES`). Code reads codes, never the wording. To add an event, add a code there and log it. A notification opens the shipment it is about (`#/on-the-way?job=…`: its waybill, or the trip's story once it is in), or the telegraph room.

**The trip's story.** Each shipment keeps what happened to it on its way (`Shipment.story`, engine 15), recorded by the engine as cargo moves, so the phone, the Dispatcher and the simulator write the same story from the same feed. A beat is `[minute, code, station, ...details]`, minutes counted from when the job was taken: boarded (`b`: line, train, crates, how full in percent where the cars say), by road (`c`: cart, replacement buses or wagon), off to change (`x`), split (`s`, once a station), left behind by a train that came (`l`: no room, economy passing up a packed train, or the crowd rule; counted per train), a missed connection (`m`: a train of its next line that pulled out after the cargo got there and before the porters were done, where the feed says when it left), held by an alert (`h`), by trains running past (`p`) or by a broken elevator (`e`), rerouted (`r`: by the player or the dispatcher's rule, and the extra tariff), put off short (`o`: turned back, ran through, left service), stopped for the night (`n`), a cracked crate (`f`), the first drop (`v`), part of a split load arriving (`a`), and delivered early, on time or late (`d`), or a hand delivery given back (`u`). What catch-up estimated carries a trailing 1. Changes and missed trains are told for a load's first part only, holds once a hold, and a shipment keeps 20 beats at most, always with room for the delivery. Nothing city-specific: station and route ids from the city's own network. It costs about 2 to 3 KB gzipped on a busy save of ~48 shipments (about 13%; the margin charts cost about 7 KB), and it is kept for the finished shipments the save already keeps. `storyLines(net, sh)` reads it back as words and short plain labels ("Left behind 4 min: train full", "Changed to Orange Line", "Delivered on time, 31 of 45 min"), each with a tone (plain, good, warning, bad); `storyLegs(net, sh)` reads back the way the cargo really went, a leg for each line it rode and each cart between, so a reroute or a train that turned back shows as ridden. On screen there are no pictograms: the waybill's row of stations carries a dot in the tone's colour where each thing happened (tap one for its labels and times), the route ladder names them under the stations with their times, and a finished shipment in Recently delivered or a delivery in the telegraph opens its trip again as a wide one-column route ladder of the legs it rode, each line in its colour with its badge, changes ringed and tagged, and every label beside its station with the clock time.

**Saves.** Saves carry `ENGINE_VERSION` (now 17). `migrate()` runs one step per version (`STEPS[n]` takes a version-n save to n + 1), so a new version adds one step and leaves the old ones alone. A save from a newer engine is left as it is.

**What the server checks.** The app plans jobs and routes itself, so play is instant. On the Dispatcher, `settle()` gets an `authority` in its context (`src/lib/game/offers.ts`): the server's own copy of every job it offered (rebuilt from the day's seeds, plus live and rescue jobs it saw in the last 45 minutes) and of the week's mail routes. An `accept` uses the server's copy of the job and re-plans the route, matching the chosen one by its lines, stops and service, so a doctored job, fare or leg changes nothing. Upgrades, charters and rules are checked by the engine everywhere. A company is uploaded once, when it first goes on the Dispatcher, and checked for shape and size (`checkUpload`, `shape.ts`: well past what the longest game holds, so nothing a player has is refused); until that upload lands it plays on the device alone, which keeps trying. After that it changes only through events. The server records `checkedSince`, the time from which every change went through it, for leaderboards. Ticket-book stamps still come from the device.

## The loop

1. **Take a job.** A board of contracts is posted every service day (the day turns over at 4 am local time). It is seeded by the date, so every company sees the same board. That is the hook for a fair daily leaderboard (`daySummary`, `weekSummary`). Each job names goods, crates, a client, a pickup and a delivery station, and a full-pay window based on the fastest route.
2. **Pick the route.** The planner (`src/lib/game/routing.ts`) finds every way and times each in full (a load that takes more than one train, the last trains). The job card then offers up to four that each win on something: time, cost or the chance of missing full pay, by the card's own gauge (`missChanceOf` in `engine/planning.ts`, which the card calls too). No option is offered if another beats it on all three, nor one all but sure to miss full pay (over 95%) while any other is offered (tested). "Fastest" is the quickest door to door, and "Safest" the lowest on the gauge, named only where the options differ on it. Each route comes in three service levels: Under the arrival line the sheet names the train the chosen way would catch if taken now, the last moment to take it and still be aboard, and tonight's last call when its last connection is within an hour and a half (`src/lib/hq/departure.ts`). A job outside its hours has its button off, saying when it opens.
   - **Economy**, 0.55× the tariff: waits its turn at the freight door, 3 minutes before boarding and again at every change. The card counts that wait before looking for the train, as the engine does, so on a railroad or a boat it can mean the train after.
   - **Standard.**
   - **Priority loading**, the standard tariff plus 10% of the job's base pay, before the company's own bonuses (at least $3), paid back if the delivery misses full pay (`PRIORITY_SHARE`, `PRIORITY_MIN`): changes trains in a minute and loads twice the porters' share onto each train, and crowds and rush hour don't shrink it. (The old 1.6× the tariff plus $3 is only used for a way priced with no job to go by.)
3. **Watch it ride.** Lots board the next suitable train by vehicle id and move with it. The shipment card says where every crate is and whether it will make the window ("On track, about 9 min to spare", "Cutting it close", "Running late, pay drops to about $X"). The projection remembers how long cargo has waited on the platform (only the expected rest of the wait counts, so the arrival slips about half a minute a minute, not a whole one) and counts a ride down by the clock, within a stop of where the train says it is. Without a telegraph office the arrival estimate is a ±35% range; each level narrows it, and live predictions tighten it further. With the Telegraph's first level the card uses the agency's own predictions, served with the trains in `/live` (each train's next three stations and when): for cargo aboard, its train's predicted arrival at the end of the leg (past the last station predicted, the timetable's run time per stop from there); for cargo on the platform or changing, the next train predicted there that can take it, in place of the timetable's wait (`src/lib/game/predicted.ts`). These are for the card only: the engine's own projection, which logs "running late", goes by the timetable, so settling stays the same on the phone and the server. Where trains are drawn in words ("arriving at Back Bay", "leaving Massachusetts Avenue") the prediction decides too: within half a minute of its predicted arrival, or past it, a train is arriving; a train still reported at a station its predictions have moved on from has left it (`src/lib/trainplace.ts`).
4. **Get paid.** Pay follows an OpenTTD-style time factor: full pay inside the window with an on-time bonus, then losing a quarter of the pay the moment it is late (`LATE.drop`, 15% until 24 Dec) and falling from there to an insurance floor. Clients remember you: trust 3 adds 10%, trust 6 adds 20% and roomier windows. Stations in your ticket book add 10% to jobs that start or end there. The board shows a job's pay on time with all of these counted (`quotedPay` in `engine/pay.ts`, which asks `payAt` itself), and its $ a minute from that.

**A new company's first steps** (27 Dec; `src/lib/game/guide.ts`, which reads the next step off the company and the screen, so nothing is counted or stored but "closed" and "a waybill was seen"): take the trial job (`starterContract`, first on the list until something is delivered), look at its waybill while it rides a real train, hire porters with what it pays. They end with the first improvement or the fourth delivery, can be closed at any time and brought back from Settings, and never show for a company past them. The passkey prompt waits until they are done. The trial job can be on time whenever it is taken: at night its window gets the hours until the first train (`disruptionAllowance`, `night`), or the longer wait where trains run all night but seldom. It is picked by the day's own timetable (`trialOverrun`), so weekend works never send a first job the long way round (`trial.test.ts`, which also runs on each night's new timetable).

**Where it is played** (headquarters step 1, 21 Dec; `audit/09-headquarters.md`). The tabs are Office, Network and Passport (along the bottom; in the masthead on a wide screen); Settings is the gear. The Office is the company's building, drawn from one registry of rooms (`src/lib/game/hq/rooms.ts`: what opens each room on the city's ladder, what its face says, what flag it raises) and a frame per city (`frames.ts`). The front counter opens Jobs (`#/jobs`: the board, long contracts and carrying it yourself, with the day's objectives as filters); the loading dock opens On the way (`#/on-the-way`: work under way and recently delivered, on the map). Every other room opens as a sheet with its own address (`#/?room=depot`), docked beside the building on a wide screen; a room whose charter isn't held yet is unfinished and its sheet names the charter. The telegraph's log (the wire, and the ask to be telegraphed in the background) is in the telegraph room's sheet, open even while the room waits for its charter; the strips under the building and on On the way lead there. A station, train or line opened from the Office (the building, a room, Jobs, On the way) has a way back to it at the top, named for where it goes (a room's sheet opens again); from the Board, the Timetable, the Almanac or a link from outside it has none. A plain list of the same rooms stands in for the drawing. Network is the Board, Timetable and Almanac as three views, each at its old address.

**The company's building** (headquarters steps 2 to 4, 21 Dec, Boston and New York; engine 16, New York's headquarters engine 17). Each city has a building in one of three stages (`building: { stage, station? }`, on the company for the home city and in each office's record; `src/lib/game/engine/building.ts`):

1. **A rented room above a shop**, from the first day.
2. **A building of its own**, three floors and a cellar, free and at once with the charter that opens branch offices (Perishables in both cities). The old room becomes the company's first branch: a branch at the station the company has used most in that city (from the kept ledger), opened at no cost and paying rent like any other. A company that already has a branch in that city gets no second one, and the old room's fittings sell for nothing if rent can't be paid. The move is logged (`moved`).
3. **Headquarters downtown**, full height, bought with the charter after it (Mainline in Boston, Railroads in New York) for $14,000 (`HQ_PRICE`, the same in both): about a week of a company's income when it reaches that charter (the simulator's "at the move" line: in Boston $13,600 to $16,200 a week across strategies and seeds; in New York, `CITY=nyc`, Railroads on day 7 and $13,700 to $16,000 a week across the four strategies and two seeds). It is the `move` action, applied by the server like any other; headquarters goes into one of the company's branches in the city (the oldest unless the player names another), and the stage records its station. That branch can't be closed (`isHeadquarters`): the map room marks it Headquarters in place of a Close button, and the building's sign names its station; when rent can't be paid the other branches close, newest first, but never it. A city whose pack has no `headquarters` charter stops at stage 2.

The stage only chooses which building is drawn. **No feature is hidden or blocked by it**: every room a company can have finished at a stage has a place in that stage's frame (`frames.ts`; a test walks both cities' ladders, home and away), the list view always names every room (those the building has no place for yet under "In a bigger building") and the next move. Nothing else changes with the stage: headquarters brings no pay, perks or speed, and its price is a goal, not power. Saves from before engine 16 take the stage their charters earned (Perishables or later: 2; Mainline, or Railroads in New York, or later: 3, in the oldest branch there, free) and are given no branch. Engine 17 gives New York the move: a company (or a Boston company's New York office) that already held Railroads there under engine 16 never had the offer, so it takes headquarters the same way, free, in its oldest New York branch; Boston's buildings are untouched. An upload can't claim a stage its charters don't give.

## Prices

Tariffs are priced by distance and the speed of the service, not by the number of changes (`TARIFF` in `routing.ts`), all times 1.25:

- **Heavy rail:** $1 to board plus $1.50 a km.
- **Green Line:** $0.50 plus $0.85 a km.
- **Mattapan trolley:** $0.50 plus 0.7 times the Green Line's rate.
- **Commuter Rail:** $9 plus $1 a km: dearer than heavy rail on a short trip, cheaper beyond about 16 km.
- **Ferry:** $3 plus $0.40 a km. **Bus and Silver Line** (and the replacement buses): $0.50 plus $0.50 a km.
- **Porter's cart:** $3 a cart.
- **A change of train:** $1.
- **Dependable lines:** a small premium (from about 0.96× for the least dependable to 1.03× for the most).
- **The load:** priced for 10 crates; a bigger one pays in proportion (`TARIFF_CRATES`).

The cheap option is genuinely slower and often misses full pay. The fast option costs more up front.

## The second balance

**On since 21 Dec.** `BALANCE.rules` in `engine/tuning.ts` is 2: the rules below replace the tariffs, the service levels, the deadlines and the upgrade prices in "Prices" above, on the phone, the Dispatcher and the simulator alike (`RULES=1` for `scripts/sim/run.ts` plays the old ones). It is audit 07's model with the owner's decisions of 19 Dec.

**Tariffs are class rates** (`classTariff` in `routing.ts`). A job has a value, V: its base pay at the on-time rate every company gets (×1.2), before any of the company's own bonuses (reputation, trust, the Telegraph, stamps, medals, branches). The time of day counts only through the route's rush-hour price. The tariff is 25% of V times the route's index, times the service: economy 0.5, standard 1, priority 1.2 (`CLASS_RATE`).

- **The route index:** each leg costs its mode's charge to board plus its charge per km ridden, a little more for a dependable line, more on the trains at rush hour. Each change adds 0.3. The sum is divided by 1 + 1.15 × the job's distance in km, so a direct trip indexes near 1 and a roundabout or railroad trip higher.

| Mode | Board | Per km | Rush hour |
| --- | --- | --- | --- |
| Subway | 0.8 | 1.0 | ×1.2 |
| Green Line | 0.5 | 0.7 | ×1.2 |
| Mattapan trolley | 0.4 | 0.45 | — |
| Commuter Rail, LIRR, Metro-North | 3.0 | 1.1 | ×1.2 |
| Ferry, NYC Ferry | 1.5 | 0.35 | — |
| Staten Island Ferry | 0.5 | 0.2 | — |
| Bus, Silver Line, shuttle | 0.3 | 0.45 | — |
| Porter's cart | 0.6 | 1.5 | — |

- No 10-crate floor: a class rate goes by the job's value, which already counts its crates.
- A standard class rate never asks more than 45% of V, however roundabout the way (`CLASS_RATE.maxShare`).
- A chartered line takes 6% a level off its legs. Players see the improvement as **Leased line** ("Charters" until 21 Dec; the code keeps the key `charters`), so "charter" on screen means only a rung of the ladder. A reroute costs half the new legs' class rate. Mail goes by the same rule, its value from its rate.
- The card calls it a class rate: same trip, dearer cargo, dearer rate.

**Services:**

- **Economy:** half the standard rate. It waits its turn at the freight door as before, lets any train fuller than 60% go by (where the cars don't say, half the trains at rush hour and a tenth off-peak, the same trains for everyone), and must be on a railroad or boat platform 12 minutes before it leaves (`ECONOMY_CROWD`, `ECONOMY_CUTOFF`). The card's minutes, the gauge and the engine use the same rules.
- **Standard.**
- **Priority:** 1.2 times the standard rate. It sells certainty: changes in half the porters' time (at least half a minute), a railroad or boat held for it up to 3 minutes (`PRIORITY_HOLD`), boards packed trains, with twice the space. Its surcharge comes back only if it is late and trouble that began after it was taken touched its way: the alerts in force on the way at acceptance are recorded (`Shipment.known`), and a later one on a leg marks it (`fresh`). No other cover per job; Insurance remains the safety net.

**Deadlines are posted** (`postedWindow` in `engine/movement.ts`). A job's full-pay window is set from the timetable when the board is made, the same for every company: a reference company (porters at level 2, standard service) is played out from the timetable and the lines' published records, with the cargo turning up at any moment while the job can be taken (the service day from 7 am to 9 pm, a job's own hours, a rush job's hour). The window is the middle time plus the spare to a quantile, stretched 2.25 times because the published records run tighter than the measured trains (`WINDOW_Q`):

- Tight, at the 65th percentile: VIP, perishables, newspapers, programmes and rush jobs.
- Normal, at the 75th: the rest.
- Generous, at the 85th: bulk, mainline, harbor and mail.
- Big consignments, at the 80th (`WINDOW_Q.big`). They and bulk need several trains, so their reference company has one level of porters rather than none (`loadPorters`, 24 Dec): timed for none, they were never late, and the cheapest way always did.

Upgrades help by making the company faster than the reference. Cold storage widens a perishable or VIP job's spare by a quarter a level, and a client's trust of 6 by a fifth. Trouble announced when a job is taken still widens it a little (`disruptionAllowance`); the hour of day no longer does, since the posted deadline already counts the day's timetable, and the porters' share is gone. A line the timetable closes for the day (a planned shutdown) keeps the first balance's deadline. The pay still goes by the best time. The card shows when the chosen way would get in if taken now, beside the deadline: "Live: arrives 3:28–3:36 · Deadline 3:40".

**Upgrade prices** come from a table (`UPGRADE_PRICES`): a level costs about 1 + 0.1 × the charter's place on the ladder days of what a company earns at the charter that opens it, the first of a pair a little less, then the levels past the first charter's taken down to three quarters (owner, 21 Dec). The first charter's levels keep their old prices, so the first upgrade still lands in the first sitting. All levels in the home city: about $75k (the first balance's: $23k); an office's own levels cost 2.5× (OFFICE_PRICE), about $167k.

| Upgrade | Level prices |
| --- | --- |
| Porters | $72, $180, $1,200, $1,450, $3,700, $4,550 |
| Depot | $132, $330, $1,200, $1,450, $4,100 |
| Telegraph office | $96, $240, $1,200, $1,450, $4,100 |
| Insurance | $108, $270, $1,350 |
| Wagons | $650, $750, $2,300, $2,850 |
| Freight hoist | $650, $750, $2,600 |
| Cold storage | $2,300, $2,850, $3,450, $4,250 |
| Charters | $3,700, $4,550, $4,950, $6,050, $5,800 |

**Saves:** engine 13. Nothing is rewritten: a shipment on the move keeps its tariff, deadline and guarantee, and one taken before the switch keeps the old refund (on any late delivery).

**The pin:** `src/lib/game/balance.test.ts` plays two Boston moments with the switch on (careful play beats every fixed one, the fastest standard way makes 70–95% of its deadlines, always-priority earns less than careful, the 45% cap). The worker workflows run it.

## Trouble on the network

- **Suspensions and shuttle buses** block a leg; cargo waiting for them is held until rerouted (Dispatcher rules can reroute automatically).
- **Station closures** block loading at that station only. A job starting at a closed station offers no route until it reopens.
- **Elevator outages** stop heavy freight loading or changing there, unless you have a freight hoist (which adds its minutes, at the pickup as well as at a change) or a branch office there. Without either, a heavy job starting there offers no route.
- **Packed trains** carry less, unless you paid for priority loading.
- **Trains running past a platform** with no alert to say it is shut (Orange Line trains bypassing Massachusetts Avenue, 19 Dec): two subway or light rail trains seen going past a waiting lot's station hold it as closed that way, with auto-reroute if the rule is on. So do the next two trains on their way to it when both have the station marked SKIPPED in the agency's predictions, so a bypass is caught before the first train goes by. These skipped stations ride on the trains the tick is given, served unchanged in `/live`, so the phone and the server read the same; only the nearest two count, so one train turning short while the next calls holds nothing. A train that calls clears it and takes the cargo.
- **Expresses.** Cargo never boards a train whose own stops leave out either end of its ride (New York's expresses, a Commuter Rail express): it waits for one that calls. Four of those in a row with none that calls on its way, and it is held as trains running past, naming the station, so the player or the reroute rule can find another way. Four rather than two because expresses are ordinary; two or three held stations whose next local hadn't left its terminal.
- **One late train** isn't trouble on its line: an alert about particular trains changes no route, risk, estimate or job. Cargo aboard that train, or next to board it, still counts as caught in trouble.
- **A train that leaves the feed mid-ride** (taken out of service, or the feed dropped it) delivers only on evidence. Seen pulling into the cargo's stop (or leaving the stop before it, on a trip that ends there), it arrived. Watched going anywhere else, after three minutes missing, the cargo is put off at the train's last known stop and goes on by the next train, or is held if the line is down. A train that went while nobody watched (the app closed) counts as arrived by the planner's own ride time, unless its line is suspended now.
- **Catching up after time away** (more than four minutes between ticks: the app reopened, or the Dispatcher back from an outage) moves what nobody watched by the planner's own waits and ride times (the hour's pace and the lines' measured pace). A train still in the feed is followed from where it is, not skipped past. Trouble in force on return counts for the whole time away (nothing says when it started), so cargo waiting for a suspended line, or heavy freight at a broken elevator, is held as it would be live, and cargo whose train has gone from a suspended line is put off at its last known stop. Every move made this way is logged as the dispatcher's estimate.
- **Trains that can't be read.** Each city has its own clock (`tickedAt`): one whose trains can't be read just now, or that isn't on screen in a company played on the device alone, is caught up from when it was last ticked, whatever the other city has been doing. Within a city, a line whose feed is down or frozen is listed with the tick (`silent`): cargo waiting for it, or aboard a train of its that isn't in the feed, stays as it was (`Lot.silent`, when that began), isn't called late and isn't put off, and is caught up from then once the line is heard from. Alerts come by themselves, so a suspension still holds it.
- **Weather and conditions:**
  - Rush hour pays 1.15× but cuts capacity to 0.75× (a train whose cars report how full they are goes by that instead; priority loading is spared). Cargo goes on the first train that comes, as much as there is room for, and only the rest waits for the next. The engine, the card's count of trains and its gauge all use the same rule (`trainSpace`).
  - Snow pays 1.2× and lengthens windows by 1.25×.
  - Late night pays 1.1×. Windows aren't lengthened by a fixed share: a job taken when the timetable runs less often than at a weekday midday gets the extra minutes the quickest trip needs then (`disruptionAllowance`).
- **End of service.** The delivery clock keeps running after the last trains (about 12:30 am, 1 am on Friday and Saturday nights; an approximation until per-line last-train times are used). Cargo can't move until service resumes around 5:30 am. The route picker warns when a job is a close call ("Last trains: service ends around 12:30 am; this route needs about 38 min"), and shipments say "Racing the last trains" and, if they miss, when they'll move and what they'll pay.

## Progression

Nine tiers, each adding a kind of freight and a rule, not just bigger numbers:

| Tier | Needs | Adds |
| --- | --- | --- |
| City cartage | | Parcels, morning newspapers (6–10 am), theatre programmes (4–8 pm) |
| Heavy freight | 8 deliveries | Heavy goods (need working elevators), fragile glass (cracks a little at each change), bulk |
| Street routes | 20 deliveries, 12 on time; 2 good days | The Silver Line and the MBTA's frequent bus routes, stopping at stations and major terminals only. Cheap, small loads, the most exposed to traffic, detours and snow; cargo can ride shuttle buses past closed track. Street parcels from terminals no train reaches. One small mail route (at most 4 crates every 6 hours, `FIRST_MAIL`), so something earns while the player is away from the first week |
| Perishables | 45 deliveries, 32 on time; 4 good days | Fish and flowers that lose value fast, VIP express, two-stop parcels; branch offices |
| Mainline | 90 deliveries, 50 reputation; 7 good days; logbook: the morning rush | Commuter Rail long hauls, jobs against the clock |
| Harbor | 140 deliveries, 8 lines used; 10 good days; logbook: a weekend on the network | MBTA ferries: a long wait, the cheapest tariff, 2.5 times a train's load; about three rail jobs' pay for one boat job. Harbor freight (salt cod, granite, cranberries, coal) from landings with a sailing that day; seasonal routes only in season; a cancelled day of sailings holds cargo |
| Mail routes | 260 deliveries, 10 lines used, 200 on time; 14 good days; logbook: the late shift, through trouble | Full mail routes: a second at once and one more for every two levels of the depot, up to four. A route keeps the terms it was signed on |
| Dispatcher rules | 380 deliveries, 60 mail runs, 1 line medal; 18 good days; logbook: know three lines, the railroads | Rules the office applies itself: reroute around suspensions, avoid broken elevators, skip packed trains |
| Rescue division | 500 deliveries, 3 rescue jobs, 3 line medals; 24 good days; logbook: through trouble, again | First call when a line breaks down, at 2.2× pay. Rescue jobs only appear during real suspensions, so this one is partly luck, by design |

The later charters ask for more than volume (lines, on-time runs, medals, rescues), so rush jobs speed the climb without skipping it. Charters already held are kept when the ladder changes. New York's ladder has the same shape, nine charters ending at 460 deliveries, 3 rescues and 3 medals, with the same good days and logbook (its Railroads charter asks for the morning rush, and "the railroads" means the LIRR and Metro-North). Its Street routes, 24 Select Bus and frequent routes, come third at 18 deliveries, 11 on time and 2 good days, and Perishables at 35 and 24. Street routes was added in December 2026: a company already at Perishables or beyond holds it at once, with no probation, because every charter below the highest one held counts as held; a save old enough to record its charter by position is mapped by the ladder as it was then (`positionNow` in `engine/save.ts`).

### The slow gates: good days, the logbook and probation

Counts alone let a player who opens the app all day reach the top in about two weeks (`audit/04-balance.md`). Since engine 12 the ladder also takes real days, without timers, energy or penalties for a day missed (`engine/standing.ts`):

- **Good days.** A good day is a service day (the city's own, turning at 4 am local) with at least one on-time delivery in that city. They needn't run in a row and a day away costs nothing. Each charter names how many it needs (`Tier.days`). A delivery counts on its job's service day, as the ledger and the daily objectives count it. Mail runs never count: they run themselves.
- **The Commission's logbook.** The upper charters each ask for entries only the real network supplies over time. Every entry with a field way can also be met at the desk, so players outside the city, New York players who can't visit, and anyone with poor GPS underground all progress:

  | Entry | Charter | In person (a hand delivery) | At the desk |
  | --- | --- | --- | --- |
  | The morning rush | Mainline (New York: Railroads) | one picked up on a weekday, 7 to 9:30 am | 3 on time loaded in that rush, on each of 3 different weekdays |
  | A weekend on the network | Harbor | one on a Saturday or Sunday | 3 on time on each of 2 weekend days, in 2 different weekends |
  | The late shift | Mail routes | one picked up after 9 pm | on time, loaded after 9 pm, on 4 different days |
  | Through trouble | Mail routes | one on a line with an alert in force | 5 on time through live alerts, across 3 different days |
  | Know three lines | Dispatcher rules | for each of any 3 lines: one on it | or deliveries on it on 5 different days (mixed is fine) |
  | The railroads | Dispatcher rules | | Commuter Rail deliveries on 4 different lines, each on a different day |
  | Through trouble, again | Rescue division | | on time through trouble on 5 different days |

  "After 9 pm" runs to the end of the service day (4 am). The hours use the city's clock and the job's load time (a hand delivery's pickup). Every number is in one table, `LOGBOOK` in `engine/tuning.ts`; a city pack names which charter asks for which entry (`Tier.logbook`). Changing a number applies at once to entries not yet met; an entry met stays met.
- **A hand delivery** is a messenger job (below) the player picked up and handed over by checking in at both stations, through the engine's checks (the right stations, not quicker than 0.6 of the best train time; on the Dispatcher, the server's settle). A job given up or dropped never counts. The phone's location itself is checked only on the phone.
- **Through trouble.** A shipment is marked (`Shipment.trouble`, once, never cleared) when, while it is under way, an alert in force (not upcoming) touches its way: at accept, a rescue job, a way the disruption allowance found made longer by trouble in force, or a line on the chosen way with trouble on it; on every tick and catch-up (before anything moves), cargo waiting for or riding a leg with trouble on it, or heavy freight waiting at a station whose elevator is out. Trouble on a leg (`troubleOn` in `movement.ts`) is what blocks it (`legBlocked`: a suspension or shuttle buses on the stretch, a station closure at either end, a cancelled day of sailings, a detoured bus's stop) or a delay or detour on its line (at one of the leg's stops, if the alert names stops). A hand delivery counts by the leg the player says they are on. The logbook counts marked shipments delivered (on time, for the desk way).
- **Probation.** Each cargo kind a newly reached charter brings opens at once, on probation: the company may have one job of that kind under way at a time in that city. It holds a full licence once it has run on time on 3 different days (`PROBATION_DAYS`). The job card says "On probation: one at a time · 1 of 3 good days", and `accept` refuses a second one, on the phone and on the Dispatcher. Mail is never on probation, and a messenger's packet doesn't count against it.
- **What the save keeps** (`GameState.standing`, city by city): good days as a count and the last day; entries met; entries under way as a few numbers each (line by line for the line entries, only as many days as an entry needs, dropped once met); kinds on probation as a count and the last day. Day numbers count days since 1 January 1970. Recorded as each delivery lands, so folding the ledger loses nothing.
- **Grandfathering.** Engine 12 kept every charter a company held and every kind it could carry (no probation on them); only charters not yet reached ask for the new things. Its migration credits what the save still records: good days and the day-by-day entries (weekends, lines, the railroads) from the ledger's kept 60 days, and the clock-time and trouble entries from the finished shipments a save keeps (about the last 40), which know when they were loaded, counting one as through trouble if the kept log shows it held by an alert. Folded totals keep no days, so they credit nothing.

In the balance audit's simulation (December 2026, before these gates) a commuter playing two rides a day reached Mail routes on day 20 and the top on day 52, a casual player the top on day 49, and a player opening the app 13 times a day the top on day 15. With the gates (same harness, same seeds), the 13-a-day player reaches the top on day 24 (Harbor on day 13, waiting for a second weekend; Mail 14, Rules 18). The entries tied to an hour stop players who never play then: the casual player (a look at lunch and some evenings) stays at Perishables, because it never plays in the morning rush, and the commuter (two rides a day, none after 9 pm) stays at Harbor, because it never works the late shift. One extra 10-minute look a week fixes both: at 8 am on Tuesdays the casual player reaches the top on day 45, and at 9:30 pm on Wednesdays the commuter on day 52, as before the gates.

Buses and boats can only be booked once the company holds that tier. Ferries are placed from the day's timetable when they don't report live positions, and are shown as "by the timetable". Saves from before these tiers (engine 4) move onto the new ladder and are told what came with them.

Upgrades cost base × 1.2 × 1.25^level × (1 + level); the 1.2 came in with rush jobs. The first two levels of each come with its own charter, and each later pair with the charter two steps on (never later than Dispatcher rules), so the company's power grows with what it may carry:

| Upgrade | Base | Levels | Effect |
| --- | --- | --- | --- |
| Porters | $60 | 6 | More crates per lot; handling at changes from 5 minutes down to 1 |
| Depot | $110 | 5 | More shipments in flight at once |
| Telegraph office | $80 | 5 | On-time bonus; tighter arrival estimates; live predictions; sees upcoming alerts |
| Insurance | $90 | 3 | Late-pay floor from 25% upward; part of the tariff back on a delivery more than twice its window |
| Wagons | $150 | 4 | Cart links between nearby stations; past shuttle buses |
| Freight hoist | $130 | 3 | Heavy freight past a broken elevator, at a time cost |
| Cold storage | $110 | 4 | Longer windows for perishables and VIP |
| Charters | $180 | 5 | One line of your choice: more capacity, cheaper tariffs |

## The long game

- **Branch offices** at real stations, from the Perishables tier.
  - The n-th costs (400 + 250n) × 1.12^n, rounded: $400, $730, $1,130, $1,610, $2,200, then rising more slowly than before so they never stop arriving. Each city counts its own: a company's first New York branch costs $400 however many it has in Boston (engine 11 records a branch's city). Rent counts every branch the company has.
  - Rent is $12 a day for the first, plus $4 for each one after, plus $3 a day (`RENT_PER_CHARTER`) for each charter the company holds in the branch's city. Three branches at five charters: $93 a day. It was $15 from 21 Dec, set against everything three branches took in; the simulator (`audit/12-branches-that-grow.md`) showed most of that work only takes the place of other work, and that at $15 each branch after the first lost money for casual and regular players.
  - Each branch posts two jobs a day.
  - **Agencies** (22 Dec; `AGENCY` in `company.ts`): a branch can be given a second floor for $2,500 and $20 a day more rent. It posts a third job a day, drawn from its own seed so the two already posted stay as they were, and has one room (`Branch.room`): a **freight desk** (the local jobs it posts carry 1.5 times the crates, `DESK_LOADS`) or a **baggage room** (one job that starts or ends there takes no depot place; `depotUsed` in `engine/pay.ts` counts for the engine and every screen). The room can be changed for $1,000. The `branch-room` action does both. The branch headquarters stands at can't be made one. Saves from before have no room, so every branch starts as it was.
  - Work through a branch pays 15% more and changes there take a minute.
  - Rent is due only for days the company does business (takes a job, buys, signs or opens something). Days away cost nothing, so a week off never closes an office.
  - A branch that closes, by hand or because its rent can't be paid (the newest goes first), returns 40% of the price of the newest branch and 40% of an agency's, so cash can never lock the game. The free first branch returns only the agency's part.
- **Headquarters downtown** (above), $14,000 with the Mainline charter in Boston and the Railroads charter in New York: a long goal with nothing to buy but the building.
- **Showpieces** (22 Dec; `src/lib/game/hq/showpieces.ts`): the last thing each of the fifteen rooms is given, $8,000 (billiard table, founder's statue, grand piano) to $15,000 (walk-in vault), $159,000 in all. Offered at headquarters only, once the room is finished and its own improvement is at its top level; bought with the `fit-out` action and kept on the building (`pieces`), so a second city's headquarters is fitted out on its own. Like the move they bring no pay, perks or speed: a goal, not power. The sign on headquarters' roof opens the list of them; a room's own sheet shows its own.
- **Line medals:** serve every station on a line, subway or Commuter Rail. A city's charters count that city's medals and reputation only, and "every station on the network" counts the medals on the network being played. A medal pays a bonus and adds 5% to jobs that ride that line (6% for a President, 7% for a Chairman), for up to four medal lines on one job; most jobs ride one or two.
- **Company history:** 34 dated milestones, ending with "every station on the network".
- **Live jobs from the news,** the same for every company for the same alert on the same day:

  | Event | Job | Pay |
  | --- | --- | --- |
  | Elevator out | Heavy freight, needs a hoist | 1.6× |
  | Shuttle buses | Needs wagons | 1.7× |
  | Packed trains | | 1.4× |
  | Snow | Salt and coal | 1.5× |
  | Foxboro event trains | | 2× |
  | Late Commuter Rail | | 1.3× |

  A late train's job is on offer only while a train leaving now can still make its deadline (`inTime`). A job's pay goes by its minutes at midday, but each wait counts for at most 20 minutes on the subway or a bus and an hour on a railroad or boat (`PAID_WAIT`): a stop with three trains a day pays for the trip, not the hours between them. Its deadline still allows for them.

- **Rush jobs:** a short parcel job posted about every 45 minutes from 6 am to 9:45 pm, open for an hour, so one or two are always on offer during the day. They pay 1.4× (1.5× until 21 Dec, then 1.25× for a day, which left them earning no more a minute than plain parcels) on a tight window (under the second balance, posted on the tight quantile), are open from the first charter, and are the same for every company. Improvements cost 20% more since they arrived, which keeps the pace of upgrades where it was.
- **Jobs against the clock** (`CLOCK`): four a day from the Mainline charter (New York: Railroads), parcels, fragile, heavy, perishables or VIP over 3 to 11 km, the same jobs for every company. On time they pay 1.5× the same job's ordinary pay, at the ordinary tariff; late, a quarter of that at once, and Insurance covers neither the pay nor the tariff. The deadline is the company's own (`againstClock`): the 55th percentile of its trips on its own quickest way with its own porters, from 7 am to 9 pm, by the timetable and the published records, seeded by the job so the app and the server agree. So better porters, wagons and charters never make them safe; cold storage and trust add nothing. They are for no regular client, so a late one costs money only. About three in ten are late if every one is taken the first way offered (1 January's trial); which ones to take, and when, is the choice.
- **Daily objectives** (three a day, seeded), and this week's profit against the company's best week.
- **Career ranks** (`engine/career.ts`), by lifetime profit (pay less tariffs, every city), never reset: Clerk, Agent ($1,000), Route agent ($3,000), Division agent ($7,000), Superintendent ($15,000), General superintendent ($30,000), Traffic manager ($60,000), Vice president ($120,000), President ($250,000), Chairman ($500,000). Most bring a lasting edge: a depot slot (Agent, Superintendent, Vice president), rush jobs paying 10%, 20%, then 30% more, branch rent 10% then 20% lower, and line medals paying 6% then 7% a line instead of 5%. Each promotion is logged once (`promoted`) and gets the certificate. Lifetime profit reads the folded totals' `profit` (counted from engine 10) and the kept ledger.
- **Long contracts** (`engine/bookings.ts`, offers in `contracts.ts`): two a week per city, the same for every company. A client books 5 to 8 loads between two stations, to finish within 7 days (5 or 6 loads) or 10 days (7 or 8) of signing. Each load is an ordinary job, one at a time (the next is posted once the last is delivered), and a bonus of about 60% of the loads' pay comes with the last one, halved if fewer than three in four were on time. A company holds one at a time, two from Dispatcher rules. A contract lapses after its last day once nothing is riding, with no bonus and two points of the client's trust lost; a finished one on time adds two.
- **Seasonal events** (`seasons.ts`): dated days of the year (the Holiday rush through December 24, New Year's Eve, Thanksgiving week, Valentine's Day; in Boston the Marathon, the Head of the Charles, the Fourth and the St. Patrick's Day parade; in New York the Thanksgiving Day Parade, the Marathon, the US Open and the St. Patrick's Day parade). While one runs some kinds of cargo pay more and it posts jobs of its own toward its places, at 1.4 or 1.5 times the rate (never under the raise the same cargo gets on the board), all on the daily board so every company sees the same. The board names the event running, or the next one within three weeks.

## Riding along

- **Messenger jobs** (`engine/messenger.ts`): for a player who is about to ride the trains themselves. They name the trip (any two railway stations or ferry landings in the city), and two jobs are offered for it, worked out from the day and the two stations so the server builds the same ones. Each is one named packet, pays about twice a full load of parcels over the same trip (no tariff, no depot place), and has a window of 1.3 times the best train time plus 6 minutes.
- Checking in (the phone's location, fresh, within 150 m plus its own error up to 500 m) at the first station within an hour picks it up and starts the clock; checking in at the last delivers it and stamps both stations in the ticket book. Trains never move it.
- A check-in at the end sooner than 0.6 of the best train time is refused. A job not picked up within the hour, or not delivered within three windows, is dropped without pay; the player can also give one up from its waybill. One at a time.
- While one is under way, a strip along the foot of every screen names it, where it goes and the minutes left, and opens its waybill (`src/lib/hq/InHand.svelte`); it also stands first on On the way. On the waybill the player says which train they are on, line by line: a button for each line of the trip, then that line's trains, the likeliest first (`src/lib/game/ui/aboard.ts`), so a change from Orange to Red is two taps. "Other" holds any other train where they are, for their own way.
- Ferry landings and Silver Line stations take ticket-book stamps too; in Boston each have a page of their own. Bus stops and terminals take none.

## Tuning principles

The numbers follow a few rules, checked with the simulator rather than by feel:

- **No dominant route or play style.** The fastest, cheapest, safest and value-seeking bots end within about 7% of each other in profit; the cheapest option is never also the fastest.
- **Power grows with content.** Upgrade levels open with the charters, so the first month brings something new every day or two and no stretch is a grind.
- **Late is a soft loss.** Pay falls gradually past the window (an OpenTTD-style time factor) with an insurance floor, because players feel a loss about twice as strongly as an equal gain.
- **Absence is never punished.** Mail runs and pays while you're away (the Dispatcher wakes a company for each run; its comings and goings aren't sent as notifications, only a run that is held) and rent pauses, so coming back after a week is a reward, not a repair job. Charters wait on good days, never days in a row.
- **Sources and sinks.** Late-game income goes into the move downtown, showpieces, and branches and their rent (about a fifth of profit), so cash doesn't pile up with nothing to buy.
- **Challenge stays.** In the simulator (24 Dec, three weeks from the start) a player who weighs each way's odds delivers 85 to 89% on time: about nine in ten by rail, and by bus two in three to three in four in Boston. One who takes the fastest standard way delivers 90%.

In a 30-day simulation of an engaged player (two 40-minute sessions a day), before the slow gates, the seventh charter arrived around day 15, upgrades are spread over the first two weeks, and after day 10 something new arrives every two to five days.

## Balance simulator

`node scripts/sim/run.ts [days]` replays synthetic days of trains through the real engine, with injected suspensions and elevator outages, for bot strategies (fastest, cheapest, safest, value, and `thinking`, which weighs each way's chance of missing its deadline as the card shows it). A late train may be held at any stop, its first included: until 24 Dec it never was, so freight boarding downtown always left on time and Commuter Rail jobs looked never late. `STRATS=` picks strategies; `LATE=1` adds a session just before midnight. It reports when each tier and upgrade arrived, on-time rates by cargo kind, cash by day, route-choice statistics (how often the cheapest option is also the fastest) and what was new each day. Long runs take a while; give them a timeout.

## Coming next

- **Boats and buses in the Almanac**, from the Dispatcher's own trip records (hub to hub for buses; ferries only if they report live).
- **Friend groups** with invite codes and daily and weekly boards, using the seeded daily board for fairness.
- **Other cities:** the engine, map and server are city-agnostic. A city needs its own data feed, content (stamps, clients, wording), old survey map and tuning.
