"""The month-by-month record: day aggregates add up, re-runs never double count, backfill walks back and stops."""
import io
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_history as B  # noqa: E402
import history as H  # noqa: E402
from test_network import WED_8AM, network, trips  # noqa: E402


def test_day_aggregates_count_each_day():
    aggs = H.day_aggregates(network())
    assert sorted(aggs) == ["2026-03-04", "2026-03-05"]
    wed = aggs["2026-03-04"]
    assert wed["trips"] == 620
    assert wed["stops"] == 320 * 4 + 300 * 3
    assert wed["lines"]["Red"]["on"] == wed["lines"]["Red"]["sched"]  # Red runs to plan
    assert wed["lines"]["Blue"]["on"] == 0  # Blue's gaps are more than half again the plan
    assert wed["stations"]["place-b"] == 620
    assert wed["lines"]["Red"]["e2e"] > 0
    assert wed["cars"]["Red"] == ["1500", "1501", "1502", "1503", "1600", "1601", "1602"]
    # The slow stretch b>c is recorded; the first stretch of each trip (leaving the terminal) is not.
    assert "Red|place-b|place-c" in wed["segments"]
    assert "Red|place-a|place-b" not in wed["segments"]


def test_month_add_is_idempotent_and_adds_up():
    aggs = H.day_aggregates(network())
    st = H.new_month_state("2026-03")
    for d, a in aggs.items():
        assert H.month_add(st, d, a)
    snapshot = json.dumps(st, sort_keys=True)
    for d, a in aggs.items():
        assert not H.month_add(st, d, a)  # already counted
    assert json.dumps(st, sort_keys=True) == snapshot
    assert st["trips"] == 630 and st["dates"] == ["2026-03-04", "2026-03-05"]
    assert len(st["lines"]["Red"]["e2e"]) == 1  # the second day's two-stop trips are too short to time end to end


def test_month_record_shape():
    st = H.new_month_state("2026-03")
    for d, a in H.day_aggregates(network()).items():
        H.month_add(st, d, a)
    rec = H.month_record(H.month_trim(st), {"hours": 12.5, "top": ["place-b", 10.0]})
    assert rec["month"] == "2026-03" and rec["days"] == 2 and rec["partial"] is True
    assert rec["trips"] == 630
    assert 0 < rec["share"] < 1
    assert rec["lines"]["Red"]["share"] == 1.0 and rec["lines"]["Blue"]["share"] == 0.0
    assert rec["busiest"][0][0] == "place-b"
    assert rec["slow"][0][:3] == ["Red", "place-b", "place-c"]
    assert rec["cars"] == 7 + 2
    assert rec["elevator_hours"] == 12.5


def test_months_json_is_small_for_years():
    st = H.new_month_state("2026-03")
    for d, a in H.day_aggregates(network()).items():
        H.month_add(st, d, a)
    base = H.month_trim(st)
    states = []
    for i in range(40):
        s = json.loads(json.dumps(base))
        s["month"] = f"{2023 + i // 12}-{i % 12 + 1:02d}"
        states.append(s)
    text = json.dumps(H.months_json(states, {}, "2023-01-01"), separators=(",", ":"))
    assert len(text) < 150_000
    assert json.loads(text)["months"][0]["month"] == "2023-01"


def test_elevator_hours_split_by_month():
    # One elevator out from noon Feb 28 to noon Mar 2 (Boston): 12 h in February, 36 h in March.
    feb28 = int(datetime(2026, 2, 28, 17, 0, tzinfo=timezone.utc).timestamp())
    alerts = pl.DataFrame(
        {
            "id": ["a1"],
            "effect": ["ACCESSIBILITY_ISSUE"],
            "effect_detail": ["ELEVATOR_CLOSURE"],
            "last_modified_timestamp": [feb28],
            "closed_timestamp": [None],
            "active_period.start_timestamp": [feb28],
            "active_period.end_timestamp": [feb28 + 48 * 3600],
            "informed_entity.stop_id": ["place-pktrm"],
            "informed_entity.facility_id": ["777"],
        }
    )
    now = feb28 + 30 * 86400
    out = H.elevator_hours_by_month(alerts, {}, ["2026-01", "2026-02", "2026-03"], now)
    assert "2026-01" not in out  # before the archive begins: no record, not zero
    assert out["2026-02"]["hours"] == 12.0
    assert out["2026-03"]["hours"] == 36.0 and out["2026-03"]["top"] == ["place-pktrm", 36.0]


def _parquet(day: date) -> bytes:
    start = int(datetime(day.year, day.month, day.day, 13, tzinfo=timezone.utc).timestamp())
    rows = trips("Red", ["place-a", "place-b", "place-c"], 5, 600, 600, start, date=int(day.strftime("%Y%m%d")), prefix=f"z{day}")
    buf = io.BytesIO()
    pl.DataFrame(rows).write_parquet(buf)
    return buf.getvalue()


def test_backfill_walks_back_and_stops_at_the_start(tmp_path, monkeypatch):
    days = [date(2026, 2, d) for d in range(20, 0, -1)]  # the archive: Feb 1 to Feb 20
    index = [(d, f"https://x/{d}") for d in days]
    monkeypatch.setattr(B, "_INDEX", index)
    monkeypatch.setattr(B, "get", lambda url, **k: _parquet(date.fromisoformat(url.rsplit("/", 1)[1])))
    states: dict = {}
    B.fold_days(states, H.day_aggregates(H.prepare(pl.read_parquet(io.BytesIO(_parquet(date(2026, 2, 21)))))))
    meta: dict = {}
    assert B.backfill(states, meta, 8, tmp_path) == 8  # Feb 20 back to Feb 13
    assert min(states["2026-02"]["dates"]) == "2026-02-13"
    assert B.backfill(states, meta, 8, tmp_path) == 8
    assert B.backfill(states, meta, 8, tmp_path) == 4  # only Feb 1 to 4 left
    assert B.backfill(states, meta, 8, tmp_path) == 0
    assert meta["archive_start"] == "2026-02-01"
    assert not list((tmp_path / "backfill").glob("*.parquet"))  # scratch downloads are removed
    # Re-running the window's days adds nothing.
    assert B.fold_days(states, H.day_aggregates(H.prepare(pl.read_parquet(io.BytesIO(_parquet(date(2026, 2, 21))))))) == 0


def test_states_round_trip(tmp_path):
    states: dict = {}
    B.fold_days(states, H.day_aggregates(network()))
    B.save_states(tmp_path, states)
    back = B.load_states(tmp_path)
    assert back["2026-03"]["trips"] == 630
    (tmp_path / "2026-04.json").write_text(json.dumps({"v": 0, "month": "2026-04"}))
    assert "2026-04" not in B.load_states(tmp_path)  # old versions start again
