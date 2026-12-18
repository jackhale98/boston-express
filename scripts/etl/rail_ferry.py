"""On-time records for the services that run to the clock: the MBTA's ferries and New York's railroads.

    python scripts/etl/rail_ferry.py --boston static/data/history --nyc static/data/cities/nyc/history

Writes ferries.json (Boston: per ferry line, month by month) and railroads.json (New York: per LIRR branch and
Metro-North line, month by month), each [[month, share on time], ...] over the last two years. A source that
can't be had leaves its last edition in place.
"""

from __future__ import annotations

import argparse
import json
import time
from datetime import date, datetime, timezone
from pathlib import Path

import requests

UA = {"User-Agent": "stand-clear-almanac (github.com/jackhale98/boston-express)"}
FERRY = "https://services1.arcgis.com/ceiitspzDAHrdGO1/arcgis/rest/services/MBTA_Ferry_Reliability/FeatureServer/0/query"
RAILROADS = {"LIRR": "https://data.ny.gov/resource/6kq9-5ikh.json", "Metro-North": "https://data.ny.gov/resource/83hw-i6xw.json"}
MONTHS = {m: i + 1 for i, m in enumerate(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}


def get(url: str, params: dict, retries: int = 3):
    for attempt in range(retries):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=120)
            r.raise_for_status()
            return r.json()
        except (requests.RequestException, ValueError) as e:
            print(f"  retry {attempt + 1}: {e}", flush=True)
            time.sleep(5 * (attempt + 1))
    return None


def since() -> str:
    t = date.today()
    return f"{t.year - 2}-{t.month:02d}"


def ferries(out: Path) -> None:
    doc = get(FERRY, {"where": "1=1", "outFields": "service_month,service_year,line_id,line_name,on_time_performance", "f": "json", "resultRecordCount": 2000})
    if not doc or "features" not in doc:
        print("Ferry reliability unavailable; keeping the last edition")
        return
    lines: dict[str, dict] = {}
    for f in doc["features"]:
        a = f["attributes"]
        m = MONTHS.get(str(a.get("service_month", ""))[:3])
        v = a.get("on_time_performance")
        if not m or v is None or not a.get("line_id"):
            continue
        month = f"{a['service_year']}-{m:02d}"
        if month < since():
            continue
        rec = lines.setdefault(a["line_id"], {"name": a.get("line_name") or a["line_id"], "months": []})
        rec["months"].append([month, round(float(v), 4)])
    for rec in lines.values():
        rec["months"].sort()
    (out / "ferries.json").write_text(json.dumps({"generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "lines": lines}, separators=(",", ":")))
    print(f"Wrote ferries.json: {len(lines)} lines")


def railroads(out: Path) -> None:
    result: dict[str, dict] = {}
    for road, url in RAILROADS.items():
        rows = get(url, {"$where": f"month >= '{since()}-01'", "$limit": 5000})
        if rows is None:
            print(f"{road} on-time records unavailable; keeping the last edition")
            return
        for r in rows:
            line = r.get("branch_line")
            if not line or r.get("otp") in (None, ""):
                continue
            rec = result.setdefault(f"{road}|{line}", {"road": road, "line": line, "months": []})
            rec["months"].append([r["month"][:7], round(float(r["otp"]), 4)])
    for rec in result.values():
        rec["months"].sort()
    (out / "railroads.json").write_text(json.dumps({"generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "lines": list(result.values())}, separators=(",", ":")))
    print(f"Wrote railroads.json: {len(result)} lines")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--boston", default="static/data/history")
    ap.add_argument("--nyc", default="static/data/cities/nyc/history")
    args = ap.parse_args()
    ferries(Path(args.boston))
    railroads(Path(args.nyc))


if __name__ == "__main__":
    main()
