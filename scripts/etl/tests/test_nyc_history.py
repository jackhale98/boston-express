"""New York's almanac summaries: line labels map to the network, weighting is by riders, busiest path wins."""
import re
import sys
from datetime import date, timedelta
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


def test_riders_are_added_up_a_few_days_at_a_time():
    asked = []

    def ask(_, p):
        asked.append(p["$where"])
        if "station_complex," in p["$select"]:
            return [{"station_complex_id": "1", "station_complex": "One", "borough": "Bronx", "lat": "40.8", "lon": "-73.9"}]
        # Ten riders at eight every morning, all the days in the span.
        first, after = (date.fromisoformat(x) for x in re.findall(r"'(\d{4}-\d\d-\d\d)T", p["$where"]))
        return [{"station_complex_id": "1", "t": f"{first + timedelta(days=i)}T08:00:00.000", "riders": "10"} for i in range((after - first).days)]

    # Monday 2 November, nine days: spans of 4, 4 and 1, then both ends again for the names.
    daily, stations, hourly = N.gather_riders(ask, date(2026, 11, 2), 9)
    assert len(asked) == 5
    assert [d["day"] for d in daily] == [f"2026-11-{d:02d}" for d in range(2, 11)]
    assert stations[0]["station_complex"] == "One" and stations[0]["riders"] == 90
    assert hourly == [{"station_complex_id": "1", "hour": 8, "riders": 70}]  # the weekend left out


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


def test_waits_join_the_two_files_by_line():
    journey = [
        {"line": "JZ", "month": "2026-10-01T00:00:00.000", "num_passengers": "100", "additional_platform_time": "2", "additional_train_time": "0"},
        {"line": "JZ", "month": "2026-11-01T00:00:00.000", "num_passengers": "300", "additional_platform_time": "1", "additional_train_time": "0"},
        {"line": "JZ", "month": "2026-11-01T00:00:00.000", "num_passengers": "100", "additional_platform_time": "3", "additional_train_time": "0"},
    ]
    row = {"month": "2026-11-01T00:00:00.000", "line": "J"}  # the wait file's own label since 2024
    waits = [
        {**row, "day_type": "1", "period": "peak", "num_timepoints_passing_wait_assessment": "60", "num_sched_timepoints": "100"},
        {**row, "day_type": "2", "period": "offpeak", "num_timepoints_passing_wait_assessment": "270", "num_sched_timepoints": "300"},
    ]
    out = N.build_waits(journey, waits)
    assert out["month"] == "2026-11"
    assert out["lines"] == {"JZ": {"routes": ["nyc:J", "nyc:Z"], "months": [["2026-10", 2.0, None], ["2026-11", 1.5, 0.825]]}}
    assert N.build_waits(journey, waits, months=1)["lines"]["JZ"]["months"] == [["2026-11", 1.5, 0.825]]
    assert N.build_waits([], []) == {"month": None, "lines": {}}


def test_elevator_places_map_to_the_network():
    network = {"stations": {"nyc:L06": {"name": "1 Av"}, "nyc:A09": {"name": "168 St"}, "nyc:127": {"name": "Times Sq-42 St"}, "nyc:A27": {"name": "42 St-Port Authority Bus Terminal"}},
               "childToParent": {"nyc:112": "nyc:A09"}}
    equipment = [
        {"equipmentno": "EL293", "equipmenttype": "EL", "elevatorsgtfsstopid": "L06", "shortdescription": "Street-to-mezzanine."},
        {"equipmentno": "EL111", "equipmenttype": "EL", "elevatorsgtfsstopid": "112/A09", "shortdescription": "Mezzanine  to overpass"},
        {"equipmentno": "EL290X", "equipmenttype": "EL", "elevatorsgtfsstopid": "127/A27", "station": "42St/Port Authority-Bus Terminal", "shortdescription": "Landing to mezzanine"},
        {"equipmentno": "ES1", "equipmenttype": "ES", "elevatorsgtfsstopid": "L06"},
        {"equipmentno": "EL9", "equipmenttype": "EL", "elevatorsgtfsstopid": "Z99"},
    ]
    assert N.elevator_places(equipment, network) == {"EL293": ("nyc:L06", "Street to mezzanine"), "EL111": ("nyc:A09", "Mezzanine to overpass"),
                                                      "EL290X": ("nyc:A27", "Landing to mezzanine")}


def test_elevators_count_hours_out_and_keep_works_apart():
    def row(code, month, total, up, outages="1", kind="Elevator"):
        return {"equipment_code": code, "equipment_type": kind, "month": f"{month}-01T00:00:00.000", "total_outages": outages,
                "_24_hour_total_hours": str(total), "_24_hour_hours_available": str(up)}

    places = {k: ("nyc:L06", "Street to mezzanine") for k in ("EL1", "EL2", "EL3", "ES1")}
    rows = [
        row("EL1", "2026-10", 744, 700), row("EL1", "2026-11", 720, 20, "3"),
        row("EL2", "2026-10", 0, 0, "0"), row("EL2", "2026-11", 620, 610),  # being replaced, then back
        row("EL3", "2026-11", 100, 99),  # opened in November
        row("EL7", "2026-11", 720, 0),  # not at a station we have
        row("ES1", "2026-11", 720, 0, kind="Escalator"),
    ]
    out = N.build_elevators(rows, places)
    assert out["months"] == ["2026-10", "2026-11"] and out["hours"] == [744, 720] and out["machines"] == 3
    one, two, three = out["elevators"]
    assert one == {"id": "EL1", "station": "nyc:L06", "what": "Street to mezzanine", "out": [44, 700], "works": [0, 0], "outages": [1, 3]}
    assert two["id"] == "EL2" and two["out"] == [0, 10] and two["works"] == [744, 100]
    assert three["out"] == [None, 1] and three["works"] == [0, 0]
    assert [x["id"] for x in N.build_elevators(rows, places, keep=1)["elevators"]] == ["EL1"]


def test_months_back_crosses_years():
    assert N.months_back("2026-11", 11) == "2025-12-01"
    assert N.months_back("2026-11", 0) == "2026-11-01"
    assert N.month_hours("2026-12") == 744 and N.month_hours("2024-02") == 696
