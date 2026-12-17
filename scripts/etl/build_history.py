"""Build the Almanac's history files from MBTA LAMP data, plus the map's water layer.

    python scripts/etl/build_history.py --days 90 --out static/data

Sources (https://performancedata.mbta.com):
  index     lamp/subway-on-time-performance-v1/index.csv  (columns include service_date, file_url)
  daily     lamp/subway-on-time-performance-v1/YYYY-MM-DD-subway-on-time-performance-v1.parquet
  alerts    lamp/tableau/alerts/LAMP_RT_ALERTS.parquet
  stops     lamp/tableau/rail/LAMP_static_stops.parquet  (stop_id -> parent_station)
"""

from __future__ import annotations

import argparse
import io
import json
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import polars as pl
import requests

sys.path.insert(0, str(Path(__file__).parent))
import history as H  # noqa: E402
import water as W  # noqa: E402

BASE = "https://performancedata.mbta.com/lamp"
INDEX = f"{BASE}/subway-on-time-performance-v1/index.csv"
DAILY = BASE + "/subway-on-time-performance-v1/{d}-subway-on-time-performance-v1.parquet"
ALERTS = f"{BASE}/tableau/alerts/LAMP_RT_ALERTS.parquet"
STOPS = f"{BASE}/tableau/rail/LAMP_static_stops.parquet"
UA = {"User-Agent": "boston-express-etl (+https://github.com/jackhale98/boston-express)"}


def log(msg: str) -> None:
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}", flush=True)


def get(url: str, retries: int = 3, timeout: int = 300) -> bytes | None:
    for attempt in range(retries):
        try:
            r = requests.get(url, headers=UA, timeout=timeout)
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.content
        except requests.RequestException as e:
            log(f"  retry {attempt + 1} for {url}: {e}")
            time.sleep(5 * (attempt + 1))
    return None


_INDEX: list[tuple[date, str]] | None = None


def index_rows() -> list[tuple[date, str]] | None:
    """Every service date the archive publishes, newest first, or None if the index can't be read."""
    global _INDEX
    if _INDEX is not None:
        return _INDEX
    raw = get(INDEX)
    if not raw:
        return None
    idx = pl.read_csv(io.BytesIO(raw))
    if not {"service_date", "file_url"} <= set(idx.columns):
        log(f"index.csv has unexpected columns {idx.columns}; constructing URLs instead")
        return None
    rows = (
        idx.with_columns(pl.col("service_date").cast(pl.Utf8).str.slice(0, 10).str.strptime(pl.Date, "%Y-%m-%d", strict=False))
        .drop_nulls("service_date")
        .unique("service_date", keep="first")
        .sort("service_date", descending=True)
    )
    _INDEX = [(d, u) for d, u in rows.select(["service_date", "file_url"]).iter_rows()]
    return _INDEX


def running_service_day() -> date:
    """The MBTA's service day in progress: Boston time, with the small hours counted to the day before."""
    from zoneinfo import ZoneInfo

    return (datetime.now(ZoneInfo("America/New_York")) - timedelta(hours=3)).date()


def daily_urls(days: int) -> list[tuple[date, str]]:
    """Newest `days` service dates from the published index, falling back to URL construction."""
    rows = index_rows()
    if rows is not None:
        # The index lists the service day still running, part-published: leave it until it's over.
        return [(d, u) for d, u in rows if d < running_service_day()][:days]
    today = datetime.now(timezone.utc).date()
    return [(today - timedelta(days=i), DAILY.format(d=(today - timedelta(days=i)).isoformat())) for i in range(1, days + 1)]


def load_subway(days: int, cache: Path) -> pl.DataFrame:
    cache.mkdir(parents=True, exist_ok=True)
    frames = []
    for d, url in daily_urls(days):
        path = cache / f"{d}.parquet"
        if not path.exists():
            data = get(url)
            if not data:
                log(f"  skip {d}: not published")
                continue
            path.write_bytes(data)
        try:
            have = set(pl.read_parquet_schema(path))
            if not frames:
                log(f"  daily file columns: {sorted(have)}")
            cols = H.SUBWAY_COLUMNS + [c for c in H.OPTIONAL_COLUMNS if c in have]
            df = pl.read_parquet(path, columns=cols)
            frames.append(H.prepare(df))
            log(f"  {d}: {df.height} rows")
        except Exception as e:  # a bad day should not sink the run
            log(f"  skip {d}: {e}")
    if not frames:
        raise SystemExit("No subway performance files could be read.")
    return pl.concat(frames, how="diagonal_relaxed")  # optional columns may come and go by day


