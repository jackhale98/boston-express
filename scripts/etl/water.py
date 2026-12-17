"""Water and sea polygons for the app's map, from OpenStreetMap via the Overpass API.

Output: a JSON array of rings, each ring an array of [lon, lat]. Holes (islands) are joined to
their outer ring with a zero-width bridge, so a single path drawn with the default nonzero fill
leaves islands unfilled. The map draws each ring as one closed path.
"""

from __future__ import annotations

import json
import time

import requests
from shapely.geometry import LineString, MultiPolygon, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import polygonize, unary_union

BBOX = (42.20, -71.30, 42.50, -70.85)  # south, west, north, east
ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
WATER_TAGS = {("natural", "water"), ("natural", "bay"), ("waterway", "riverbank"), ("natural", "strait")}


def query(bbox=BBOX) -> str:
    s, w, n, e = bbox
    b = f"({s},{w},{n},{e})"
    return f"""[out:json][timeout:180];
(
  way["natural"="water"]{b};
  relation["natural"="water"]{b};
  way["natural"="bay"]{b};
  relation["natural"="bay"]{b};
  way["waterway"="riverbank"]{b};
  way["natural"="coastline"]{b};
);
out geom;"""


def fetch(bbox=BBOX) -> dict:
    last = None
    for url in ENDPOINTS:
        for attempt in range(3):
            try:
                r = requests.post(url, data={"data": query(bbox)}, timeout=240, headers={"User-Agent": "boston-express-etl"})
                if r.status_code == 200:
                    return r.json()
                last = RuntimeError(f"{url} returned {r.status_code}")
            except requests.RequestException as e:  # pragma: no cover - network
                last = e
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"Overpass unavailable: {last}")


def _line(geom) -> LineString | None:
    pts = [(p["lon"], p["lat"]) for p in geom or []]
    return LineString(pts) if len(pts) >= 2 else None


def _is_water(tags: dict) -> bool:
    return any(tags.get(k) == v for k, v in WATER_TAGS)


def sea_from_coastline(lines: list[LineString], frame: Polygon) -> list[Polygon]:
    """Coastline ways have land on the left, water on the right. Split the frame by the coastline
    and keep the faces that contain a point just to the right of a coastline segment."""
    if not lines:
        return []
    from shapely import STRtree
    from shapely.geometry import Point

    clipped = [c for ln in lines if not (c := ln.intersection(frame)).is_empty]
    faces = list(polygonize(unary_union([*clipped, frame.exterior])))
    if not faces:
        return []
    right, left = [], []
    eps = 0.00005  # a few metres either side of the line
    for ln in lines:
        coords = list(ln.coords)
        for (x1, y1), (x2, y2) in zip(coords, coords[1:]):
            dx, dy = x2 - x1, y2 - y1
            d = (dx * dx + dy * dy) ** 0.5
            if d == 0:
                continue
            mx, my = (x1 + x2) / 2, (y1 + y2) / 2
            right.append(Point(mx + dy / d * eps, my - dx / d * eps))
            left.append(Point(mx - dy / d * eps, my + dx / d * eps))
    tree = STRtree(faces)
    score = [0] * len(faces)
    for pts, w in ((right, 1), (left, -1)):
        for p in pts:
            for i in tree.query(p, predicate="within"):
                score[int(i)] += w
    return [f for f, s in zip(faces, score) if s > 0]


def polygons(osm: dict, bbox=BBOX) -> list[Polygon]:
    s, w, n, e = bbox
    frame = box(w, s, e, n)
    polys: list[Polygon] = []
    coast: list[LineString] = []
    for el in osm.get("elements", []):
        tags = el.get("tags", {})
        if el["type"] == "way":
            ln = _line(el.get("geometry"))
            if ln is None:
                continue
            if tags.get("natural") == "coastline":
                coast.append(ln)
            elif _is_water(tags) and ln.is_ring and len(ln.coords) >= 4:
                polys.append(Polygon(ln.coords))
        elif el["type"] == "relation" and _is_water(tags):
            outers = [l for m in el.get("members", []) if m.get("role") == "outer" and (l := _line(m.get("geometry")))]
            inners = [l for m in el.get("members", []) if m.get("role") == "inner" and (l := _line(m.get("geometry")))]
            outer = unary_union(list(polygonize(unary_union(outers)))) if outers else None
            if outer is None or outer.is_empty:
                continue
            if inners:
                outer = outer.difference(unary_union(list(polygonize(unary_union(inners)))))
            polys.extend(_parts(outer))
    polys.extend(sea_from_coastline(coast, frame))
    merged = unary_union([p.buffer(0) for p in polys if p.is_valid or p.buffer(0).is_valid])
    return [p for p in _parts(merged.intersection(frame)) if not p.is_empty]


def _parts(g) -> list[Polygon]:
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, MultiPolygon):
        return list(g.geoms)
    return [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon)]


def bridged_ring(p: Polygon) -> list[tuple[float, float]]:
    """One ring that walks the exterior counter-clockwise and each hole clockwise, joined by
    zero-width bridges, so nonzero fill leaves the holes empty."""
    p = orient(p, sign=1.0)
    ring = list(p.exterior.coords)[:-1]
    for hole in p.interiors:
        h = list(hole.coords)[:-1]
        best = None
        for i, (rx, ry) in enumerate(ring):
            for j, (hx, hy) in enumerate(h):
                d = (rx - hx) ** 2 + (ry - hy) ** 2
                if best is None or d < best[0]:
                    best = (d, i, j)
        _, i, j = best
        loop = h[j:] + h[:j] + [h[j]]
        ring = ring[: i + 1] + loop + ring[i:]
    return ring + [ring[0]]


def to_json(polys: list[Polygon], max_bytes=300_000, min_area=2e-7) -> list:
    tol = 0.0002
    while True:
        out = []
        for p in polys:
            q = p.simplify(tol, preserve_topology=True)
            for part in _parts(q):
                if part.area < min_area:
                    continue
                out.append([[round(x, 5), round(y, 5)] for x, y in bridged_ring(part)])
        size = len(json.dumps(out, separators=(",", ":")))
        if size <= max_bytes or tol > 0.005:
            return out
        tol *= 1.6
        min_area *= 1.5
