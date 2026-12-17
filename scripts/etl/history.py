"""Pure transformations from MBTA LAMP data to the Almanac's small JSON files.

Input schemas (confirmed against mbta/lamp: Data_Dictionary.md and
src/lamp_py/performance_manager/flat_file.py, alerts.py):

Subway performance (one row per trip-stop pair per service date), columns used:
  service_date int64 YYYYMMDD, trunk_route_id str, direction_id bool, trip_id str,
  stop_sequence int16, parent_station str (the parent stop id, e.g. "place-pktrm";
  the dictionary calls it a stop name, but the code joins it to stops.parent_station),
  move_timestamp int64 (POSIX s), stop_timestamp int64 (POSIX s),
  headway_trunk_seconds int64, scheduled_headway_trunk int64.

LAMP_RT_ALERTS (one row per informed entity per active period), columns used:
  id, effect, last_modified_timestamp, closed_timestamp,
  "active_period.start_timestamp", "active_period.end_timestamp",
  "informed_entity.stop_id", "informed_entity.facility_id".
"""

from __future__ import annotations

from datetime import date

import polars as pl

TZ = "America/New_York"
SUBWAY_COLUMNS = [
    "service_date",
    "trunk_route_id",
    "direction_id",
    "trip_id",
    "stop_sequence",
    "parent_station",
    "move_timestamp",
    "stop_timestamp",
    "headway_trunk_seconds",
    "scheduled_headway_trunk",
]
# Read when the daily files carry them; the network summary uses them for the fleet.
OPTIONAL_COLUMNS = ["vehicle_label", "vehicle_consist"]
MIN_SAMPLES = 5


def _local(col: str) -> pl.Expr:
    return pl.from_epoch(pl.col(col), time_unit="s").dt.replace_time_zone("UTC").dt.convert_time_zone(TZ)


def _local_hour(col: str) -> pl.Expr:
    return _local(col).dt.hour()


def prepare(df: pl.DataFrame) -> pl.DataFrame:
    """Normalise types and add date, weekend flag, direction (0/1), local hour and weekday of arrival."""
    df = df.select([c for c in SUBWAY_COLUMNS + OPTIONAL_COLUMNS if c in df.columns])
    missing = set(SUBWAY_COLUMNS) - set(df.columns)
    if missing:
        raise ValueError(f"subway file is missing columns: {sorted(missing)}")
    return df.with_columns(
        pl.col("direction_id").cast(pl.Int8).alias("dir"),
        pl.col("service_date").cast(pl.Utf8).str.strptime(pl.Date, "%Y%m%d").alias("date"),
    ).with_columns(
        (pl.col("date").dt.weekday() >= 6).alias("weekend"),  # ISO: Sat=6, Sun=7
        _local_hour("stop_timestamp").alias("hour"),
        # Clock weekday of the arrival, Monday = 0, for the hour-of-week grid.
        (_local("stop_timestamp").dt.weekday() - 1).cast(pl.Int8).alias("dow"),
    )


def _pcts(col: str, qs=(0.1, 0.5, 0.9)) -> list[pl.Expr]:
    names = {0.1: "p10", 0.5: "p50", 0.9: "p90"}
    return [pl.col(col).quantile(q, interpolation="nearest").alias(names[q]) for q in qs]


def _segment_rows(df: pl.DataFrame) -> pl.DataFrame:
    """One row per consecutive pair of stations on a trip: arrival-to-arrival seconds and the hour it began."""
    return (
        df.filter(pl.col("stop_timestamp").is_not_null())
        .sort(["service_date", "trip_id", "stop_sequence"])
        .with_columns(
            pl.col("parent_station").shift(1).over(["service_date", "trip_id"]).alias("from"),
            pl.col("stop_timestamp").shift(1).over(["service_date", "trip_id"]).alias("from_ts"),
            # 1 when the stretch starts at the trip's first stop, where the time includes the layover.
            pl.int_range(pl.len()).over(["service_date", "trip_id"]).alias("seg_idx"),
        )
        .filter(pl.col("from").is_not_null() & (pl.col("from") != pl.col("parent_station")))
        .with_columns(
            (pl.col("stop_timestamp") - pl.col("from_ts")).alias("secs"),
            _local_hour("from_ts").alias("seg_hour"),
        )
        .filter((pl.col("secs") > 0) & (pl.col("secs") < 1800))
    )


