import sys
from pathlib import Path

from shapely.geometry import Point, Polygon, box

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import nyc_water as N  # noqa: E402

FRAME = box(0, 0, 3, 3)
CITY = box(1, 1, 2, 2)


def test_ocean_fills_what_lies_beyond_the_county_waters():
    # County waters: a band across the frame. South-east of it is open sea; north-west of it is land.
    band = Polygon([(0, 0.5), (2.5, 3), (3, 3), (0, 0)])
    water = N.with_ocean(band, FRAME)
    assert water.contains(Point(2.5, 0.5))
    assert not water.contains(Point(0.5, 2.5))


def test_city_and_suburbs_join_without_a_seam():
    # One river crossing the city's edge comes out as one shape, and a pond only the city would show is dropped outside it.
    river = box(0.2, 1.4, 2.8, 1.6)
    pond = box(0.5, 2.5, 0.505, 2.505)
    rings = N.build([river, pond, box(2.9, 0, 3, 0.2)], FRAME, CITY)
    assert len(rings) == 2
    assert all(r[0] == r[-1] for r in rings)
