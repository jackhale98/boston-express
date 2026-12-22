"""New York's almanac: the MTA's own published records, summarised into a few small files.

Source: the MTA's datasets on New York State's open data portal (data.ny.gov), read through its query
API so the portal does the totalling and only summaries come down:

  f6rf-2a3t  MTA Subway Terminal On-Time Performance: Beginning 2015   (line, month, weekday/weekend)
  9zbp-wz3y  MTA Subway Trains Delayed: Beginning 2020                (line, month, weekday/weekend, cause)
  x7nj-r656  MTA Subway 4 to 5 Minute Late Arriving Trains: Beginning 2019  (its scheduled trips)
  r7qk-6tcy  MTA Subway Customer Journey-Focused Metrics: Beginning 2015  (line, month, peak/off-peak)
  sp9g-mzjh  MTA Subway End-to-End Running Times: Beginning 2019       (line, path, month, time of day)
  5wq4-mkjj  MTA Subway Hourly Ridership: Beginning 2025               (station complex, hour)
  s666-h6b7  MTA Subway Wait Assessment: Beginning 2015               (line, month, day of week, peak/off-peak)
  rc78-7x78  MTA NYCT Subway Elevator and Escalator Availability: Beginning 2015  (machine, month)

and the MTA's list of its elevators (nyct_ene_equipments.json, no key), for the station each one serves.

Output (static/data/cities/nyc/history/):
  lines.json     every line, month by month: share on time at the terminal (weekdays), extra minutes on the
                 platform and on the train, and the share of riders more than five minutes late.
  runtimes.json  the latest month's end-to-end times for each line's busiest path, by time of day.
  riders.json    the last 90 days' riders: the system day by day, and each station complex's total and its
                 average weekday hour by hour.
  waits.json     the last 13 months of waiting on each line: minutes on the platform beyond the timetable, and
                 the share of trains that came no later than the timetable's gap and a quarter.
  elevators.json the elevators out of service longest over the last 12 months, month by month.
  manifest.json  when it was built and what went in.

Run:  python scripts/etl/nyc_history.py --out static/data/cities/nyc/history
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

PORTAL = "https://data.ny.gov/resource/"
OTP = "f6rf-2a3t"
DELAYED = "9zbp-wz3y"
LATE45 = "x7nj-r656"
JOURNEY = "r7qk-6tcy"
RUNTIMES = "sp9g-mzjh"
RIDERS = "5wq4-mkjj"
WAITS = "s666-h6b7"
ELEVATORS = "rc78-7x78"
EQUIPMENT_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene_equipments.json"

# The MTA's line labels in these datasets, as the network's line ids (scripts/cities/nyc-network.ts).
LINE_ROUTES = {
    "JZ": ["J", "Z"],
    "NW": ["N", "W"],
    "S 42nd": ["GS"],
    "S Rock": ["H"],
    "S Fkln": ["FS"],
    "GS": ["GS"],
    "FS": ["FS"],
    "H": ["H"],
    "SI": ["SI"],
}
# The wait assessment file changed its labels in 2024; the journey file kept the old ones. One name for each line.
SAME_LINE = {"J": "JZ", "GS": "S 42nd", "FS": "S Fkln", "H": "S Rock"}


# ---------------------------------------------------------------- pure helpers (tested)


def routes_for(label: str) -> list[str]:
    """The network's line ids for an MTA line label: "JZ" is the J and Z, "S 42nd" the Times Square shuttle."""
    label = (label or "").strip()
    ids = LINE_ROUTES.get(label)
    if ids is None:
        ids = [label] if label and len(label) <= 2 and label.isalnum() else []
    return [f"nyc:{i}" for i in ids]


def nice_name(raw: str) -> str:
    """"168TH STREET-8AV" -> "168th Street-8av": capitals only at the start of words that begin with a letter."""
    return re.sub(r"\b[a-z][a-z']*", lambda m: m.group(0).capitalize(), raw.lower()) if raw.isupper() else raw