def segment_times(df: pl.DataFrame) -> pl.DataFrame:
    """Arrival-to-arrival seconds between consecutive stations of a trip, by hour of the first arrival."""
    seg = _segment_rows(df)
    return (
        seg.group_by(["trunk_route_id", "dir", "from", "parent_station", "seg_hour"])
        .agg(*_pcts("secs"), pl.len().alias("n"))
        .filter(pl.col("n") >= MIN_SAMPLES)
        .rename({"parent_station": "to", "seg_hour": "hour"})
        .sort(["trunk_route_id", "dir", "from", "to", "hour"])
    )


def station_waits(df: pl.DataFrame) -> pl.DataFrame:
    """Median and p90 of the gap between trains leaving a station, by line, direction, day type and hour."""
    return (
        df.filter(pl.col("headway_trunk_seconds").is_not_null() & (pl.col("headway_trunk_seconds") > 0))
        .filter(pl.col("headway_trunk_seconds") < 3 * 3600)
        .group_by(["parent_station", "trunk_route_id", "dir", "weekend", "hour"])
        .agg(*_pcts("headway_trunk_seconds", (0.5, 0.9)), pl.len().alias("n"))
        .filter(pl.col("n") >= MIN_SAMPLES)
        .sort(["parent_station", "trunk_route_id", "dir", "weekend", "hour"])
    )


def trip_durations(df: pl.DataFrame) -> pl.DataFrame:
    """End-to-end seconds per trip: departure from the first station (move toward the second stop)
    to arrival at the last. Only trips between each line's most common terminal pair are kept."""
    trips = (
        df.sort(["service_date", "trip_id", "stop_sequence"])
        .group_by(["service_date", "date", "trip_id", "trunk_route_id", "dir"], maintain_order=True)
        .agg(
            pl.col("parent_station").first().alias("first"),
            pl.col("parent_station").last().alias("last"),
            pl.col("move_timestamp").get(1, null_on_oob=True).alias("dep"),
            pl.col("stop_timestamp").last().alias("arr"),
            pl.len().alias("stops"),
        )
        .filter(pl.col("stops") >= 3)
        .with_columns((pl.col("arr") - pl.col("dep")).alias("secs"))
        .filter((pl.col("secs") > 120) & (pl.col("secs") < 3 * 3600))
    )
    modal = (
        trips.group_by(["trunk_route_id", "dir", "first", "last"])
        .agg(pl.len().alias("count"))
        .sort(["trunk_route_id", "dir", "count", "first", "last"], descending=[False, False, True, False, False])
        .group_by(["trunk_route_id", "dir"], maintain_order=True)
        .first()
        .select(["trunk_route_id", "dir", "first", "last"])
    )
    return trips.join(modal, on=["trunk_route_id", "dir", "first", "last"], how="inner")


def line_daily(df: pl.DataFrame) -> tuple[pl.DataFrame, pl.DataFrame]:
    """Per line, direction and date: median and p90 end-to-end time; per line and date: regularity
    (share of departures no more than 1.5 times the scheduled gap)."""
    trips = trip_durations(df)
    daily = (
        trips.group_by(["trunk_route_id", "dir", "first", "last", "date"])
        .agg(*_pcts("secs", (0.5, 0.9)), pl.len().alias("n"))
        .sort(["trunk_route_id", "dir", "date"])
    )
    reg = (
        df.filter(
            pl.col("headway_trunk_seconds").is_not_null()
            & pl.col("scheduled_headway_trunk").is_not_null()
            & (pl.col("scheduled_headway_trunk") > 0)
        )
        .group_by(["trunk_route_id", "date"])
        .agg(
            (pl.col("headway_trunk_seconds") <= 1.5 * pl.col("scheduled_headway_trunk")).mean().alias("regularity"),
            pl.len().alias("n"),
        )
        .sort(["trunk_route_id", "date"])
    )
    return daily, reg


