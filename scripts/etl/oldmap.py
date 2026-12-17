"""Historical base map for the app's map: USGS 15-minute topographic sheets of Boston (c. 1893-1903) and New York (c. 1900).

Source: the USGS Historical Topographic Map Collection (HTMC). All USGS topographic maps are in
the public domain; USGS asks that it be credited as the source. The sheets are scanned and
georeferenced GeoTIFFs served from The National Map's public S3 bucket.

What this does, once, in CI:
  1. Download the pinned GeoTIFF sheets (one per 15' quadrangle, 2 x 2 around Boston).
  2. Warp each sheet to longitude/latitude (EPSG:4326) and keep only what lies inside its
     neatline, so the white collars, titles and legends never reach the mosaic. The neatline is
     the quadrangle's corner coordinates taken in the sheet's own datum, then moved to WGS 84.
  3. Mosaic the sheets onto one grid covering EXTENT. Pixels are square on screen: rows are
     stretched by 1/cos(latitude), matching the app's equirectangular projection.
  4. Write a pyramid of JPEG images and an index.json that says where each image goes.

Output (static/data/oldmap/):
  index.json
  z0.jpg                  the whole extent, small (loaded first)
  z1/<row>-<col>.jpg      tiles of a sharper level, and so on

index.json:
  {
    "attribution": "U.S. Geological Survey",
    "source": "...", "license": "Public domain (USGS)",
    "year": "1893-1903",
    "sheets": [{"name", "year", "url", "west", "south", "east", "north"}],
    "extent": {"west", "south", "east", "north"},
    "levels": [{"level", "width", "height", "pxPerDeg"}],   # pxPerDeg along longitude
    "images": [{"href", "level", "west", "south", "east", "north"}]
  }
A client draws level 0 always, then the smallest level whose pxPerDeg is at least the screen's
pixels per degree of longitude (times devicePixelRatio), loading only the tiles in view.

Run:  python scripts/etl/oldmap.py --out static/data/oldmap --cache .etl-cache/oldmap
      python scripts/etl/oldmap.py --city nyc --out static/data/cities/nyc/oldmap --cache .etl-cache/oldmap
      python scripts/etl/oldmap.py --discover   # list candidate sheets from the TNM API
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

ATTRIBUTION = "U.S. Geological Survey"
SOURCE = "USGS Historical Topographic Map Collection, 15-minute (1:62,500) quadrangles"
LICENSE = "Public domain (USGS)"
TNM_API = "https://tnmaccess.nationalmap.gov/api/v1/products"
S3 = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Maps/HistoricalTopo/GeoTIFF/MA/"

# The rail core and the inner Commuter Rail ring: Riverside to Lynn, Braintree to Malden.
EXTENT = (-71.50, 42.00, -70.75, 42.75)  # west, south, east, north: the subway and the inner Commuter Rail
CORE = (-71.25, 42.15, -70.90, 42.50)  # the city, covered by the pinned sheets alone
LAT0 = 42.36  # the app's projection centre; rows are stretched by 1 / cos(LAT0)
# Pixel width of the whole extent at each level. The scans hold roughly 15,000-18,000 pixels per
# degree, so the top level (6144 / 0.35 deg = 17,554 px/deg) is about full resolution.
WIDTHS = (2048, 4096, 10240)
TILE = 1024
QUALITY = 70


@dataclass(frozen=True)
class Sheet:
    name: str
    year: int
    file: str  # file name in the HTMC GeoTIFF folder
    west: float
    south: float
    east: float
    north: float
    href: str = ""  # full download address, when discovered rather than pinned

    @property
    def url(self) -> str:
        return self.href or S3 + self.file.replace(" ", "%20")


# Pinned editions, from the TNM products API (see --discover). 1903 for the two sheets that hold
# the city, so the Tremont Street subway (1897) and the Main Line Elevated (1901) are on them;
# the 1903 resurvey did not cover the southern pair, whose nearest editions are 1893-94.
SHEETS: tuple[Sheet, ...] = (
    Sheet("Boston", 1903, "MA_Boston_352497_1903_62500_geo.tif", -71.25, 42.25, -71.00, 42.50),
    Sheet("Boston Bay", 1903, "MA_Boston Bay_352517_1903_62500_geo.tif", -71.00, 42.25, -70.75, 42.50),
    Sheet("Dedham", 1894, "MA_Dedham_352573_1894_62500_geo.tif", -71.25, 42.00, -71.00, 42.25),
    Sheet("Abington", 1893, "MA_Abington_352424_1893_62500_geo.tif", -71.00, 42.00, -70.75, 42.25),
)


# New York: the five boroughs, from Tottenville to Pelham Bay and out to Jamaica. No sheets are pinned: the
# TNM API finds the 15-minute quadrangles (Harlem, Brooklyn, Staten Island, Paterson, Hempstead, Oyster Bay)
# and the edition nearest 1900 of each, the years of the first subway.
NYC_EXTENT = (-74.26, 40.49, -73.69, 40.92)
NYC_LAT0 = 40.735  # New York's projection centre in the app (src/lib/game/city/nyc.ts)

CITIES = {
    "boston": {"extent": EXTENT, "lat0": LAT0, "sheets": SHEETS, "prefer": 1903, "widths": WIDTHS},
    # 0.57 degrees across at about full resolution, like Boston's top level.
    "nyc": {"extent": NYC_EXTENT, "lat0": NYC_LAT0, "sheets": (), "prefer": 1900, "widths": (2048, 4096, 9984)},
}


# ---------------------------------------------------------------- pure helpers (tested)


def year_label(sheets) -> str:
    ys = sorted({s.year for s in sheets})
    return str(ys[0]) if len(ys) == 1 else f"{ys[0]}-{ys[-1]}"


def grid_shape(extent, width: int, lat0: float = LAT0) -> tuple[int, int, float, float]:
    """Height in rows and the x and y resolutions (degrees per pixel) for a grid `width` pixels
    wide over `extent`, with pixels square on screen in the app's equirectangular projection."""
    w, s, e, n = extent
    xres = (e - w) / width
    yres = xres * math.cos(math.radians(lat0))
    height = max(1, round((n - s) / yres))
    yres = (n - s) / height  # snap so the grid ends exactly on the north edge
    return height, width, xres, yres