def load_child_to_parent() -> dict[str, str]:
    raw = get(STOPS)
    if not raw:
        log("  stops table unavailable; elevator outages keyed by raw stop id")
        return {}
    df = pl.read_parquet(io.BytesIO(raw), columns=["stop_id", "parent_station", "static_version_key"])
    latest = df["static_version_key"].max()
    df = df.filter((pl.col("static_version_key") == latest) & pl.col("parent_station").is_not_null())
    return dict(df.select(["stop_id", "parent_station"]).iter_rows())


ALERT_COLUMNS = [
    "id",
    "effect",
    "effect_detail",
    "last_modified_timestamp",
    "closed_timestamp",
    "active_period.start_timestamp",
    "active_period.end_timestamp",
    "informed_entity.stop_id",
    "informed_entity.facility_id",
]


# When the archive says when each row was observed, an alert that stops appearing has ended even
# if it was never marked closed. The column name isn't documented, so take whichever exists.
SEEN_COLUMNS = ("feed_timestamp", "header_timestamp", "header.timestamp", "timestamp", "snapshot_timestamp")


def alert_columns(lf: pl.LazyFrame) -> list:
    names = set(lf.collect_schema().names())
    seen = next((c for c in SEEN_COLUMNS if c in names), None)
    log(f"  alerts archive observation column: {seen or 'none'}")
    cols = [c for c in ALERT_COLUMNS if c in names]
    return cols + ([pl.col(seen).alias("seen_timestamp")] if seen else [])


def load_elevator_alerts(window_start: int, cache: Path) -> pl.DataFrame:
    """Scan the (large) alerts archive lazily so only matching row groups are fetched; fall back to
    downloading the whole file if the remote scan is not supported."""
    filt = ((pl.col("effect_detail") == "ELEVATOR_CLOSURE") | (pl.col("effect") == "ELEVATOR_CLOSURE")) & (
        pl.col("active_period.end_timestamp").is_null() | (pl.col("active_period.end_timestamp") >= window_start)
    )
    try:
        lf = pl.scan_parquet(ALERTS)
        return lf.select(alert_columns(lf)).filter(filt).collect()
    except Exception as e:
        log(f"  remote scan failed ({e}); downloading the alerts archive")
    path = cache / "alerts.parquet"
    if not path.exists():
        data = get(ALERTS, timeout=900)
        if not data:
            raise RuntimeError("alerts archive unavailable")
        path.write_bytes(data)
    lf = pl.scan_parquet(path)
    try:
        # Diagnostics while the archive's encoding is being confirmed against real data.
        log(f"  archive schema: {dict(lf.collect_schema())}")
        effects = lf.select(pl.col("effect").value_counts(sort=True)).head(12).collect()
        log(f"  effects: {effects.to_series().to_list()}")
        details = (
            lf.filter(pl.col("effect") == "ACCESSIBILITY_ISSUE")
            .select(pl.col("effect_detail").value_counts(sort=True))
            .head(12)
            .collect()
        )
        log(f"  accessibility details: {details.to_series().to_list()}")
    except Exception as e:  # diagnostics must never break the build
        log(f"  could not describe the archive: {e}")
    out = lf.select(alert_columns(lf)).filter(filt).collect()
    log(f"  elevator rows in window: {out.height}")
    return out


# ---------- the month-by-month record ----------
# Month states live outside static/ (the page never loads them): data/almanac-state/YYYY-MM.json,
# plus meta.json noting where the archive begins once the backfill reaches it.


def load_states(state_dir: Path) -> dict[str, dict]:
    states: dict[str, dict] = {}
    for f in sorted(state_dir.glob("[0-9][0-9][0-9][0-9]-[0-9][0-9].json")):
        try:
            st = json.loads(f.read_text())
        except ValueError:
            log(f"  unreadable month state {f.name}; starting it again")
            continue
        if st.get("v") != H.STATE_VERSION:
            log(f"  month state {f.name} is from an older version; starting it again")
            continue
        states[st["month"]] = st
    return states


def fold_days(states: dict[str, dict], aggs: dict[str, dict]) -> int:
    added = 0
    for d, agg in sorted(aggs.items()):
        m = d[:7]
        st = states.setdefault(m, H.new_month_state(m))
        added += H.month_add(st, d, agg)
    return added