# ---------- the whole network ----------

# Minimum samples before a cell, station or stretch of track is ranked.
MIN_CELL = 40  # hour-of-week cell
MIN_STATION = 300  # departures for a station reliability ranking
MIN_PEAK = 60  # rush-hour departures for the waits ranking
MIN_SEGMENT = 200  # runs over a stretch of track
PEAK_HOURS = (7, 8, 16, 17, 18)


def _on_schedule(df: pl.DataFrame) -> pl.DataFrame:
    """Departures that have both a measured and a scheduled gap, with an on-schedule flag
    (no later than one and a half times the planned gap, the same rule as the line table)."""
    return df.filter(
        pl.col("headway_trunk_seconds").is_not_null()
        & (pl.col("headway_trunk_seconds") > 0)
        & pl.col("scheduled_headway_trunk").is_not_null()
        & (pl.col("scheduled_headway_trunk") > 0)
    ).with_columns((pl.col("headway_trunk_seconds") <= 1.5 * pl.col("scheduled_headway_trunk")).alias("on"))


def _share(x) -> float | None:
    return None if x is None else round(float(x), 3)


def network_summary(df: pl.DataFrame) -> dict:
    """Everything the Almanac says about the network as a whole. Small enough to load in one go.

    {
      "totals": {"days", "trips", "stops", "stations", "trains", "cars"},       # trains/cars null without vehicle columns
      "days": [[date, trips, on_schedule_share or null], ...],                  # one row per service date
      "hours": [avg departures per day for hours 0..23],
      "week": [[share or null x 24] x 7],                                        # Monday first, by clock hour
      "busiest": [{"station", "per_day", "lines": [trunk...]}],                 # top 15
      "reliable": [{"station", "share", "n"}],  "unreliable": [...],             # top / bottom 10
      "peak_waits": [{"station", "line", "p50", "p90", "n"}],                   # longest typical rush-hour gaps, top 10
      "slow": [{"line", "dir", "from", "to", "fast", "typical", "slow", "lost_hours", "n"}],   # top 10 slow zones
      "lines": {trunk: {"trips", "stops", "trains", "cars", "top_train": {"label", "trips"} or null}}
    }
    """
    stops = df.filter(pl.col("stop_timestamp").is_not_null())
    n_days = max(1, df["date"].n_unique())
    trips_key = ["service_date", "trip_id"]

    # Day by day: trips run and the share of departures on schedule.
    day_trips = df.group_by("date").agg(pl.struct(trips_key).n_unique().alias("trips"))
    sched = _on_schedule(df)
    day_on = sched.group_by("date").agg(pl.col("on").mean().alias("share"))
    days = day_trips.join(day_on, on="date", how="left").sort("date")

    # Departures by hour of the day, averaged over the days in the window.
    hours = [0.0] * 24
    for h, n in stops.group_by("hour").agg(pl.len().alias("n")).iter_rows():
        if h is not None:
            hours[int(h)] = round(n / n_days, 1)

    # Hour of the week grid.
    week: list[list] = [[None] * 24 for _ in range(7)]
    cells = sched.group_by(["dow", "hour"]).agg(pl.col("on").mean().alias("share"), pl.len().alias("n"))
    for d, h, share, n in cells.iter_rows():
        if d is not None and h is not None and n >= MIN_CELL:
            week[int(d)][int(h)] = _share(share)

    # Stations: busiest, and how reliably trains leave them.
    per_station = (
        stops.group_by("parent_station")
        .agg(pl.len().alias("n"), pl.col("trunk_route_id").unique().sort().alias("lines"))
        .sort(["n", "parent_station"], descending=[True, False])
    )
    busiest = [
        {"station": st, "per_day": round(n / n_days, 1), "lines": list(ls)}
        for st, n, ls in per_station.head(15).iter_rows()
    ]
    rel = (
        sched.group_by("parent_station")
        .agg(pl.col("on").mean().alias("share"), pl.len().alias("n"))
        .filter(pl.col("n") >= MIN_STATION)
    )
    reliable = [
        {"station": st, "share": _share(sh), "n": n}
        for st, sh, n in rel.sort(["share", "n"], descending=[True, True]).head(10).iter_rows()
    ]
    unreliable = [
        {"station": st, "share": _share(sh), "n": n}
        for st, sh, n in rel.sort(["share", "n"], descending=[False, True]).head(10).iter_rows()
    ]

    # Longest typical gaps at weekday rush hour.
    peak = (
        df.filter(
            ~pl.col("weekend")
            & pl.col("hour").is_in(PEAK_HOURS)
            & pl.col("headway_trunk_seconds").is_not_null()
            & (pl.col("headway_trunk_seconds") > 0)
            & (pl.col("headway_trunk_seconds") < 3 * 3600)
        )
        .group_by(["parent_station", "trunk_route_id"])
        .agg(*_pcts("headway_trunk_seconds", (0.5, 0.9)), pl.len().alias("n"))
        .filter(pl.col("n") >= MIN_PEAK)
        .sort(["p50", "parent_station"], descending=[True, False])
        .head(10)
    )
    peak_waits = [
        {"station": st, "line": ln, "p50": int(p50), "p90": int(p90), "n": n}
        for st, ln, p50, p90, n in peak.select(["parent_station", "trunk_route_id", "p50", "p90", "n"]).iter_rows()
    ]

    # Slow zones: stretches where the typical run is furthest behind a good one, weighted by how often
    # trains run there, as hours lost across every run in the window.
    seg = (
        _segment_rows(df)
        .filter(pl.col("seg_idx") > 1)  # leaving a terminal includes the layover, not slow running
        .group_by(["trunk_route_id", "dir", "from", "parent_station"])
        .agg(*_pcts("secs"), pl.col("secs").mean().alias("mean"), pl.len().alias("n"))
        .filter(pl.col("n") >= MIN_SEGMENT)
        .with_columns(((pl.col("mean") - pl.col("p10")).clip(lower_bound=0) * pl.col("n") / 3600).alias("lost"))
        .sort(["lost", "from"], descending=[True, False])
        .head(10)
    )
    slow = [
        {
            "line": ln,
            "dir": int(d),
            "from": f,
            "to": t,
            "fast": int(p10),
            "typical": int(p50),
            "slow": int(p90),
            "lost_hours": round(float(lost), 1),
            "n": n,
        }
        for ln, d, f, t, p10, p50, p90, lost, n in seg.select(
            ["trunk_route_id", "dir", "from", "parent_station", "p10", "p50", "p90", "lost", "n"]
        ).iter_rows()
    ]

    # Lines and their fleet. A train is identified by its lead car's number; cars by the full consist.
    lines: dict[str, dict] = {}
    for (ln,), g in df.group_by(["trunk_route_id"], maintain_order=True):
        rec = {
            "trips": g.select(pl.struct(trips_key).n_unique()).item(),
            "stops": g.filter(pl.col("stop_timestamp").is_not_null()).height,
            "trains": None,
            "cars": None,
            "top_train": None,
        }
        if "vehicle_label" in g.columns:
            v = g.filter(pl.col("vehicle_label").is_not_null() & (pl.col("vehicle_label") != ""))
            if v.height:
                lead = v.with_columns(pl.col("vehicle_label").cast(pl.Utf8).str.split("-").list.first().alias("lead"))
                rec["trains"] = lead["lead"].n_unique()
                top = (
                    lead.group_by("lead")
                    .agg(pl.struct(trips_key).n_unique().alias("trips"))
                    .sort(["trips", "lead"], descending=[True, False])
                    .head(1)
                )
                if top.height:
                    rec["top_train"] = {"label": top["lead"][0], "trips": int(top["trips"][0])}
        if "vehicle_consist" in g.columns:
            cars = (
                g.filter(pl.col("vehicle_consist").is_not_null())
                .select(pl.col("vehicle_consist").cast(pl.Utf8).str.split("|").explode().str.strip_chars().alias("car"))
                .filter(pl.col("car") != "")
            )
            if cars.height:
                rec["cars"] = cars["car"].n_unique()
        lines[ln] = rec

    def total(key: str):
        vals = [r[key] for r in lines.values()]
        return None if any(v is None for v in vals) or not vals else sum(vals)

    return {
        "totals": {
            "days": n_days,
            "trips": df.select(pl.struct(trips_key).n_unique()).item(),
            "stops": stops.height,
            "stations": stops["parent_station"].n_unique(),
            "trains": total("trains"),
            "cars": total("cars"),
        },
        "days": [[str(d), int(t), _share(sh)] for d, t, sh in days.select(["date", "trips", "share"]).iter_rows()],
        "hours": hours,
        "week": week,
        "busiest": busiest,
        "reliable": reliable,
        "unreliable": unreliable,
        "peak_waits": peak_waits,
        "slow": slow,
        "lines": lines,
    }


