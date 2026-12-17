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


def daily_urls(days: int) -> list[tuple[date, str]]:
    """Newest `days` service dates from the published index, falling back to URL construction."""
    raw = get(INDEX)
    if raw:
        idx = pl.read_csv(io.BytesIO(raw))
        if {"service_date", "file_url"} <= set(idx.columns):
            rows = (
                idx.with_columns(pl.col("service_date").cast(pl.Utf8).str.slice(0, 10).str.strptime(pl.Date, "%Y-%m-%d", strict=False))
                .drop_nulls("service_date")
                .sort("service_date", descending=True)
                .head(days)
            )
            return [(d, u) for d, u in rows.select(["service_date", "file_url"]).iter_rows()]
        log(f"index.csv has unexpected columns {idx.columns}; constructing URLs instead")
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


def load_elevator_alerts(window_start: int, cache: Path) -> pl.DataFrame:
    """Scan the (large) alerts archive lazily so only matching row groups are fetched; fall back to
    downloading the whole file if the remote scan is not supported."""
    filt = ((pl.col("effect_detail") == "ELEVATOR_CLOSURE") | (pl.col("effect") == "ELEVATOR_CLOSURE")) & (
        pl.col("active_period.end_timestamp").is_null() | (pl.col("active_period.end_timestamp") >= window_start)
    )
    try:
        return pl.scan_parquet(ALERTS).select(ALERT_COLUMNS).filter(filt).collect()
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
    out = lf.select(ALERT_COLUMNS).filter(filt).collect()
    log(f"  elevator rows in window: {out.height}")
    return out


def write(path: Path, obj) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(obj, separators=(",", ":"), sort_keys=True)
    path.write_text(text)
    return len(text)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=90)
    ap.add_argument("--out", default="static/data")
    ap.add_argument("--cache", default=".etl-cache")
    ap.add_argument("--skip-water", action="store_true")
    ap.add_argument("--skip-history", action="store_true")
    args = ap.parse_args()
    out, cache = Path(args.out), Path(args.cache)
    hist = out / "history"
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

        log("Elevator outages")
        end = int(datetime.now(timezone.utc).timestamp())
        start = end - args.days * 86400
        try:
            alerts = load_elevator_alerts(start, cache)
            rows = H.elevator_outages(alerts, load_child_to_parent(), start, end)
            sizes["elevators.json"] = write(hist / "elevators.json", {"days": args.days, "stations": rows[:60]})
        except Exception as e:
            failures.append(f"elevators: {e}")
            log(f"  elevator outages failed: {e}")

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