def _no_null_keys(o):
    """Older archive days have rows with no station or line; their totals can't be filed under anything."""
    if isinstance(o, dict):
        return {k: _no_null_keys(v) for k, v in o.items() if k is not None}
    if isinstance(o, list):
        return [_no_null_keys(v) for v in o]
    return o


def save_states(state_dir: Path, states: dict[str, dict]) -> None:
    state_dir.mkdir(parents=True, exist_ok=True)
    for m, st in states.items():
        (state_dir / f"{m}.json").write_text(json.dumps(_no_null_keys(H.month_trim(st)), separators=(",", ":"), sort_keys=True))


def backfill(states: dict[str, dict], meta: dict, days: int, cache: Path) -> int:
    """Walk back from the earliest day on record, up to `days` service days per run, until the archive runs out.
    Downloads go to a scratch folder and are deleted as soon as they are folded in."""
    if days <= 0 or meta.get("archive_start"):
        return 0
    recorded = sorted(d for st in states.values() for d in st["dates"])
    if not recorded:
        return 0
    earliest = date.fromisoformat(recorded[0])
    scratch = cache / "backfill"
    scratch.mkdir(parents=True, exist_ok=True)
    rows = index_rows()
    if rows is not None:
        older = [(d, u) for d, u in rows if d < earliest][:days]
        if not older:
            meta["archive_start"] = str(earliest)
            log(f"  backfill complete: the archive starts at {earliest}")
            return 0
    else:
        older = [(earliest - timedelta(days=i), DAILY.format(d=(earliest - timedelta(days=i)).isoformat())) for i in range(1, days + 1)]
    done, misses = 0, 0
    # Fetch a few days at once (downloads are the slow part), fold them in one at a time, oldest-safe order.
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [(d, pool.submit(get, url)) for d, url in older]
        for d, fut in futures:
            data = fut.result()
            if not data:
                misses += 1
                log(f"  backfill {d}: not in the archive")
                if rows is None and misses >= 7:  # a week of nothing: we've reached the start
                    meta["archive_start"] = str(d + timedelta(days=misses))
                    log(f"  backfill complete: nothing published before {meta['archive_start']}")
                    break
                continue
            misses = 0
            path = scratch / f"{d}.parquet"
            path.write_bytes(data)
            del data
            try:
                have = set(pl.read_parquet_schema(path))
                cols = H.SUBWAY_COLUMNS + [c for c in H.OPTIONAL_COLUMNS if c in have]
                done += fold_days(states, H.day_aggregates(H.prepare(pl.read_parquet(path, columns=cols))))
                log(f"  backfill {d}: folded in")
            except Exception as e:  # a bad day should not sink the run
                log(f"  backfill {d}: skipped ({e})")
            finally:
                path.unlink(missing_ok=True)
    # The archive's first day can fold in empty (2019-09-15 does), so it never becomes the earliest day on
    # record and every later run would fetch it again. Once the oldest day the index lists has been tried,
    # the walk back is done.
    if rows is not None and older and min(d for d, _ in older) == min(d for d, _ in rows):
        meta["archive_start"] = str(min(d for d, _ in rows))
        log(f"  backfill complete: the archive starts at {meta['archive_start']}")
    return done


def backfill_only(args, hist: Path, cache: Path) -> None:
    """Extend the month-by-month record backwards in one go (the Backfill workflow), then rewrite months.json."""
    state_dir = Path(args.state)
    states = load_states(state_dir)
    meta_path = state_dir / "meta.json"
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
    if meta.get("archive_start"):
        log(f"Backfill already reached the start of the archive ({meta['archive_start']})")
    else:
        t0 = time.time()
        back = backfill(states, meta, args.backfill, cache)
        log(f"Folded in {back} older days in {time.time() - t0:.0f} s")
        save_states(state_dir, states)
        meta_path.write_text(json.dumps(meta, sort_keys=True))
    months_elev: dict = {}
    try:
        alerts = load_elevator_alerts(0, cache)
        months_elev = H.elevator_hours_by_month(alerts, load_child_to_parent(), sorted(states), int(datetime.now(timezone.utc).timestamp()))
    except Exception as e:
        log(f"  elevator months skipped: {e}")
    write(hist / "months.json", H.months_json([_no_null_keys(s) for s in states.values()], months_elev, meta.get("archive_start")))
    log(f"months.json: {len(states)} months, archive start {meta.get('archive_start') or 'not reached yet'}")