def num(x) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if v == v else None  # NaN


def month_of(ts: str) -> str:
    """"2026-11-01T00:00:00.000" -> "2026-11"."""
    return (ts or "")[:7]


def build_lines(otp_rows: list[dict], journey_rows: list[dict], delay_rows: list[dict] | None = None, sched_rows: list[dict] | None = None) -> dict:
    """Month by month for each line: weekday on-time share, and rider-weighted waits across peak and off-peak.

    `delay_rows` (trains delayed, summed by line, month and day type) and `sched_rows` (scheduled trips, from the
    4-to-5-minute file) fill the months the on-time file is thin: a train is on time unless it is counted as
    delayed at its terminal, so the share is 1 - delayed / scheduled. Those months carry `derived: True`."""
    by: dict[str, dict[str, dict]] = defaultdict(dict)
    for r in otp_rows:
        if str(r.get("day_type")) != "1":  # weekdays
            continue
        m, line = month_of(r.get("month", "")), r.get("line", "")
        on, sched = num(r.get("num_on_time_trips")), num(r.get("num_sched_trips"))
        share = on / sched if on is not None and sched else num(r.get("terminal_on_time_performance"))
        if not m or not line or share is None:
            continue
        row = by[line].setdefault(m, {})
        row["onTime"] = round(share, 4)
        if sched:
            row["trips"] = int(sched)
    # From mid-2020 to the end of 2022 the MTA's file holds one row a month the size of a single day's service
    # (about 375 A trains rather than about 8,000), and on some months only a weekend one. Those rows swing
    # wildly (February 2021: 29% on the A), so a month with far fewer trips than the line's usual is left out.
    for months in by.values():
        counts = sorted(r["trips"] for r in months.values() if r.get("trips"))
        usual = counts[len(counts) // 2] if counts else 0
        for row in months.values():
            if usual and row.get("trips", usual) < usual / 4:
                row.pop("onTime", None)
                row.pop("trips", None)
    for line, m, share, sched in derived_shares(delay_rows or [], sched_rows or []):
        row = by[line].setdefault(m, {})
        if "onTime" in row:
            continue
        row["onTime"] = round(share, 4)
        row["trips"] = int(sched)
        row["derived"] = True
    acc: dict[tuple, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0])
    for r in journey_rows:
        m, line = month_of(r.get("month", "")), r.get("line", "")
        n = num(r.get("num_passengers"))
        apt, att, late = num(r.get("additional_platform_time")), num(r.get("additional_train_time")), num(r.get("over_five_mins_perc"))
        if not m or not line or not n or apt is None or att is None:
            continue
        a = acc[(line, m)]
        a[0] += n
        a[1] += apt * n
        a[2] += att * n
        a[3] += (late or 0) * n
    for (line, m), (n, apt, att, late) in acc.items():
        if n:
            row = by[line].setdefault(m, {})
            row["platform"] = round(apt / n, 2)
            row["train"] = round(att / n, 2)
            row["late5"] = round(late / n, 4)
    out = {}
    for line, months in sorted(by.items()):
        out[line] = {"routes": routes_for(line), "months": [{"month": m, **v} for m, v in sorted(months.items())]}
    return out


def derived_shares(delay_rows: list[dict], sched_rows: list[dict]) -> list[tuple[str, str, float, float]]:
    """Weekday on-time share for each line and month, as 1 - trains delayed / trips scheduled."""
    delayed: dict[tuple, float] = defaultdict(float)
    for r in delay_rows:
        if str(r.get("day_type")) != "1":
            continue
        d = num(r.get("delays"))
        if d is not None:
            delayed[(r.get("line", ""), month_of(r.get("month", "")))] += d
    out = []
    for r in sched_rows:
        if str(r.get("day_type")) != "1":
            continue
        key = (r.get("line", ""), month_of(r.get("month", "")))
        sched = num(r.get("scheduled_trips"))
        if not key[0] or not key[1] or not sched or key not in delayed:
            continue
        out.append((key[0], key[1], max(0.0, min(1.0, 1 - delayed[key] / sched)), sched))
    return out


