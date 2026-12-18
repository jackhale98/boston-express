import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bus_history as B  # noqa: E402

CSV = """service_date,gtfs_route_id,gtfs_route_short_name,gtfs_route_long_name,gtfs_route_desc,mode_type,peak_offpeak_ind,metric_type,otp_numerator,otp_denominator,cancelled_numerator
2026-10-01,1,1,NA,Key Bus Route (Frequent Service),Bus,PEAK,Headway / Schedule Adherence,60,100,2
2026-10-01,1,1,NA,Key Bus Route (Frequent Service),Bus,OFF_PEAK,Headway / Schedule Adherence,80,100,1
2026-11-02,1,1,NA,Key Bus Route (Frequent Service),Bus,OFF_PEAK,Headway / Schedule Adherence,70,100,
2026-11-02,741,SL1,NA,Rapid Transit,Rapid Transit Bus,OFF_PEAK,Headway / Schedule Adherence,90,100,
2026-11-02,456,456,NA,Local Bus,Bus,OFF_PEAK,Headway / Schedule Adherence,10,100,
11/03/26,1,1,NA,Key Bus Route (Frequent Service),Bus,PEAK,Headway / Schedule Adherence,50,100,
2026-11-04,1,1,NA,Key Bus Route (Frequent Service),Bus,PEAK,Headway / Schedule Adherence,,0,
"""


def test_months_routes_and_modes():
    out = B.build(B.load(CSV.encode()))
    assert out["last_month"] == "2026-11"
    # Counts add up within a mode, never across: the Silver Line is its own mode.
    assert out["system"]["Bus"] == [["2026-10", 0.7, 200], ["2026-11", 0.4333, 300]]
    assert out["system"]["Rapid Transit Bus"] == [["2026-11", 0.9, 100]]
    # Frequent routes and the Silver Line are kept; local buses aren't.
    assert set(out["routes"]) == {"1", "741"}
    assert out["routes"]["1"]["months"] == [["2026-10", 0.7], ["2026-11", 0.6]]
    assert out["routes"]["741"]["name"] == "SL1"
