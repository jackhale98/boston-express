import sys
from datetime import datetime, timezone
from pathlib import Path

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import history as H  # noqa: E402

# 2026-03-04 is a Wednesday. 13:00 UTC = 08:00 in Boston (EST).
BASE = int(datetime(2026, 3, 4, 13, 0, tzinfo=timezone.utc).timestamp())


def make_trips(n=6, gap=360, seg=(120, 180)):
    rows = []
    for k in range(n):
        t0 = BASE + k * gap
        stops = [("place-a", None, t0), ("place-b", t0 + 30, t0 + 30 + seg[0]), ("place-c", t0 + 60 + seg[0], t0 + 60 + seg[0] + seg[1])]
        for i, (st, mv, sp) in enumerate(stops):
            rows.append(
                {
                    "service_date": 20260304,
                    "trunk_route_id": "Red",
                    "direction_id": False,
                    "trip_id": f"t{k}",
                    "stop_sequence": i + 1,
                    "parent_station": st,
                    "move_timestamp": mv,
                    "stop_timestamp": sp,
                    "headway_trunk_seconds": gap if k else None,
                    "scheduled_headway_trunk": 300,
                }
            )
    return H.prepare(pl.DataFrame(rows))


def test_prepare_adds_local_hour_and_weekday():
    df = make_trips()
    assert df["hour"][0] == 8
    assert df["weekend"][0] is False
    assert df["dir"][0] == 0


def test_segment_times_are_arrival_to_arrival():
    seg = H.segment_times(make_trips())
    ab = seg.filter((pl.col("from") == "place-a") & (pl.col("to") == "place-b"))
    assert ab["p50"][0] == 30 + 120
    js = H.segments_json(seg)
    assert js["Red"]["0"]["place-a>place-b"][8] == [150, 150, 150]


def test_waits_by_hour():
    w = H.station_waits(make_trips(n=7))
    js = H.waits_json(w)
    hours = js["Red"]["place-b"]["0"]["wd"]
    assert hours[8] == [360, 360]


def test_line_daily_and_regularity():
    daily, reg = H.line_daily(make_trips())
    row = daily.row(0, named=True)
    assert (row["first"], row["last"]) == ("place-a", "place-c")
    # departure = move toward the 2nd stop (t0+30); arrival at last = t0+60+120+180
    assert row["p50"] == 60 + 120 + 180 - 30
    assert reg["regularity"][0] == 1.0  # 360 <= 1.5 * 300
    js = H.lines_json(daily, reg)
    assert js["Red"]["dirs"]["0"]["from"] == "place-a"


def test_elevator_outages_merge_and_clip():
    alerts = pl.DataFrame(
        {
            "id": [1, 1, 2, 3],
            "effect": ["ELEVATOR_CLOSURE"] * 3 + ["DELAY"],
            "last_modified_timestamp": [10, 10, 10, 10],
            "closed_timestamp": [None, None, None, None],
            "active_period.start_timestamp": [0, 0, 3600, 0],
            "active_period.end_timestamp": [7200, 7200, 3 * 3600, 7200],
            "informed_entity.stop_id": ["place-x", "70001", "place-x", "place-y"],
            "informed_entity.facility_id": ["e1", "e1", "e2", None],
        }
    )
    rows = H.elevator_outages(alerts, {"70001": "place-x"}, 0, 10 * 3600)
    assert rows == [{"station": "place-x", "hours": 3.0, "outages": 2, "elevators": 2}]


def test_merge_intervals():
    assert H.merge_intervals([(5, 8), (0, 3), (2, 6)]) == [(0, 8)]


def test_elevator_alert_taken_down_without_closing_ends_when_last_seen():
    day = 86400
    alerts = pl.DataFrame(
        {
            "id": [1, 2],
            "effect": ["ACCESSIBILITY_ISSUE"] * 2,
            "effect_detail": ["ELEVATOR_CLOSURE"] * 2,
            # Alert 1 was last touched on day 10 and never closed; alert 2 is still current on day 40.
            "last_modified_timestamp": [10 * day, 40 * day],
            "closed_timestamp": [None, None],
            "active_period.start_timestamp": [5 * day, 30 * day],
            "active_period.end_timestamp": [None, None],
            "informed_entity.stop_id": ["place-x", "place-y"],
            "informed_entity.facility_id": ["e1", "e2"],
        }
    )
    rows = {r["station"]: r["hours"] for r in H.elevator_outages(alerts, {}, 0, 41 * day)}
    assert rows["place-x"] == 5 * 24  # day 5 to day 10, not to the end of the window
    assert rows["place-y"] == 11 * 24  # still open: runs to the window's end