def write(path: Path, obj) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(_no_null_keys(obj), separators=(",", ":"), sort_keys=True)
    path.write_text(text)
    return len(text)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=90)
    ap.add_argument("--out", default="static/data")
    ap.add_argument("--cache", default=".etl-cache")
    ap.add_argument("--skip-water", action="store_true")
    ap.add_argument("--skip-history", action="store_true")
    ap.add_argument("--state", default="data/almanac-state", help="where the month-by-month record keeps its running totals")
    ap.add_argument("--backfill", type=int, default=20, help="older service days to fold in per run, walking back through the archive")
    ap.add_argument("--backfill-only", action="store_true", help="only extend the month-by-month record backwards, then rewrite months.json")
    args = ap.parse_args()
    out, cache = Path(args.out), Path(args.cache)
    hist = out / "history"
    if args.backfill_only:
        backfill_only(args, hist, cache)
        return
    sizes: dict[str, int] = {}
    manifest: dict = {"version": 1, "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    failures = []

    if not args.skip_history:
        log(f"Loading {args.days} days of subway performance")
        df = load_subway(args.days, cache / "subway")
        dates = df["date"].unique().to_list()
        manifest["coverage"] = H.coverage(dates)

        log("Segments")
        for trunk, payload in H.segments_json(H.segment_times(df)).items():
            sizes[f"segments/{trunk}.json"] = write(hist / "segments" / f"{trunk}.json", payload)
        log("Waits")
        for trunk, payload in H.waits_json(H.station_waits(df)).items():
            sizes[f"waits/{trunk}.json"] = write(hist / "waits" / f"{trunk}.json", payload)
        log("Lines")
        daily, reg = H.line_daily(df)
        sizes["lines.json"] = write(hist / "lines.json", H.lines_json(daily, reg))

        log("The whole network")
        try:
            sizes["network.json"] = write(hist / "network.json", H.network_summary(df))
        except Exception as e:  # the per-line files above still stand
            failures.append(f"network: {e}")
            log(f"  network summary failed: {e}")

        log("Month by month")
        state_dir = Path(args.state)
        states = load_states(state_dir)
        meta_path = state_dir / "meta.json"
        meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
        try:
            have = {d for st in states.values() for d in st["dates"]}
            fresh = df.filter(~pl.col("date").cast(pl.Utf8).is_in(list(have))) if have else df
            added = fold_days(states, H.day_aggregates(fresh)) if fresh.height else 0
            log(f"  {added} new days from the window")
            t0 = time.time()
            back = backfill(states, meta, args.backfill, cache)
            log(f"  {back} older days from the archive in {time.time() - t0:.0f} s")
            save_states(state_dir, states)
            state_dir.mkdir(parents=True, exist_ok=True)
            meta_path.write_text(json.dumps(meta, sort_keys=True))
        except Exception as e:
            failures.append(f"months: {e}")
            log(f"  month record failed: {e}")
        months_elev: dict = {}

        log("Elevator outages")
        end = int(datetime.now(timezone.utc).timestamp())
        start = end - args.days * 86400
        try:
            # The whole elevator archive: the last 90 days for the league table, and every month for the record.
            alerts = load_elevator_alerts(0, cache)
            c2p = load_child_to_parent()
            rows = H.elevator_outages(alerts, c2p, start, end)
            sizes["elevators.json"] = write(hist / "elevators.json", {"days": args.days, "stations": rows[:60]})
            months_elev = H.elevator_hours_by_month(alerts, c2p, sorted(states), end)
        except Exception as e:
            failures.append(f"elevators: {e}")
            log(f"  elevator outages failed: {e}")

        try:
            sizes["months.json"] = write(hist / "months.json", H.months_json([_no_null_keys(s) for s in states.values()], months_elev, meta.get("archive_start")))
        except Exception as e:
            failures.append(f"months.json: {e}")
            log(f"  months.json failed: {e}")

    if not args.skip_water:
        log("Water polygons from OpenStreetMap")
        try:
            polys = W.polygons(W.fetch())
            sizes["water.json"] = write(out / "water.json", W.to_json(polys))
        except Exception as e:
            failures.append(f"water: {e}")
            log(f"  water failed: {e}")

    manifest["files"] = sizes
    manifest["failures"] = failures
    if not args.skip_history:
        write(hist / "manifest.json", manifest)
    for k, v in sorted(sizes.items()):
        log(f"  {k}: {v / 1024:.1f} KB")
        if v > 300_000:
            log(f"  warning: {k} is larger than planned")


if __name__ == "__main__":
    main()
