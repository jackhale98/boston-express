"""New York's water, for the app's map: from the US Census Bureau's county water areas (TIGER/Line, public
domain), which come as one small file a county.

Output: static/data/cities/nyc/water.json, in the same form as Boston's (see water.py). The city is drawn
closely; the suburbs the railroads run to (Montauk, New Haven, Poughkeepsie) only as closely as a wide view
needs. Shores hardly move, so this is run by hand, not nightly:

    pip install shapely requests pyshp
    python scripts/etl/nyc_water.py --out static/data/cities/nyc/water.json
"""

from __future__ import annotations

import argparse
import io
import json
import time
import zipfile
from pathlib import Path

import requests
from shapely.geometry import Polygon, box, shape
from shapely.ops import unary_union

import water as W

# The last year with Connecticut by its old counties.
URL = "https://www2.census.gov/geo/tiger/TIGER2021/AREAWATER/tl_2021_{}_areawater.zip"
COUNTIES = [
    # New York: the five boroughs, Long Island, the Hudson valley
    "36005", "36047", "36061", "36081", "36085", "36059", "36103", "36119", "36087", "36071", "36079", "36027", "36111",
    # Connecticut's shore, and New Jersey across the harbor and down the coast
    "09001", "09009", "09007", "09011", "34017", "34003", "34013", "34039", "34023", "34025", "34031", "34027", "34029", "34035",
]  # fmt: skip
FRAME = box(-74.60, 40.05, -71.80, 41.90)
CITY = box(-74.27, 40.48, -73.68, 40.95)
# (how far a shore may move, the smallest water kept), in degrees: 0.0001 is about 10 m.
CLOSE = (0.0003, 3e-6)
WIDE = (0.0018, 6e-5)


def read(raw: bytes) -> list[Polygon]:
    import shapefile  # pyshp

    z = zipfile.ZipFile(io.BytesIO(raw))
    part = {n.rsplit(".", 1)[1]: io.BytesIO(z.read(n)) for n in z.namelist() if n.endswith((".shp", ".shx", ".dbf"))}
    return [shape(s.__geo_interface__).buffer(0) for s in shapefile.Reader(**part).shapes()]


def county(code: str, cache: Path | None) -> bytes:
    kept = cache / f"{code}.zip" if cache else None
    if kept and kept.exists():
        return kept.read_bytes()
    for attempt in range(4):
        r = requests.get(URL.format(code), timeout=60)
        if r.status_code == 200:
            if kept:
                kept.parent.mkdir(parents=True, exist_ok=True)
                kept.write_bytes(r.content)
            return r.content
        time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"county {code}: {r.status_code}")


def with_ocean(water, frame: Polygon):
    """County waters end three miles out. What lies beyond them, along the frame's south-eastern corner, is ocean."""
    corner = box(frame.bounds[2] - 0.01, frame.bounds[1], frame.bounds[2], frame.bounds[1] + 0.01)
    beyond = [p for p in W._parts(frame.difference(water)) if p.intersects(corner)]
    # A hair wider, so it joins the waters it touches.
    return unary_union([water, *(p.buffer(1e-6) for p in beyond)]).intersection(frame)


def thin(water, within, look):
    tol, least = look
    parts = []
    for p in W._parts(water.intersection(within)):
        if p.area < least:
            continue
        # Islands too small to see go with the detail.
        kept = Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area >= least])
        parts.extend(W._parts(kept.simplify(tol, preserve_topology=True).buffer(0)))
    return parts


def build(polys: list[Polygon], frame=FRAME, city=CITY) -> list:
    water = with_ocean(unary_union(polys).intersection(frame), frame)
    # The two overlap a little, so no seam is drawn where they meet.
    near = thin(water, city.buffer(0.002), CLOSE)
    far = thin(water, frame.difference(city), WIDE)
    joined = unary_union([*near, *far])
    return [[[round(x, 4), round(y, 4)] for x, y in W.bridged_ring(p)] for p in W._parts(joined) if p.area >= CLOSE[1]]


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--cache", type=Path)
    a = ap.parse_args()
    rings = build([p for c in COUNTIES for p in read(county(c, a.cache))])
    text = json.dumps(rings, separators=(",", ":"))
    a.out.write_text(text)
    print(f"{len(rings)} waters, {sum(map(len, rings))} points, {len(text) / 1024:.0f} KB")