# ---------- alerts ----------

def merge_intervals(intervals: list[tuple[int, int]]) -> list[tuple[int, int]]:
    out: list[list[int]] = []
    for s, e in sorted(intervals):
        if out and s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return [(s, e) for s, e in out]


def station_outage_intervals(alerts: pl.DataFrame, child_to_parent: dict[str, str], window_start: int, window_end: int) -> dict[str, dict]:
    """Per station: the elevator-out intervals clipped to [window_start, window_end], the alert ids and the facilities."""
    # The archive stores GTFS-realtime effects: elevator closures are ACCESSIBILITY_ISSUE with
    # effect_detail ELEVATOR_CLOSURE (confirmed from the archive's schema and values).
    cond = pl.col("effect") == "ELEVATOR_CLOSURE"
    if "effect_detail" in alerts.columns:
        cond = cond | (pl.col("effect_detail") == "ELEVATOR_CLOSURE")
    a = alerts.filter(cond)
    if a.height == 0:
        return {}
    # Keep the newest version of each alert's periods.
    seen_col = "seen_timestamp" if "seen_timestamp" in a.columns else "last_modified_timestamp"
    latest = a.group_by("id").agg(pl.col("last_modified_timestamp").max().alias("lm"), pl.col(seen_col).max().alias("seen"))
    a = a.join(latest, on="id").filter(pl.col("last_modified_timestamp") == pl.col("lm"))
    # An open-ended alert that is no longer in the newest part of the archive has ended: it was taken
    # down rather than closed. Only alerts still present at the end run to the window's end.
    newest = int(latest["seen"].max() or window_end)
    slack = 2 * 3600 if seen_col == "seen_timestamp" else 3 * 86400
    a = a.with_columns(
        pl.when(pl.col("seen") >= newest - slack).then(pl.lit(window_end)).otherwise(pl.col("seen")).alias("open_end")
    )
    a = a.with_columns(
        pl.coalesce(
            pl.col("active_period.end_timestamp"), pl.col("closed_timestamp"), pl.col("open_end")
        ).alias("end"),
        pl.col("active_period.start_timestamp").alias("start"),
    ).filter(pl.col("start").is_not_null())

    per_station: dict[str, dict] = {}
    for row in a.select(["id", "start", "end", "informed_entity.stop_id", "informed_entity.facility_id"]).iter_rows():
        alert_id, start, end, stop_id, facility = row
        if not stop_id:
            continue
        station = stop_id if stop_id.startswith("place-") else child_to_parent.get(stop_id, stop_id)
        if station.startswith("door-"):  # entrances are "door-<station>-<name>"; the station is "place-<station>"
            station = "place-" + station.split("-")[1]
        s, e = max(int(start), window_start), min(int(end), window_end)
        if e <= s:
            continue
        rec = per_station.setdefault(station, {"intervals": [], "alerts": set(), "facilities": set()})
        rec["intervals"].append((s, e))
        rec["alerts"].add(alert_id)
        if facility:
            rec["facilities"].add(facility)
    for rec in per_station.values():
        rec["intervals"] = merge_intervals(rec["intervals"])
    return per_station


