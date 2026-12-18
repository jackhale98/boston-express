"""Boston's buses in the Almanac: the MBTA's bus reliability, month by month. The same reader takes the
MBTA's Commuter Rail reliability, which comes in the same shape (--commuter: every line, into commuter.json).

    python scripts/etl/bus_history.py --out static/data/history [--csv path/to/Bus_Reliability.csv]
    python scripts/etl/bus_history.py --commuter --out static/data/history

Source: "MBTA Bus Reliability" on the MBTA's open data hub, one row per route, service day and peak or off-peak,
with the count of observations that met the on-time thresholds (otp_numerator) over all observations
(otp_denominator). Counts are only added up within one mode_type, as the MBTA asks. The file covers 2016 to
the last completed month; the method changed in August 2025, which the Almanac notes.

Writes buses.json:
  {"generated_at", "last_month", "system": {mode_type: [[month, share, observations], ...]},
   "routes": {route_id: {"name", "desc", "mode", "months": [[month, share], ...]}}}
Routes are the Silver Line and the frequent routes the game runs, over the last three years.
"""

from __future__ import annotations

import argparse
import io
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import polars as pl
import requests

URL = "https://www.arcgis.com/sharing/rest/content/items/9dfc9a9945d84b9c8aa7d7973bb08001/data"
CR_URL = "https://www.arcgis.com/sharing/rest/content/items/ec18161c237d419698abc767f1be6a50/data"
UA = {"User-Agent": "stand-clear-almanac (github.com/jackhale98/boston-express)"}
ROUTE_MONTHS = 36
# The descriptions the game keeps (src/lib/netbuild.ts keepBus), as the MBTA spells them in this file.
KEPT = ("Key Bus", "Frequent", "Rapid Transit")


def log(msg: str) -> None:
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}", flush=True)


def fetch(url: str = URL, retries: int = 3) -> bytes | None:
    for attempt in range(retries):
        try:
            r = requests.get(url, headers=UA, timeout=600)
            r.raise_for_status()
            return r.content
        except requests.RequestException as e:
            log(f"  retry {attempt + 1}: {e}")
            time.sleep(10 * (attempt + 1))
    return None


def load(raw: bytes) -> pl.DataFrame:
    df = pl.read_csv(io.BytesIO(raw), infer_schema_length=0)  # everything as text, then typed below
    df = df.rename({c: c.strip().lower() for c in df.columns})
    date = pl.col("service_date").str.strip_chars()
    return (
        df.with_columns(
            # ISO dates, as the dictionary says; the example shows 12/31/19, so take that too.
            pl.coalesce(
                date.str.to_date("%Y-%m-%d", strict=False),
                date.str.to_date("%m/%d/%y", strict=False),
                date.str.to_date("%m/%d/%Y", strict=False),
                date.str.slice(0, 10).str.to_date("%Y-%m-%d", strict=False),
            ).alias("date"),
            pl.col("otp_numerator").cast(pl.Float64, strict=False).alias("num"),
            pl.col("otp_denominator").cast(pl.Float64, strict=False).alias("den"),
            pl.col("gtfs_route_id").str.strip_chars().alias("route"),
            pl.col("mode_type").str.strip_chars().alias("mode"),
        )
        .filter(pl.col("date").is_not_null() & (pl.col("den") > 0) & pl.col("num").is_not_null())
        .with_columns(pl.col("date").dt.strftime("%Y-%m").alias("month"))
    )


def build(df: pl.DataFrame, every_route: bool = False) -> dict:
    last_day = df["date"].max()
    # A month counts once the file has reached its last week: the file runs to the last completed month.
    system: dict[str, list] = {}
    for (mode,), g in df.group_by(["mode"], maintain_order=True):
        rows = g.group_by("month").agg(pl.col("num").sum(), pl.col("den").sum()).sort("month")
        system[mode] = [[m, round(n / d, 4), int(d)] for m, n, d in rows.select(["month", "num", "den"]).iter_rows() if d]

    months = sorted(df["month"].unique().to_list())
    recent = set(months[-ROUTE_MONTHS:])
    desc = pl.col("gtfs_route_desc").fill_null("")
    short = pl.col("gtfs_route_short_name").fill_null("")
    kept = df.filter(pl.col("month").is_in(list(recent)) & (pl.lit(every_route) | desc.str.contains("|".join(KEPT)) | short.str.starts_with("SL")))
    routes: dict[str, dict] = {}
    for (route,), g in kept.group_by(["route"], maintain_order=True):
        first = g.row(0, named=True)
        rows = g.group_by("month").agg(pl.col("num").sum(), pl.col("den").sum()).sort("month")
        routes[route] = {
            "name": first.get("gtfs_route_short_name") or route,
            "desc": first.get("gtfs_route_desc") or "",
            "mode": first.get("mode_type") or "",
            "months": [[m, round(n / d, 4)] for m, n, d in rows.select(["month", "num", "den"]).iter_rows() if d],
        }
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "last_day": str(last_day),
        "last_month": months[-1] if months else None,
        "system": system,
        "routes": routes,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="static/data/history")
    ap.add_argument("--csv", help="a local copy of the CSV instead of downloading it")
    ap.add_argument("--commuter", action="store_true", help="the Commuter Rail's reliability instead, every line, into commuter.json")
    args = ap.parse_args()
    raw = Path(args.csv).read_bytes() if args.csv else fetch(CR_URL if args.commuter else URL)
    if not raw:
        log("Reliability file unavailable; keeping the last edition")
        sys.exit(0)
    log(f"Read {len(raw) / 1e6:.1f} MB of bus reliability")
    df = load(raw)
    if df.is_empty():
        log("No usable rows; keeping the last edition")
        sys.exit(0)
    out = build(df, every_route=args.commuter)
    path = Path(args.out) / ("commuter.json" if args.commuter else "buses.json")
    path.write_text(json.dumps(out, separators=(",", ":")))
    log(f"Wrote {path}: {len(out['routes'])} routes, {sum(len(v) for v in out['system'].values())} system months, to {out['last_month']}")


if __name__ == "__main__":
    main()
