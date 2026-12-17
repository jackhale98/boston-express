"""New York's almanac summaries: line labels map to the network, weighting is by riders, busiest path wins."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import nyc_history as N  # noqa: E402


def test_routes_for_labels():
    assert N.routes_for("A") == ["nyc:A"]
    assert N.routes_for("JZ") == ["nyc:J", "nyc:Z"]
    assert N.routes_for("S 42nd") == ["nyc:GS"]
    assert N.routes_for("S Rock") == ["nyc:H"]
    assert N.routes_for("System wide") == []


def test_lines_weekdays_and_rider_weighting():
    otp = [
        {"line": "A", "month": "2026-10-01T00:00:00.000", "day_type": "1", "num_on_time_trips": "80", "num_sched_trips": "100"},
        {"line": "A", "month": "2026-10-01T00:00:00.000", "day_type": "2", "num_on_time_trips": "10", "num_sched_trips": "100"},
    ]
    journey = [
        {"line": "A", "month": "2026-10-01T00:00:00.000", "num_passengers": "300", "additional_platform_time": "1", "additional_train_time": "0", "over_five_mins_perc": "0.1"},
        {"line": "A", "month": "2026-10-01T00:00:00.000", "num_passengers": "100", "additional_platform_time": "3", "additional_train_time": "2", "over_five_mins_perc": "0.3"},
    ]
    out = N.build_lines(otp, journey)
    m = out["A"]["months"][0]
    assert m == {"month": "2026-10", "onTime": 0.8, "trips": 100, "platform": 1.5, "train": 0.5, "late5": 0.15}
    assert out["A"]["routes"] == ["nyc:A"]


def test_runtimes_take_the_busiest_path():
    base = {"month": "2026-11-01T00:00:00.000", "schedule_day_type": "Weekday", "line": "C", "direction": "S", "number_of_stops": "40", "distance": "18.8",
            "origin_station_name": "168TH STREET-8AV", "destination_station_name": "EUCLID AVENUE", "origin_station_id": "A09", "destination_station_id": "A55"}
    rows = [
        {**base, "stop_path_id": "main", "time_period": "am_peak", "actual_trains": "300", "_50th_percentile_runtime": "70"},
        {**base, "stop_path_id": "main", "time_period": "overnight", "actual_trains": "50", "_50th_percentile_runtime": "65"},
        {**base, "stop_path_id": "short", "time_period": "am_peak", "actual_trains": "20", "_50th_percentile_runtime": "30"},
        {**base, "month": "2026-10-01T00:00:00.000", "stop_path_id": "old", "time_period": "am_peak", "actual_trains": "999"},
    ]
    out = N.build_runtimes(rows)
    assert out["month"] == "2026-11"
    d = out["lines"]["C"]["directions"]["S"]
    assert d["from"] == "168th Street-8av"
    assert d["toId"] == "nyc:A55"
    assert set(d["periods"]) == {"am_peak", "overnight"}
    assert d["periods"]["am_peak"]["p50"] == 70


def test_riders_average_weekday_hours():
    daily = [{"day": "2026-11-02T00:00:00.000", "riders": "100"}, {"day": "2026-11-01T00:00:00.000", "riders": "50"}]
    stations = [{"station_complex_id": "1", "station_complex": "Small", "borough": "Bronx", "riders": "10"},
                {"station_complex_id": "2", "station_complex": "Big", "borough": "Manhattan", "riders": "90", "lat": "40.7", "lon": "-73.9"}]
    hourly = [{"station_complex_id": "2", "hour": "8", "riders": "40"}]
    out = N.build_riders(daily, stations, hourly, weekdays=2)
    assert out["from"] == "2026-11-01" and out["days"] == 2
    assert [s["id"] for s in out["stations"]] == ["2", "1"]
    assert out["stations"][0]["hours"][8] == 20
    assert out["stations"][1]["hours"] == [0] * 24


def test_months_counting_a_single_day_are_left_out():
    def row(month, on, sched):
        return {"line": "A", "month": f"{month}-01T00:00:00.000", "day_type": "1", "num_on_time_trips": str(on), "num_sched_trips": str(sched)}
    otp = [row("2019-01", 6000, 8000), row("2019-02", 6200, 8000), row("2021-02", 110, 375), row("2023-01", 6400, 8000)]
    months = {m["month"]: m for m in N.build_lines(otp, [])["A"]["months"]}
    assert "onTime" not in months["2021-02"]
    assert months["2023-01"]["onTime"] == 0.8


def test_thin_months_are_filled_from_delays_over_scheduled_trips():
    def otp(month, on, sched):
        return {"line": "A", "month": f"{month}-01T00:00:00.000", "day_type": "1", "num_on_time_trips": str(on), "num_sched_trips": str(sched)}
    def delays(month, cause, n, day="1"):
        return {"line": "A", "month": f"{month}-01T00:00:00.000", "day_type": day, "reporting_category": cause, "delays": str(n)}
    def sched(month, n, day="1"):
        return {"line": "A", "month": f"{month}-01T00:00:00.000", "day_type": day, "scheduled_trips": str(n)}
    o = [otp("2019-01", 6000, 8000), otp("2021-02", 110, 375), otp("2023-02", 5251, 7285)]
    d = [delays("2021-02", "Police & Medical", 1000), delays("2021-02", "Crew Availability", 562), delays("2021-02", "x", 999, day="2"),
         delays("2023-02", "a", 1500), delays("2023-02", "b", 534)]
    s = [sched("2021-02", 7155), sched("2021-02", 2529, day="2"), sched("2023-02", 7285)]
    months = {m["month"]: m for m in N.build_lines(o, [], d, s)["A"]["months"]}
    assert months["2021-02"] == {"month": "2021-02", "onTime": round(1 - 1562 / 7155, 4), "trips": 7155, "derived": True}
    # A month the on-time file has in full keeps its published share.
    assert months["2023-02"]["onTime"] == round(5251 / 7285, 4) and "derived" not in months["2023-02"]
    assert N.check_derived(o, d, s) == (1, 0.0, 0.0)


def test_crowding_shares_entries_among_lines_and_peaks_at_the_busiest():
    riders = {
        "system": [["2026-11-02", 100], ["2026-11-07", 60]],  # a Monday and a Saturday
        "stations": [
            {"name": "Big (A,C)", "hours": [0] * 8 + [200] + [0] * 15},
            {"name": "Small (A)", "hours": [0] * 8 + [100] + [0] * 15},
            {"name": "Shuttle (S)", "hours": [0] * 8 + [999] + [0] * 15},
        ],
    }
    out = N.build_crowding(riders, peak_pct=70)
    # C: 200 / sqrt(2) at its one station, the busiest; A: (141 + 100) / 2 stations.
    assert out["routes"]["nyc:C"][8] == 70
    assert out["routes"]["nyc:A"][8] == round(70 * (200 / 2**0.5 + 100) / 2 / (200 / 2**0.5))
    assert out["routes"]["nyc:A"][3] == 0
    assert "nyc:S" not in out["routes"]
    assert out["weekendFactor"] == 0.6