def elevator_outages(
    alerts: pl.DataFrame, child_to_parent: dict[str, str], window_start: int, window_end: int
) -> list[dict]:
    """Hours each station had at least one elevator out, inside [window_start, window_end] (POSIX s)."""
    out = []
    for station, rec in station_outage_intervals(alerts, child_to_parent, window_start, window_end).items():
        hours = sum(e - s for s, e in rec["intervals"]) / 3600
        out.append(
            {
                "station": station,
                "hours": round(hours, 1),
                "outages": len(rec["alerts"]),
                "elevators": len(rec["facilities"]),
            }
        )
    out.sort(key=lambda r: (-r["hours"], r["station"]))
    return out


def month_bounds(month: str) -> tuple[int, int]:
    """POSIX seconds of the first and last instant of a calendar month in Boston."""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    y, m = (int(x) for x in month.split("-"))
    tz = ZoneInfo(TZ)
    start = datetime(y, m, 1, tzinfo=tz)
    end = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=tz)
    return int(start.timestamp()), int(end.timestamp())


def elevator_hours_by_month(alerts: pl.DataFrame, child_to_parent: dict[str, str], months: list[str], now: int) -> dict[str, dict]:
    """{month: {"hours": station-hours with an elevator out, "top": [station, hours] or None}} for each month asked."""
    if not months:
        return {}
    first, _ = month_bounds(min(months))
    _, last = month_bounds(max(months))
    per_station = station_outage_intervals(alerts, child_to_parent, first, min(last, now))
    # Months before the alerts archive begins have no record, which is not the same as no outages.
    starts = alerts["active_period.start_timestamp"].drop_nulls() if "active_period.start_timestamp" in alerts.columns else None
    archive_from = int(starts.min()) if starts is not None and starts.len() else now
    out: dict[str, dict] = {}
    for m in months:
        ms, me = month_bounds(m)
        me = min(me, now)
        if me <= archive_from:
            continue
        total, top = 0.0, None
        for station, rec in per_station.items():
            h = sum(max(0, min(e, me) - max(s, ms)) for s, e in rec["intervals"]) / 3600
            if h > 0:
                total += h
                if top is None or h > top[1]:
                    top = [station, round(h, 1)]
        out[m] = {"hours": round(total, 1), "top": top}
    return out


