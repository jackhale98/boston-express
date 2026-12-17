import sys
from pathlib import Path

from shapely.geometry import Polygon

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import water as W  # noqa: E402

BBOX = (0.0, 0.0, 1.0, 1.0)  # south, west, north, east


def way(coords, **tags):
    return {"type": "way", "tags": tags, "geometry": [{"lon": x, "lat": y} for x, y in coords]}


def test_lake_and_sea_from_coastline():
    # A coastline running north along x=0.5: land on the left (west), sea on the right (east).
    coast = way([(0.5, -0.1), (0.5, 1.1)], natural="coastline")
    lake = way([(0.1, 0.1), (0.3, 0.1), (0.3, 0.3), (0.1, 0.3), (0.1, 0.1)], natural="water")
    polys = W.polygons({"elements": [coast, lake]}, BBOX)
    total = sum(p.area for p in polys)
    assert abs(total - (0.5 + 0.04)) < 1e-6
    east = [p for p in polys if p.centroid.x > 0.5]
    assert east and abs(east[0].area - 0.5) < 1e-6


def test_bridged_ring_keeps_holes_empty():
    p = Polygon([(0, 0), (4, 0), (4, 4), (0, 4)], [[(1, 1), (1, 2), (2, 2), (2, 1)]])
    ring = W.bridged_ring(p)
    assert ring[0] == ring[-1]
    # Shoelace area of the bridged ring equals outer minus hole (16 - 1).
    a = sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:])) / 2
    assert abs(a - 15) < 1e-9


def test_to_json_is_compact():
    p = Polygon([(0, 0), (0.01, 0), (0.01, 0.01), (0, 0.01)])
    out = W.to_json([p])
    assert out and out[0][0] == out[0][-1]
