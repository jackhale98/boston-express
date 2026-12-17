import json
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import oldmap  # noqa: E402
from oldmap import Sheet, grid_shape, neatline, pick_editions, pixel_bounds, tile_grid, year_label  # noqa: E402


def test_grid_shape_square_pixels_on_screen():
    h, w, xres, yres = grid_shape((-71.25, 42.15, -70.90, 42.50), 1000, lat0=42.36)
    assert w == 1000
    assert xres == pytest.approx(0.35 / 1000)
    # Rows are stretched so a pixel is square once longitude is scaled by cos(lat0).
    assert yres == pytest.approx(xres * math.cos(math.radians(42.36)), rel=2e-3)
    assert h * yres == pytest.approx(0.35)


def test_tile_grid_covers_image_once():
    tiles = tile_grid(2500, 1100, 1024)
    assert len(tiles) == 3 * 2
    area = sum((x1 - x0) * (y1 - y0) for _, _, x0, y0, x1, y1 in tiles)
    assert area == 2500 * 1100
    assert tiles[-1] == (1, 2, 2048, 1024, 2500, 1100)


def test_pixel_bounds_edges_and_middle():
    ext = (-71.0, 42.0, -70.0, 43.0)
    assert pixel_bounds(ext, 100, 50, 0, 0, 100, 50) == {"west": -71.0, "south": 42.0, "east": -70.0, "north": 43.0}
    b = pixel_bounds(ext, 100, 50, 50, 0, 100, 25)  # top-right quarter
    assert b == {"west": -70.5, "south": 42.5, "east": -70.0, "north": 43.0}


def test_tiles_join_without_gaps():
    ext = (-71.25, 42.15, -70.90, 42.50)
    tiles = tile_grid(4096, 5543, 1024)
    bounds = {(r, c): pixel_bounds(ext, 4096, 5543, *t) for r, c, *t in tiles}
    for (r, c), b in bounds.items():
        if (r, c + 1) in bounds:
            assert b["east"] == bounds[(r, c + 1)]["west"]
        if (r + 1, c) in bounds:
            assert b["south"] == bounds[(r + 1, c)]["north"]


def test_neatline_is_closed_and_on_the_border():
    ring = neatline(-71.25, 42.25, -71.0, 42.5, per_side=4)
    assert ring[0] == ring[-1]
    assert len(ring) == 17
    for x, y in ring:
        on_x = x in (-71.25, -71.0)
        on_y = y in (42.25, 42.5)
        assert on_x or on_y


def test_year_label():
    assert year_label([Sheet("a", 1903, "f", 0, 0, 1, 1), Sheet("b", 1893, "f", 0, 0, 1, 1)]) == "1893-1903"
    assert year_label([Sheet("a", 1903, "f", 0, 0, 1, 1)]) == "1903"


def _item(file, bbox):
    return {"urls": {"GeoTIFF": oldmap.S3 + file.replace(" ", "%20")},
            "boundingBox": dict(zip(("minX", "minY", "maxX", "maxY"), bbox))}


def test_pick_editions_nearest_year_then_lowest_scan():
    boston = (-71.25, 42.25, -71.0, 42.5)
    dedham = (-71.25, 42.0, -71.0, 42.25)
    items = [
        _item("MA_Boston_352501_1893_62500_geo.tif", boston),
        _item("MA_Boston_352504_1903_62500_geo.tif", boston),
        _item("MA_Boston_352497_1903_62500_geo.tif", boston),
        _item("MA_Dedham_352583_1919_62500_geo.tif", dedham),
        _item("MA_Dedham_352576_1894_62500_geo.tif", dedham),
        _item("MA_Dedham_352573_1894_62500_geo.tif", dedham),
        _item("MA_Blue Hills_350022_1936_24000_geo.tif", dedham),  # other scale: ignored
    ]
    picked = pick_editions(items, prefer=1903)
    assert [p["file"] for p in picked] == ["MA_Boston_352497_1903_62500_geo.tif", "MA_Dedham_352573_1894_62500_geo.tif"]
    assert picked[1]["name"] == "Dedham" and picked[1]["year"] == 1894


