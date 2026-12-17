"""The whole-network summary on a small synthetic week: two lines, vehicles, a slow stretch."""
import sys
from datetime import datetime, timezone
from pathlib import Path

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import history as H  # noqa: E402

# Wednesday 2026-03-04, 08:00 Boston = 13:00 UTC.
WED_8AM = int(datetime(2026, 3, 4, 13, 0, tzinfo=timezone.utc).timestamp())


def trips(line, stations, n, gap, sched, start, date=20260304, seg=120, slow_from=None, slow_extra=0, label=None, consist=None, prefix="t"):
    rows = []
    for k in range(n):
        t = start + k * gap
        for i, st in enumerate(stations):
            extra = slow_extra if (slow_from is not None and i > 0 and stations[i - 1] == slow_from and k % 2) else 0
            if i:
                t += seg + extra
            rows.append(
                {
                    "service_date": date,
                    "trunk_route_id": line,
                    "direction_id": False,
                    "trip_id": f"{prefix}{line}{k}",
                    "stop_sequence": i + 1,
                    "parent_station": st,
                    "move_timestamp": t - seg + 20 if i else None,
                    "stop_timestamp": t,
                    "headway_trunk_seconds": gap if k else None,
                    "scheduled_headway_trunk": sched,
                    "vehicle_label": label(k) if label else None,
                    "vehicle_consist": consist(k) if consist else None,
                }
            )
    return rows


def network():
    rows = []
    # Red: 320 trips 6 min apart against a 5 min plan (on schedule), with a slow stretch b>c.
    rows += trips("Red", ["place-a", "place-b", "place-c", "place-d"], 320, 360, 300, WED_8AM, slow_from="place-b", slow_extra=240,
                  label=lambda k: f"{1500 + k % 3}-{1600 + k % 3}", consist=lambda k: f"{1500 + k % 3}|{1501 + k % 3}|{1600 + k % 3}")
    # Blue: 300 trips 12 min apart against a 5 min plan (late), sharing station b.
    rows += trips("Blue", ["place-x", "place-b", "place-y"], 300, 720, 300, WED_8AM, label=lambda k: "0700", consist=lambda k: "0700|0701")
    # A second, quieter day.
    rows += trips("Red", ["place-a", "place-b"], 10, 360, 300, WED_8AM + 86400, date=20260305, label=lambda k: "1500", prefix="u")
    return H.prepare(pl.DataFrame(rows))


def test_totals_and_days():
    s = H.network_summary(network())
    t = s["totals"]
    assert t["days"] == 2
    assert t["trips"] == 630
    assert t["stations"] == 6
    assert t["stops"] == 320 * 4 + 300 * 3 + 10 * 2
    assert [d[0] for d in s["days"]] == ["2026-03-04", "2026-03-05"]
    assert s["days"][0][1] == 620 and s["days"][1][1] == 10


def test_hours_and_week_grid():
    s = H.network_summary(network())
    assert len(s["hours"]) == 24 and len(s["week"]) == 7 and all(len(r) == 24 for r in s["week"])
    assert s["hours"][8] > 0
    # Wednesday is index 2 (Monday first); at 8 am both lines run, Red on schedule, Blue not.
    assert 0 < s["week"][2][8] < 1
    assert s["week"][0][8] is None  # nothing on Monday


def test_busiest_and_reliability():
    s = H.network_summary(network())
    top = s["busiest"][0]
    assert top["station"] == "place-b" and top["lines"] == ["Blue", "Red"]
    rel = {r["station"]: r["share"] for r in s["reliable"]}
    unrel = [r["station"] for r in s["unreliable"]]
    assert rel["place-c"] == 1.0
    assert unrel[0] == "place-b"  # shared with the late Blue Line; x and y have too few departures to rank


def test_peak_waits_rank_longest_gaps_first():
    s = H.network_summary(network())
    first = s["peak_waits"][0]
    assert first["line"] == "Blue" and first["p50"] == 720


def test_slow_zones_find_the_slow_stretch():
    s = H.network_summary(network())
    z = s["slow"][0]
    assert (z["line"], z["from"], z["to"]) == ("Red", "place-b", "place-c")
    assert z["fast"] == 120 and z["slow"] == 360
    assert z["lost_hours"] > 0


def test_fleet_by_lead_car_and_consist():
    s = H.network_summary(network())
    red = s["lines"]["Red"]
    assert red["trains"] == 3  # lead cars 1500, 1501, 1502
    assert red["top_train"]["label"] == "1500"
    assert red["cars"] == 7  # 1500-1503 and 1600-1602