def tile_grid(width: int, height: int, tile: int):
    """Tiles covering a width x height image, as (row, col, x0, y0, x1, y1) in pixels."""
    out = []
    for r, y0 in enumerate(range(0, height, tile)):
        for c, x0 in enumerate(range(0, width, tile)):
            out.append((r, c, x0, y0, min(x0 + tile, width), min(y0 + tile, height)))
    return out


def pixel_bounds(extent, width: int, height: int, x0, y0, x1, y1) -> dict:
    """Longitude/latitude bounds of a pixel rectangle of an image covering `extent`."""
    w, s, e, n = extent
    dx, dy = (e - w) / width, (n - s) / height
    r = lambda v: round(v, 7)  # noqa: E731 - ~1 cm, keeps index.json short
    return {"west": r(w + x0 * dx), "south": r(n - y1 * dy), "east": r(w + x1 * dx), "north": r(n - y0 * dy)}


def neatline(west, south, east, north, per_side: int = 16):
    """The quadrangle's border as a closed ring of (lon, lat), densified so it stays true after a
    datum shift."""
    pts = []
    for i in range(per_side):
        pts.append((west + (east - west) * i / per_side, south))
    for i in range(per_side):
        pts.append((east, south + (north - south) * i / per_side))
    for i in range(per_side):
        pts.append((east - (east - west) * i / per_side, north))
    for i in range(per_side):
        pts.append((west, north - (north - south) * i / per_side))
    pts.append(pts[0])
    return pts


def overlaps(a, b) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def pick_editions(items: list[dict], prefer: int = 1903, scale: str = "62500") -> list[dict]:
    """From TNM API items, keep one GeoTIFF per quadrangle: the edition nearest `prefer` (earlier
    wins a tie), then the lowest scan id, so the choice is stable."""
    best: dict[tuple, tuple] = {}
    for it in items:
        url = (it.get("urls") or {}).get("GeoTIFF") or it.get("downloadURL") or ""
        name = url.rsplit("/", 1)[-1].replace("%20", " ")
        parts = name.split("_")
        if not name.endswith("_geo.tif") or len(parts) < 5 or parts[-2] != scale:
            continue
        try:
            year, scan = int(parts[-3]), int(parts[-4])
        except ValueError:
            continue
        bb = it.get("boundingBox") or {}
        key = (bb.get("minX"), bb.get("minY"), bb.get("maxX"), bb.get("maxY"))
        rank = (abs(year - prefer), year, scan)
        if key not in best or rank < best[key][0]:
            best[key] = (rank, {"name": " ".join(parts[1:-4]), "year": year, "file": name,
                                "west": key[0], "south": key[1], "east": key[2], "north": key[3]})
    return [v[1] for _, v in sorted(best.items(), key=lambda kv: (-(kv[0][3] or 0), kv[0][0] or 0))]


def build_index(sheets, extent, levels: list[dict], images: list[dict]) -> dict:
    w, s, e, n = extent
    return {
        "attribution": ATTRIBUTION,
        "source": SOURCE,
        "license": LICENSE,
        "year": year_label(sheets),
        "sheets": [{"name": sh.name, "year": sh.year, "url": sh.url, "west": sh.west, "south": sh.south,
                    "east": sh.east, "north": sh.north} for sh in sheets],
        "extent": {"west": w, "south": s, "east": e, "north": n},
        "levels": levels,
        "images": images,
    }