def check_derived(otp_rows: list[dict], delay_rows: list[dict], sched_rows: list[dict]) -> tuple[int, float, float]:
    """How well the derived share matches the published one, over months that have both in full:
    (months compared, median and largest difference in percentage points)."""
    real = {}
    for r in otp_rows:
        if str(r.get("day_type")) != "1":
            continue
        on, sched = num(r.get("num_on_time_trips")), num(r.get("num_sched_trips"))
        if on is not None and sched and sched > 1000:
            real[(r.get("line", ""), month_of(r.get("month", "")))] = on / sched
    diffs = sorted(abs(share - real[(line, m)]) * 100 for line, m, share, _ in derived_shares(delay_rows, sched_rows) if (line, m) in real)
    if not diffs:
        return 0, 0.0, 0.0
    return len(diffs), round(diffs[len(diffs) // 2], 2), round(diffs[-1], 2)


def build_runtimes(rows: list[dict]) -> dict:
    """For each line and direction, the path most trains ran in the latest month, by time of day (weekdays)."""
    if not rows:
        return {"month": None, "lines": {}}
    latest = max(month_of(r.get("month", "")) for r in rows)
    trains: dict[tuple, float] = defaultdict(float)
    for r in rows:
        if month_of(r.get("month", "")) == latest and r.get("schedule_day_type") == "Weekday":
            trains[(r.get("line"), r.get("direction"), r.get("stop_path_id"))] += num(r.get("actual_trains")) or 0
    best: dict[tuple, str] = {}
    for (line, d, path), n in trains.items():
        k = (line, d)
        if k not in best or n > trains[(line, d, best[k])]:
            best[k] = path
    lines: dict[str, dict] = {}
    for r in rows:
        if month_of(r.get("month", "")) != latest or r.get("schedule_day_type") != "Weekday":
            continue
        k = (r.get("line"), r.get("direction"))
        if best.get(k) != r.get("stop_path_id"):
            continue
        entry = lines.setdefault(r["line"], {"routes": routes_for(r["line"]), "directions": {}})
        d = entry["directions"].setdefault(
            r["direction"],
            {
                "from": nice_name(r.get("origin_station_name") or ""),
                "to": nice_name(r.get("destination_station_name") or ""),
                "fromId": f"nyc:{r.get('origin_station_id')}",
                "toId": f"nyc:{r.get('destination_station_id')}",
                "stops": int(num(r.get("number_of_stops")) or 0),
                "miles": num(r.get("distance")),
                "periods": {},
            },
        )
        d["periods"][r.get("time_period", "")] = {
            "p25": num(r.get("_25th_percentile_runtime")),
            "p50": num(r.get("_50th_percentile_runtime")),
            "p75": num(r.get("_75th_percentile_runtime")),
            "scheduled": num(r.get("average_scheduled_runtime")),
            "trains": int(num(r.get("actual_trains")) or 0),
        }
    return {"month": latest, "lines": dict(sorted(lines.items()))}


def build_riders(daily: list[dict], stations: list[dict], hourly: list[dict], weekdays: int) -> dict:
    """The system day by day; each complex's total, place, and average weekday riders hour by hour."""
    system = sorted((r["day"][:10], round(num(r.get("riders")) or 0)) for r in daily if r.get("day"))
    hours: dict[str, list[float]] = defaultdict(lambda: [0.0] * 24)
    for r in hourly:
        h = int(num(r.get("hour")) or 0)
        if 0 <= h < 24:
            hours[r["station_complex_id"]][h] += (num(r.get("riders")) or 0) / max(1, weekdays)
    out = []
    for r in stations:
        cid = r.get("station_complex_id")
        if not cid:
            continue
        out.append(
            {
                "id": cid,
                "name": r.get("station_complex", ""),
                "borough": r.get("borough", ""),
                "lat": num(r.get("lat")),
                "lon": num(r.get("lon")),
                "riders": round(num(r.get("riders")) or 0),
                "hours": [round(x) for x in hours.get(cid, [0.0] * 24)],
            }
        )
    out.sort(key=lambda s: -s["riders"])
    return {"from": system[0][0] if system else None, "to": system[-1][0] if system else None, "days": len(system), "weekdays": weekdays, "system": system, "stations": out}


def build_crowding(riders: dict, peak_pct: float = 70.0) -> dict:
    """How full each subway line usually is, hour by hour on a weekday, estimated from turnstile entries.

    The MTA's live feeds say nothing of crowding, so this stands in: a station complex's entries in an hour count
    toward each line named in its brackets ("Grand Central-42 St (4,5,6,7,S)"), discounted by the square root of
    how many lines share them (riders spread over the lines, but a busy hub fills every one of them), each line's is
    averaged over its stations, and the busiest line-hour on the network is taken as `peak_pct` full. Weekends
    scale by the ratio of weekend to weekday rides. Shuttles ("S") are left out: the name doesn't say which.
    """
    per_line: dict[str, list[float]] = defaultdict(lambda: [0.0] * 24)
    stations: dict[str, int] = defaultdict(int)
    for s in riders.get("stations", []):
        m = re.search(r"\(([^)]*)\)\s*$", s.get("name", ""))
        lines = [t.strip() for t in (m.group(1).split(",") if m else []) if t.strip() and t.strip() != "S"]
        if not lines:
            continue
        for line in lines:
            stations[line] += 1
            for h, n in enumerate(s.get("hours", [])[:24]):
                per_line[line][h] += (n or 0) / len(lines) ** 0.5
    density = {line: [x / stations[line] for x in hours] for line, hours in per_line.items()}
    top = max((x for hours in density.values() for x in hours), default=0)
    days = riders.get("system", [])
    wk = [n for d, n in days if date.fromisoformat(d).weekday() < 5]
    we = [n for d, n in days if date.fromisoformat(d).weekday() >= 5]
    weekend = round((sum(we) / len(we)) / (sum(wk) / len(wk)), 3) if wk and we else 0.6
    return {
        "peak": peak_pct,
        "weekendFactor": weekend,
        "routes": {f"nyc:{line}": [round(peak_pct * x / top) if top else 0 for x in hours] for line, hours in sorted(density.items())},
    }


def month_hours(m: str) -> int:
    """Hours in a month: "2026-11" -> 720."""
    y, mo = int(m[:4]), int(m[5:7])
    return (date(y + mo // 12, mo % 12 + 1, 1) - date(y, mo, 1)).days * 24


def build_waits(journey_rows: list[dict], wait_rows: list[dict], months: int = 13) -> dict:
    """Waiting on each line over the last months: [month, extra minutes on the platform beyond the timetable
    (every rider, peak and off-peak), share of trains spaced as planned (every day of the week)], null where unknown.

    The minutes are the MTA's "additional platform time". The share is its wait assessment: a gap between two trains
    passes when it is no more than a quarter longer than the timetable's."""
    minutes = {(line, m["month"]): m["platform"] for line, v in build_lines([], journey_rows).items() for m in v["months"] if "platform" in m}
    met: dict[tuple, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for r in wait_rows:
        ok, sched = num(r.get("num_timepoints_passing_wait_assessment")), num(r.get("num_sched_timepoints"))
        m, line = month_of(r.get("month", "")), r.get("line", "")
        if ok is None or not sched or not m or not line:
            continue
        a = met[(SAME_LINE.get(line, line), m)]
        a[0] += ok
        a[1] += sched
    # Months as far as the minutes reach: the ranking is by them.
    span = sorted({m for _, m in minutes})[-months:]
    lines = {}
    for line in sorted({k for k, _ in minutes}):
        rows = []
        for m in span:
            share = met.get((line, m))
            if (line, m) in minutes or share:
                rows.append([m, minutes.get((line, m)), round(share[0] / share[1], 3) if share else None])
        if rows:
            lines[line] = {"routes": routes_for(line), "months": rows}
    return {"month": span[-1] if span else None, "lines": lines}


def elevator_places(equipment: list[dict], network: dict) -> dict[str, tuple[str, str]]:
    """Each elevator's station in the network and what it joins, the stops read as elevatorStations in
    src/lib/gtfsrt.ts reads them: "EL293" -> ("nyc:L06", "Street to Brooklyn-bound platform"). One serving a
    whole complex goes to the station of the complex the list names it by, or the first."""
    stations, parent = network["stations"], network["childToParent"]
    plain = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())  # noqa: E731
    out = {}
    for e in equipment:
        if e.get("equipmenttype") != "EL" or not e.get("equipmentno"):
            continue
        ids = [f"nyc:{s}" for s in re.split(r"[^A-Za-z0-9]+", e.get("elevatorsgtfsstopid") or "") if s]
        at = [s for s in (parent.get(i, i) for i in ids) if s in stations]
        if at:
            what = re.sub(r"\s+", " ", (e.get("shortdescription") or "").replace("-to-", " to ")).strip().rstrip(".")
            named = [s for s in at if plain(stations[s].get("name")) == plain(e.get("station"))]
            out[e["equipmentno"]] = ((named or at)[0], what)
    return out


def build_elevators(rows: list[dict], places: dict[str, tuple[str, str]], months: int = 12, keep: int = 25) -> dict:
    """The elevators out longest: for each, hours out of service in each of the last months, and its outages.

    The MTA leaves an elevator's capital work (replacing it) out of its hours, so that time isn't counted as out:
    `works` gives it apart. Kept: the longest out over the whole window, and in its last month."""
    span = sorted({month_of(r.get("month", "")) for r in rows if r.get("month")})[-months:]
    by: dict[str, dict[str, dict]] = defaultdict(dict)
    for r in rows:
        m = month_of(r.get("month", ""))
        if r.get("equipment_type") == "Elevator" and m in span and r.get("equipment_code") in places:
            by[r["equipment_code"]][m] = r
    lifts = []
    for code, got in by.items():
        out, works, outages = [], [], []
        opened = min(got)
        for m in span:
            r = got.get(m, {})
            total, up = num(r.get("_24_hour_total_hours")), num(r.get("_24_hour_hours_available"))
            if total is None or up is None:
                out.append(None)
                works.append(0)
                outages.append(0)
                continue
            out.append(round(max(0.0, total - up)))
            # A new elevator's first month falls short because it hadn't opened yet, not because it was shut.
            new = m == opened and m != span[0]
            works.append(0 if new else round(max(0.0, month_hours(m) - total)))
            outages.append(int(num(r.get("total_outages")) or 0))
        station, what = places[code]
        lifts.append({"id": code, "station": station, "what": what, "out": out, "works": works, "outages": outages})
    longest = sorted(lifts, key=lambda x: (-sum(h or 0 for h in x["out"]), x["id"]))
    lately = sorted(lifts, key=lambda x: (-(x["out"][-1] or 0), x["id"]))
    chosen = {x["id"] for x in longest[:keep]} | {x["id"] for x in lately[:keep]}
    return {"months": span, "hours": [month_hours(m) for m in span], "machines": len(lifts), "elevators": [x for x in longest if x["id"] in chosen]}


# ---------------------------------------------------------------- fetching


def query(dataset: str, params: dict, page: int = 50000) -> list[dict]:
    """All rows of a query, page by page."""
    rows: list[dict] = []
    offset = 0
    while True:
        p = {**params, "$limit": str(page), "$offset": str(offset)}
        url = PORTAL + dataset + ".json?" + urllib.parse.urlencode(p)
        for attempt in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=300) as res:
                    batch = json.load(res)
                break
            except Exception as err:  # noqa: BLE001 - the portal is sometimes slow; try again, then give up
                if attempt == 3:
                    raise
                print(f"  retrying {dataset}: {err}", flush=True)
                time.sleep(10 * (attempt + 1))
        rows += batch
        if len(batch) < page:
            return rows
        offset += page


def gather_riders(ask, start: date, days: int, step: int = 4) -> tuple[list[dict], list[dict], list[dict]]:
    """The ridership of `days` days from `start`, for build_riders: by day, by station, and by station and weekday
    hour. The portal can't add up three months of it in one query, so it is asked a few days at a time (few enough
    that every station's hours fit one page) and added up here."""
    by_day: dict[str, float] = {}
    by_station: dict[str, float] = {}
    by_hour: dict[tuple[str, int], float] = {}
    places: dict[str, dict] = {}
    spans = []
    for i in range(0, days, step):
        first, after = start + timedelta(days=i), start + timedelta(days=min(i + step, days))
        spans.append(f"transit_timestamp >= '{first}T00:00:00' AND transit_timestamp < '{after}T00:00:00'")
    for span in spans:
        for r in ask(RIDERS, {"$select": "station_complex_id, transit_timestamp as t, sum(ridership) as riders", "$where": span, "$group": "station_complex_id, t", "$order": "station_complex_id, t"}):
            code, day, n = r["station_complex_id"], r["t"][:10], num(r.get("riders")) or 0
            by_day[day] = by_day.get(day, 0) + n
            by_station[code] = by_station.get(code, 0) + n
            if date.fromisoformat(day).weekday() < 5:
                k = (code, int(r["t"][11:13]))
                by_hour[k] = by_hour.get(k, 0) + n
    # Names and places, from both ends of it: a station can close for works, or open, in between.
    for span in dict.fromkeys((spans[0], spans[-1])):
        for r in ask(RIDERS, {"$select": "station_complex_id, station_complex, borough, avg(latitude) as lat, avg(longitude) as lon", "$where": span, "$group": "station_complex_id, station_complex, borough"}):
            places[r["station_complex_id"]] = r
    return (
        [{"day": d, "riders": n} for d, n in sorted(by_day.items())],
        [{**places[c], "riders": n} for c, n in by_station.items() if c in places],
        [{"station_complex_id": c, "hour": h, "riders": n} for (c, h), n in by_hour.items()],
    )


def fetch_json(url: str):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=120) as res:
        return json.load(res)


def months_back(m: str, n: int) -> str:
    """The first day of the month n before: ("2026-11", 1) -> "2026-10-01"."""
    at = int(m[:4]) * 12 + int(m[5:7]) - 1 - n
    return f"{at // 12}-{at % 12 + 1:02d}-01"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", type=Path, default=Path("static/data/cities/nyc/history"))
    ap.add_argument("--network", type=Path, default=Path("static/data/cities/nyc/network.json"), help="the game's network, for the elevators' stations")
    ap.add_argument("--days", type=int, default=90, help="days of ridership to summarise")
    a = ap.parse_args(argv)
    a.out.mkdir(parents=True, exist_ok=True)

    def save(name: str, data) -> None:
        (a.out / name).write_text(json.dumps(data, separators=(",", ":")))

    def keep(name: str):
        try:
            return json.loads((a.out / name).read_text())
        except Exception:  # noqa: BLE001 - no earlier file
            return None

    # Each part is written as soon as it's built, and a part the portal fails on keeps last night's file,
    # so one slow query (the riders, over millions of rows) can't cost the others.
    lines = runtimes = riders = waits = elevators = None
    since_month = "2019-01-01T00:00:00"
    try:
        print("Timekeeping and waits", flush=True)
        otp = query(OTP, {"$where": f"month >= '{since_month}'"})
        journey = query(JOURNEY, {"$where": f"month >= '{since_month}'"})
        # The on-time file is thin from 2020 to 2022; terminal delays over scheduled trips fill it.
        try:
            delays = query(DELAYED, {"$select": "month, line, day_type, sum(delays) as delays", "$group": "month, line, day_type"})
            sched = query(LATE45, {"$select": "month, line, day_type, scheduled_trips"})
            n, med, worst = check_derived(otp, delays, sched)
            print(f"  derived on-time share vs published, {n} line-months: median {med} points apart, at most {worst}", flush=True)
            if not n or med > 1.5:
                print("::warning::derived on-time shares don't match the published ones; leaving the gap", flush=True)
                delays = sched = []
        except Exception as err:  # noqa: BLE001
            print(f"::warning::no delay counts for the gap years: {err}", flush=True)
            delays = sched = []
        lines = build_lines(otp, journey, delays, sched)
        save("lines.json", lines)
    except Exception as err:  # noqa: BLE001
        print(f"::warning::timekeeping not refreshed: {err}", flush=True)
        lines = keep("lines.json")

    try:
        print("Trip times", flush=True)
        latest = query(RUNTIMES, {"$select": "max(month) as m"})[0]["m"]
        runtimes = build_runtimes(query(RUNTIMES, {"$where": f"month = '{latest}' AND schedule_day_type = 'Weekday'"}))
        save("runtimes.json", runtimes)
    except Exception as err:  # noqa: BLE001
        print(f"::warning::trip times not refreshed: {err}", flush=True)
        runtimes = keep("runtimes.json")

    try:
        print("Waits", flush=True)
        last = month_of(query(WAITS, {"$select": "max(month) as m"})[0]["m"])
        since = {"$where": f"month >= '{months_back(last, 13)}T00:00:00'"}
        waits = build_waits(query(JOURNEY, since), query(WAITS, since))
        if not waits["lines"]:
            raise ValueError("no waits in the last year's records")
        save("waits.json", waits)
    except Exception as err:  # noqa: BLE001
        print(f"::warning::waits not refreshed: {err}", flush=True)
        waits = keep("waits.json")

    try:
        print("Elevators", flush=True)
        last = month_of(query(ELEVATORS, {"$select": "max(month) as m"})[0]["m"])
        rows = query(ELEVATORS, {"$where": f"month >= '{months_back(last, 11)}T00:00:00' AND equipment_type = 'Elevator'"})
        elevators = build_elevators(rows, elevator_places(fetch_json(EQUIPMENT_URL), json.loads(a.network.read_text())))
        if not elevators["elevators"]:
            raise ValueError("no elevator on the MTA's list matches a station")
        save("elevators.json", elevators)
    except Exception as err:  # noqa: BLE001
        print(f"::warning::elevators not refreshed: {err}", flush=True)
        elevators = keep("elevators.json")

    try:
        print("Riders", flush=True)
        last = query(RIDERS, {"$select": "max(transit_timestamp) as t"})[0]["t"][:10]
        end = date.fromisoformat(last)
        start = end - timedelta(days=a.days - 1)
        daily, stations, hourly = gather_riders(query, start, a.days)
        weekdays = sum(1 for i in range(a.days) if (start + timedelta(days=i)).weekday() < 5)
        riders = build_riders(daily, stations, hourly, weekdays)
        save("riders.json", riders)
    except Exception as err:  # noqa: BLE001
        print(f"::warning::riders not refreshed: {err}", flush=True)
        riders = keep("riders.json")

    # Crowding comes from whichever riders file there is, fresh or last night's.
    if riders and riders.get("stations"):
        save("crowding.json", build_crowding(riders))

    names = [n for n in ("lines.json", "runtimes.json", "riders.json", "crowding.json", "waits.json", "elevators.json") if (a.out / n).exists()]
    manifest = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "MTA, via data.ny.gov",
        "lines": len(lines or {}),
        "runtimesMonth": (runtimes or {}).get("month"),
        "waitsMonth": (waits or {}).get("month"),
        "elevatorsMonth": ((elevators or {}).get("months") or [None])[-1],
        "riders": {"from": (riders or {}).get("from"), "to": (riders or {}).get("to"), "stations": len((riders or {}).get("stations", []))},
        "files": {n: (a.out / n).stat().st_size for n in names},
    }
    (a.out / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    print(json.dumps(manifest), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