def test_pinned_sheets_tile_the_extent():
    w, s, e, n = oldmap.EXTENT
    for lon in (w + 0.001, -71.0005, -70.9995, e - 0.001):
        for lat in (s + 0.001, 42.2495, 42.2505, n - 0.001):
            hits = [sh for sh in oldmap.SHEETS if sh.west <= lon < sh.east and sh.south <= lat < sh.north]
            assert len(hits) == 1, (lon, lat)
    assert all(sh.url.startswith("https://prd-tnm.s3.amazonaws.com/") and " " not in sh.url for sh in oldmap.SHEETS)


# ---------------------------------------------------------------- end to end, on made-up sheets

# These need the GDAL stack (requirements-oldmap.txt); the nightly Almanac job skips them.
needs_gdal = pytest.mark.skipif(
    any(__import__("importlib").util.find_spec(m) is None for m in ("rasterio", "pyproj", "PIL", "numpy")),
    reason="rasterio, pyproj, Pillow and numpy are only installed for the base-map job",
)


def _fake_sheet(path: Path, quad, colour, collar=0.02, px_per_deg=400):
    """A WGS 84 GeoTIFF of a quadrangle plus a white collar around it: the map inside the
    neatline is `colour`, the collar is white."""
    import numpy as np
    import rasterio
    from rasterio.transform import from_origin

    w, s, e, n = quad
    W, S, E, N = w - collar, s - collar, e + collar, n + collar
    cols, rows = round((E - W) * px_per_deg), round((N - S) * px_per_deg)
    data = np.full((3, rows, cols), 255, dtype=np.uint8)
    c0, c1 = round(collar * px_per_deg), cols - round(collar * px_per_deg)
    r0, r1 = round(collar * px_per_deg), rows - round(collar * px_per_deg)
    for b in range(3):
        data[b, r0:r1, c0:c1] = colour[b]
    with rasterio.open(path, "w", driver="GTiff", width=cols, height=rows, count=3, dtype="uint8",
                       crs="EPSG:4326", transform=from_origin(W, N, 1 / px_per_deg, 1 / px_per_deg)) as dst:
        dst.write(data)


@needs_gdal
def test_build_end_to_end(tmp_path):
    import numpy as np
    from PIL import Image

    cache = tmp_path / "cache"
    cache.mkdir()
    sheets = (
        Sheet("West", 1903, "west.tif", -71.2, 42.3, -71.1, 42.4),
        Sheet("East", 1894, "east.tif", -71.1, 42.3, -71.0, 42.4),
    )
    _fake_sheet(cache / "west.tif", (-71.2, 42.3, -71.1, 42.4), (200, 40, 40))
    _fake_sheet(cache / "east.tif", (-71.1, 42.3, -71.0, 42.4), (40, 40, 200))
    out = tmp_path / "oldmap"
    extent = (-71.22, 42.28, -70.98, 42.42)  # a little wider than the sheets
    index = oldmap.build(out, cache, sheets=sheets, extent=extent, widths=(120, 480), tile=256, quality=95)

    saved = json.loads((out / "index.json").read_text())
    assert saved == index
    assert saved["attribution"] == "U.S. Geological Survey"
    assert saved["year"] == "1894-1903"
    assert [lv["width"] for lv in saved["levels"]] == [120, 480]
    assert saved["images"][0] == {"href": "z0.jpg", "level": 0, "west": -71.22, "south": 42.28, "east": -70.98, "north": 42.42}
    assert {im["href"] for im in saved["images"] if im["level"] == 1} == {f"z1/{r}-{c}.jpg" for r in range(2) for c in range(2)}
    for im in saved["images"]:
        assert (out / im["href"]).is_file()

    z0 = np.asarray(Image.open(out / "z0.jpg").convert("RGB")).astype(int)
    h, w = z0.shape[:2]

    def at(lon, lat):
        x = int((lon - extent[0]) / (extent[2] - extent[0]) * w)
        y = int((extent[3] - lat) / (extent[3] - extent[1]) * h)
        return z0[y, x]

    assert at(-71.15, 42.35)[0] > 150 and at(-71.15, 42.35)[2] < 100  # red sheet
    assert at(-71.05, 42.35)[2] > 150 and at(-71.05, 42.35)[0] < 100  # blue sheet
    # Outside the neatlines: paper, never the white collar.
    paper = at(-71.21, 42.29)
    assert abs(paper[0] - 232) < 12 and abs(paper[2] - 208) < 12
    assert not (paper > 245).all()