# ---------- month by month ----------
# A permanent record that only grows. Each service day is boiled down once to counts that add up
# (trips, departures on schedule, station departures, time lost per stretch of track), and folded
# into its month's state file. The months the page reads are written from those states.

STATE_VERSION = 1
KEEP_SEGMENTS = 80  # stretches of track kept per month (by time lost); the rest are noise for a top five


def day_aggregates(df: pl.DataFrame) -> dict[str, dict]:
    """{date: aggregate} for every service date in the frame. See month_add for the fields."""
    out: dict[str, dict] = {}
    for day in df.partition_by("date"):
        date = str(day["date"][0])
        stops = day.filter(pl.col("stop_timestamp").is_not_null())
        sched = _on_schedule(day)
        trips_key = ["service_date", "trip_id"]
        agg: dict = {
            "trips": day.select(pl.struct(trips_key).n_unique()).item(),
            "stops": stops.height,
            "on": int(sched["on"].sum() or 0),
            "sched": sched.height,
            "lines": {},
            "stations": {st: n for st, n in stops.group_by("parent_station").agg(pl.len().alias("n")).iter_rows() if st},
            "segments": {},
            "cars": {},
        }
        on_by_line = {
            t: (int(o or 0), n)
            for t, o, n in sched.group_by("trunk_route_id").agg(pl.col("on").sum().alias("o"), pl.len().alias("n")).iter_rows()
        }
        e2e = {t: m for t, m in trip_durations(day).group_by("trunk_route_id").agg(pl.col("secs").median().alias("m")).iter_rows()}
        for (t,), g in day.group_by(["trunk_route_id"], maintain_order=True):
            o, n = on_by_line.get(t, (0, 0))
            agg["lines"][t] = {
                "trips": g.select(pl.struct(trips_key).n_unique()).item(),
                "stops": g.filter(pl.col("stop_timestamp").is_not_null()).height,
                "on": o,
                "sched": n,
                "e2e": int(e2e[t]) if e2e.get(t) is not None else None,
            }
        seg = (
            _segment_rows(day)
            .filter(pl.col("seg_idx") > 1)  # leaving a terminal includes the layover
            .group_by(["trunk_route_id", "from", "parent_station"])
            .agg(pl.col("secs").quantile(0.1, interpolation="nearest").alias("p10"), pl.col("secs").mean().alias("mean"), pl.len().alias("n"))
        )
        for t, f, to, p10, mean, n in seg.iter_rows():
            if p10 is None or mean is None:
                continue
            agg["segments"][f"{t}|{f}|{to}"] = [round(max(0.0, (mean - p10) * n)), n]
        if "vehicle_consist" in day.columns:
            cars = (
                day.filter(pl.col("vehicle_consist").is_not_null())
                .select("trunk_route_id", pl.col("vehicle_consist").cast(pl.Utf8).str.split("|").alias("car"))
                .explode("car")
                .with_columns(pl.col("car").str.strip_chars())
                .filter(pl.col("car") != "")
                .unique()
            )
            for (t,), g in cars.group_by(["trunk_route_id"]):
                agg["cars"][t] = sorted(g["car"].to_list())
        out[date] = agg
    return out