# ---------------------------------------------------------------- I/O


def download(sheet: Sheet, cache: Path) -> Path:
    import requests

    cache.mkdir(parents=True, exist_ok=True)
    path = cache / sheet.file
    if path.exists() and path.stat().st_size > 0:
        return path
    tmp = path.with_suffix(".part")
    with requests.get(sheet.url, stream=True, timeout=300, headers={"User-Agent": "boston-express-etl"}) as r:
        r.raise_for_status()
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
    tmp.rename(path)
    print(f"  {sheet.name} {sheet.year}: {path.stat().st_size / 1e6:.1f} MB", flush=True)
    return path


def warp_into(mosaic, extent, xres, yres, sheet: Sheet, path: Path) -> int:
    """Warp one sheet onto the mosaic grid, writing only pixels inside its neatline. Returns the
    number of pixels written."""
    import numpy as np
    import rasterio
    from pyproj import CRS, Transformer
    from rasterio.enums import ColorInterp, Resampling
    from rasterio.features import geometry_mask
    from rasterio.transform import from_origin
    from rasterio.vrt import WarpedVRT
    from rasterio.windows import Window

    W, S, E, N = extent
    height, width = mosaic.shape[:2]
    with rasterio.open(path) as src:
        # The neatline's corners are in the sheet's own datum; move them to WGS 84.
        try:
            geodetic = CRS.from_wkt(src.crs.to_wkt()).geodetic_crs or CRS.from_epsg(4267)
        except Exception:  # pragma: no cover - a sheet without a usable CRS
            geodetic = CRS.from_epsg(4267)
        to_wgs = Transformer.from_crs(geodetic, CRS.from_epsg(4326), always_xy=True)
        ring = [to_wgs.transform(x, y) for x, y in neatline(sheet.west, sheet.south, sheet.east, sheet.north)]
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]

        # Window of the mosaic that holds this sheet (clipped to the mosaic).
        c0 = max(0, math.floor((min(xs) - W) / xres) - 1)
        c1 = min(width, math.ceil((max(xs) - W) / xres) + 1)
        r0 = max(0, math.floor((N - max(ys)) / yres) - 1)
        r1 = min(height, math.ceil((N - min(ys)) / yres) + 1)
        if c1 <= c0 or r1 <= r0:
            return 0

        palette = src.count == 1 and src.colorinterp[0] == ColorInterp.palette
        grid = from_origin(W, N, xres, yres)
        with WarpedVRT(src, crs="EPSG:4326", transform=grid, width=width, height=height,
                       resampling=Resampling.nearest if palette else Resampling.bilinear) as vrt:
            win = Window(c0, r0, c1 - c0, r1 - r0)
            data = vrt.read(window=win)
            valid = vrt.read_masks(1, window=win) > 0
        if palette:
            cmap = src.colormap(1)
            lut = np.zeros((256, 3), dtype=np.uint8)
            for k, v in cmap.items():
                lut[k] = v[:3]
            rgb = lut[data[0]]
        elif data.shape[0] >= 3:
            rgb = np.moveaxis(data[:3], 0, -1)
        else:
            rgb = np.repeat(data[0][..., None], 3, axis=-1)

    poly = {"type": "Polygon", "coordinates": [ring]}
    inside = geometry_mask([poly], out_shape=(r1 - r0, c1 - c0), invert=True,
                           transform=from_origin(W + c0 * xres, N - r0 * yres, xres, yres), all_touched=True)
    keep = inside & valid
    view = mosaic[r0:r1, c0:c1]
    view[keep] = rgb.astype("uint8")[keep]
    return int(keep.sum())