@needs_gdal
def test_build_replaces_old_output(tmp_path):
    cache = tmp_path / "cache"
    cache.mkdir()
    sheets = (Sheet("Only", 1903, "only.tif", -71.2, 42.3, -71.1, 42.4),)
    _fake_sheet(cache / "only.tif", (-71.2, 42.3, -71.1, 42.4), (90, 90, 90))
    out = tmp_path / "oldmap"
    (out / "z3").mkdir(parents=True)
    (out / "z3" / "stale.jpg").write_bytes(b"x")
    oldmap.build(out, cache, sheets=sheets, extent=(-71.2, 42.3, -71.1, 42.4), widths=(64,), tile=64)
    assert not (out / "z3").exists()
    assert sorted(p.name for p in out.iterdir()) == ["index.json", "z0.jpg"]


@needs_gdal
def test_projected_nad27_sheet_loses_its_collar(tmp_path):
    """Real sheets are in their own datum and often a projected CRS. Paint a UTM / NAD27 raster
    grey inside the quadrangle (in NAD27 terms) and white outside: after warping, no white may
    show inside the mosaic, and the sheet must reach close to its neatline."""
    import numpy as np
    import rasterio
    from PIL import Image
    from pyproj import Transformer
    from rasterio.transform import from_origin

    quad = (-71.2, 42.3, -71.1, 42.4)
    to_utm = Transformer.from_crs("EPSG:4267", "EPSG:26719", always_xy=True)
    to_geo = Transformer.from_crs("EPSG:26719", "EPSG:4267", always_xy=True)
    xs, ys = zip(*[to_utm.transform(x, y) for x, y in neatline(*quad)])
    x0, y1 = min(xs) - 1500, max(ys) + 1500
    res = 20.0
    cols, rows = int((max(xs) + 1500 - x0) / res), int((y1 - (min(ys) - 1500)) / res)
    gx, gy = np.meshgrid(x0 + (np.arange(cols) + 0.5) * res, y1 - (np.arange(rows) + 0.5) * res)
    lon, lat = to_geo.transform(gx, gy)
    inside = (lon >= quad[0]) & (lon <= quad[2]) & (lat >= quad[1]) & (lat <= quad[3])
    data = np.where(inside, 120, 255).astype(np.uint8)
    cache = tmp_path / "cache"
    cache.mkdir()
    with rasterio.open(cache / "utm.tif", "w", driver="GTiff", width=cols, height=rows, count=3, dtype="uint8",
                       crs="EPSG:26719", transform=from_origin(x0, y1, res, res)) as dst:
        for b in (1, 2, 3):
            dst.write(data, b)

    out = tmp_path / "oldmap"
    oldmap.build(out, cache, sheets=(Sheet("UTM", 1903, "utm.tif", *quad),), extent=quad, widths=(300,), quality=95)
    z0 = np.asarray(Image.open(out / "z0.jpg").convert("L")).astype(int)
    assert (z0 > 235).mean() < 0.002  # no collar
    grey = (abs(z0 - 120) < 25).mean()
    assert grey > 0.93  # the map fills the frame apart from a datum-shift sliver of paper