def new_month_state(month: str) -> dict:
    return {"v": STATE_VERSION, "month": month, "dates": [], "trips": 0, "stops": 0, "on": 0, "sched": 0, "lines": {}, "stations": {}, "segments": {}, "cars": {}}


def month_add(state: dict, date: str, agg: dict) -> bool:
    """Fold one service day into its month's state. Days already counted are skipped, so re-running
    over the same days never double counts. Returns whether anything changed."""
    if date in state["dates"]:
        return False
    state["dates"] = sorted(state["dates"] + [date])
    for k in ("trips", "stops", "on", "sched"):
        state[k] += agg[k]
    for t, l in agg["lines"].items():
        rec = state["lines"].setdefault(t, {"trips": 0, "stops": 0, "on": 0, "sched": 0, "e2e": []})
        for k in ("trips", "stops", "on", "sched"):
            rec[k] += l[k]
        if l.get("e2e") is not None:
            rec["e2e"].append(l["e2e"])
    for st, n in agg["stations"].items():
        state["stations"][st] = state["stations"].get(st, 0) + n
    for k, (lost, n) in agg["segments"].items():
        cur = state["segments"].get(k, [0, 0])
        state["segments"][k] = [cur[0] + lost, cur[1] + n]
    for t, cars in agg.get("cars", {}).items():
        state["cars"][t] = sorted(set(state["cars"].get(t, [])) | set(cars))
    return True


def month_trim(state: dict) -> dict:
    """Keep the state file small: only the stretches of track that lost the most time."""
    top = sorted(state["segments"].items(), key=lambda kv: (-kv[1][0], kv[0]))[:KEEP_SEGMENTS]
    state["segments"] = dict(top)
    return state