def build(out: Path, cache: Path, sheets=SHEETS, extent=EXTENT, widths=WIDTHS, tile=TILE,
          quality=QUALITY, paper=(232, 226, 208), lat0: float = LAT0) -> dict:
    import numpy as np
    from PIL import Image

    Image.MAX_IMAGE_PIXELS = None
    height, width, xres, yres = grid_shape(extent, max(widths), lat0)
    print(f"Mosaic {width} x {height}", flush=True)
    mosaic = np.empty((height, width, 3), dtype=np.uint8)
    mosaic[:] = paper
    for sh in sheets:
        if not overlaps((sh.west, sh.south, sh.east, sh.north), extent):
            continue
        try:
            path = download(sh, cache)
        except Exception as err:  # noqa: BLE001 - a missing outer sheet leaves plain paper, not a failed build
            if sh in SHEETS:
                raise
            print(f"  skipped {sh.name}: {err}", flush=True)
            continue
        n = warp_into(mosaic, extent, xres, yres, sh, path)
        print(f"  {sh.name}: {n} px", flush=True)

    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    full = Image.fromarray(mosaic)
    del mosaic
    levels, images = [], []
    for level, w in enumerate(sorted(widths)):
        h = max(1, round(height * w / width))
        img = full if w == width else full.resize((w, h), Image.LANCZOS)
        levels.append({"level": level, "width": w, "height": h, "pxPerDeg": round(w / (extent[2] - extent[0]), 1)})
        if level == 0:
            href = "z0.jpg"
            img.save(out / href, "JPEG", quality=quality, optimize=True, progressive=True)
            images.append({"href": href, "level": 0, **pixel_bounds(extent, w, h, 0, 0, w, h)})
            continue
        (out / f"z{level}").mkdir()
        for r, c, x0, y0, x1, y1 in tile_grid(w, h, tile):
            href = f"z{level}/{r}-{c}.jpg"
            img.crop((x0, y0, x1, y1)).save(out / href, "JPEG", quality=quality, optimize=True, progressive=True)
            images.append({"href": href, "level": level, **pixel_bounds(extent, w, h, x0, y0, x1, y1)})
        if img is not full:
            img.close()

    index = build_index(sheets, extent, levels, images)
    (out / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    total = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    for lv in levels:
        files = [out / im["href"] for im in images if im["level"] == lv["level"]]
        size = sum(f.stat().st_size for f in files)
        print(f"  level {lv['level']}: {lv['width']} x {lv['height']}, {len(files)} images, {size / 1e6:.2f} MB", flush=True)
    print(f"Wrote {len(images)} images, {total / 1e6:.1f} MB, to {out}", flush=True)
    return index


def sheets_for(extent=EXTENT, pinned=SHEETS, prefer: int = 1903) -> tuple:
    """The pinned sheets, plus the edition nearest 1903 of every other 15-minute quadrangle in
    `extent`, from the TNM products API. If the API can't be reached, the pinned sheets alone."""
    out = list(pinned)
    have = {(round(s.west, 3), round(s.south, 3)) for s in pinned}
    try:
        import requests

        w, s_, e, n = extent
        r = requests.get(TNM_API, params={"datasets": "Historical Topographic Maps", "bbox": f"{w},{s_},{e},{n}",
                                          "prodFormats": "GeoTIFF", "q": "62500", "max": 500, "outputFormat": "JSON"},
                         timeout=120)
        r.raise_for_status()
        items = r.json().get("items", [])
    except Exception as err:  # noqa: BLE001 - the city still builds from the pinned sheets
        print(f"  TNM API unavailable ({err}); using the pinned sheets only", flush=True)
        return tuple(out)
    urls = {}
    for it in items:
        u = (it.get("urls") or {}).get("GeoTIFF") or it.get("downloadURL") or ""
        urls[u.rsplit("/", 1)[-1].replace("%20", " ")] = u
    for ed in pick_editions(items, prefer=prefer):
        box = (ed["west"], ed["south"], ed["east"], ed["north"])
        if None in box or abs((box[2] - box[0]) - 0.25) > 0.01 or not overlaps(box, extent):
            continue
        if (round(box[0], 3), round(box[1], 3)) in have:
            continue
        have.add((round(box[0], 3), round(box[1], 3)))
        out.append(Sheet(ed["name"], ed["year"], ed["file"], *box, href=urls.get(ed["file"], "")))
        print(f"  found {ed['name']} {ed['year']}", flush=True)
    return tuple(out)


def discover(extent=EXTENT) -> None:
    import requests

    w, s, e, n = extent
    r = requests.get(TNM_API, params={"datasets": "Historical Topographic Maps", "bbox": f"{w},{s},{e},{n}",
                                      "prodFormats": "GeoTIFF", "q": "62500", "max": 500, "outputFormat": "JSON"},
                     timeout=120)
    r.raise_for_status()
    for ed in pick_editions(r.json().get("items", [])):
        print(json.dumps(ed))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", type=Path, default=Path("static/data/oldmap"))
    ap.add_argument("--cache", type=Path, default=Path(".etl-cache/oldmap"))
    ap.add_argument("--discover", action="store_true", help="list candidate sheets from the TNM API and exit")
    ap.add_argument("--city", choices=sorted(CITIES), default="boston")
    a = ap.parse_args(argv)
    c = CITIES[a.city]
    if a.discover:
        discover(c["extent"])
        return 0
    sheets = sheets_for(c["extent"], c["sheets"], c["prefer"])
    if not sheets:
        print("No sheets found; nothing built.", flush=True)
        return 1
    build(a.out, a.cache, sheets=sheets, extent=c["extent"], widths=c["widths"], lat0=c["lat0"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