def month_record(state: dict, elevators: dict | None = None) -> dict:
    """The month as the page reads it."""
    import calendar

    y, m = (int(x) for x in state["month"].split("-"))
    days = len(state["dates"])
    full = calendar.monthrange(y, m)[1]
    share = lambda on, n: None if not n else round(on / n, 3)  # noqa: E731
    lines = {}
    for t, l in sorted(state["lines"].items()):
        e2e = sorted(l["e2e"])
        lines[t] = {
            "trips": l["trips"],
            "share": share(l["on"], l["sched"]),
            "e2e": e2e[len(e2e) // 2] if e2e else None,
            "cars": len(state["cars"][t]) if t in state["cars"] else None,
        }
    busiest = sorted(state["stations"].items(), key=lambda kv: (-kv[1], kv[0]))[:5]
    slow = sorted(state["segments"].items(), key=lambda kv: (-kv[1][0], kv[0]))[:5]
    rec = {
        "month": state["month"],
        "days": days,
        "partial": days < full,
        "trips": state["trips"],
        "stops": state["stops"],
        "share": share(state["on"], state["sched"]),
        "cars": sum(len(c) for c in state["cars"].values()) if state["cars"] else None,
        "lines": lines,
        "busiest": [[st, round(n / max(1, days), 1)] for st, n in busiest],
        "slow": [k.split("|") + [round(v[0] / 3600, 1)] for k, v in slow],
        "elevator_hours": elevators["hours"] if elevators else None,
        "elevator_top": elevators["top"] if elevators else None,
    }
    return rec


def months_json(states: list[dict], elevators: dict[str, dict], archive_start: str | None) -> dict:
    months = [month_record(s, elevators.get(s["month"])) for s in sorted(states, key=lambda s: s["month"]) if s["dates"]]
    return {"version": 1, "archive_start": archive_start, "months": months}


# ---------- JSON shaping ----------

def segments_json(seg: pl.DataFrame) -> dict[str, dict]:
    """{trunk: {"0": {"from>to": [[p10,p50,p90] or null for hours 0..23]}}}"""
    out: dict[str, dict] = {}
    for (trunk, d, f, t), g in seg.group_by(["trunk_route_id", "dir", "from", "to"], maintain_order=True):
        hours: list = [None] * 24
        for h, p10, p50, p90 in g.select(["hour", "p10", "p50", "p90"]).iter_rows():
            if h is None or None in (p10, p50, p90):
                continue
            hours[int(h)] = [int(p10), int(p50), int(p90)]
        out.setdefault(trunk, {}).setdefault(str(d), {})[f"{f}>{t}"] = hours
    return out


def waits_json(w: pl.DataFrame) -> dict[str, dict]:
    """{trunk: {station: {"0": {"wd": [[p50,p90] or null x24], "we": [...]}}}}"""
    out: dict[str, dict] = {}
    for (station, trunk, d, weekend), g in w.group_by(
        ["parent_station", "trunk_route_id", "dir", "weekend"], maintain_order=True
    ):
        hours: list = [None] * 24
        for h, p50, p90 in g.select(["hour", "p50", "p90"]).iter_rows():
            if h is None or p50 is None or p90 is None:
                continue  # no departures measured in that hour
            hours[int(h)] = [int(p50), int(p90)]
        key = "we" if weekend else "wd"
        out.setdefault(trunk, {}).setdefault(station, {}).setdefault(str(d), {})[key] = hours
    return out


def lines_json(daily: pl.DataFrame, reg: pl.DataFrame) -> dict[str, dict]:
    """{trunk: {"dirs": {"0": {"from","to","days": [[date,p50,p90]]}}, "regularity": [[date, share]]}}"""
    out: dict[str, dict] = {}
    for (trunk, d, f, t), g in daily.group_by(["trunk_route_id", "dir", "first", "last"], maintain_order=True):
        days = [
            [str(dt), int(p50), int(p90)]
            for dt, p50, p90 in g.select(["date", "p50", "p90"]).iter_rows()
            if p50 is not None and p90 is not None
        ]
        out.setdefault(trunk, {"dirs": {}, "regularity": []})["dirs"][str(d)] = {"from": f, "to": t, "days": days}
    for (trunk,), g in reg.group_by(["trunk_route_id"], maintain_order=True):
        rows = [[str(dt), round(float(r), 3)] for dt, r in g.select(["date", "regularity"]).iter_rows() if r is not None]
        out.setdefault(trunk, {"dirs": {}, "regularity": []})["regularity"] = rows
    return out


def coverage(dates: list[date]) -> dict:
    ds = sorted(dates)
    return {"first": str(ds[0]) if ds else None, "last": str(ds[-1]) if ds else None, "days": len(ds)}
