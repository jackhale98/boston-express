"""Draw the front page's hero map: today's subway, Silver Line and ferries on the 1903 USGS survey,
with one job's route marked, as on the Office map.

    python3 scripts/welcome/hero.py

Reads scripts/welcome/lines.json (from fetch-lines.mjs, run in CI) and the survey sheets in
static/data/oldmap/ (from scripts/etl/oldmap.py), and writes static/welcome/map-wide.jpg, map.jpg and map-small.jpg.
Needs Pillow, numpy and cairocffi; the labels use Big Shoulders Display if it is installed.
"""

import json
import math
import os
from pathlib import Path

import cairocffi as cairo
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OLD = ROOT / 'static/data/oldmap'
OUT = ROOT / 'static/welcome'

# The frame: central Boston from Allston to Winthrop, Charlestown to Savin Hill. Drawn in 1526 x 775
# units at SCALE times the pixels, so a wide desktop screen gets a sharp picture; the survey's finest
# sheets hold about twice that.
W, H = 1526, 775
SCALE = 2
WEST, NORTH = -71.152, 42.388
PPD_LON = W / 0.222  # pixels per degree of longitude
PPD_LAT = PPD_LON / math.cos(math.radians(42.345))
EAST, SOUTH = WEST + W / PPD_LON, NORTH - H / PPD_LAT

# The survey toned to the ledger paper, so the lines stay the loudest thing.
INK_TONE = np.array([118, 124, 104], float)
PAPER_TONE = np.array([209, 216, 187], float)

# The page's own colours.
INK = '#1f2a24'
PAPER = '#e3e8d6'
SIGNAL = '#2e6b3f'  # pick up
BRASS = '#a8822f'  # deliver

# The job on the front page: five hat boxes from Government Center to Babcock Street, straight out on the B.
JOB = {'route': 'Green-B', 'from': 'place-gover', 'to': 'place-babck'}


def x(lon):
	return (lon - WEST) * PPD_LON


def y(lat):
	return (NORTH - lat) * PPD_LAT


def hexrgb(h, a=1.0):
	h = h.lstrip('#')
	return (int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255, a)


def decode(poly):
	"""Google encoded polyline to [(lat, lon)]."""
	out, i, lat, lon = [], 0, 0, 0
	while i < len(poly):
		for which in (0, 1):
			shift = result = 0
			while True:
				b = ord(poly[i]) - 63
				i += 1
				result |= (b & 0x1F) << shift
				shift += 5
				if b < 0x20:
					break
			d = ~(result >> 1) if result & 1 else result >> 1
			if which == 0:
				lat += d
			else:
				lon += d
		out.append((lat / 1e5, lon / 1e5))
	return out


def survey():
	"""The level-2 survey sheets cut to the frame and toned."""
	index = json.loads((OLD / 'index.json').read_text())
	canvas = Image.new('L', (W * SCALE, H * SCALE), 255)
	for t in index['images']:
		if t['level'] != 2 or t['east'] <= WEST or t['west'] >= EAST or t['north'] <= SOUTH or t['south'] >= NORTH:
			continue
		img = Image.open(OLD / t['href']).convert('L')
		x0, x1, y0, y1 = x(t['west']) * SCALE, x(t['east']) * SCALE, y(t['north']) * SCALE, y(t['south']) * SCALE
		size = (max(1, round(x1 - x0)), max(1, round(y1 - y0)))
		canvas.paste(img.resize(size, Image.LANCZOS), (round(x0), round(y0)))
	g = np.asarray(canvas, float)[..., None] / 255
	g = np.clip((g - 0.08) / 0.82, 0, 1) ** 0.62  # lift the paper so the lines lead; the engraving stays legible
	return (INK_TONE + (PAPER_TONE - INK_TONE) * g).astype(np.uint8)


def path(ctx, pts):
	ctx.move_to(x(pts[0][1]), y(pts[0][0]))
	for lat, lon in pts[1:]:
		ctx.line_to(x(lon), y(lat))


def nearest(pts, lat, lon):
	return min(range(len(pts)), key=lambda i: (pts[i][0] - lat) ** 2 + ((pts[i][1] - lon) * 0.74) ** 2)


def main():
	data = json.loads((ROOT / 'scripts/welcome/lines.json').read_text())
	routes = {r['id']: r for r in data['routes']}
	stations = {s['id']: s for s in data['stations']}

	surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, W * SCALE, H * SCALE)
	ctx = cairo.Context(surface)
	ctx.scale(SCALE, SCALE)
	ctx.set_line_cap(cairo.LINE_CAP_ROUND)
	ctx.set_line_join(cairo.LINE_JOIN_ROUND)

	def stroke_shapes(r, width, colour, dash=None, casing=None, longest=False):
		shapes = r['shapes']
		if longest:  # one wake per boat route: overlapping sailings would fill the dashes in
			shapes = [max(shapes, key=lambda s: len(decode(s)))] if shapes else []
		for s in shapes:
			pts = decode(s)
			if longest:
				# A boat that sails out and back retraces its wake, which fills the dashes in: draw it to the turn.
				far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + ((pts[i][1] - pts[0][1]) * 0.74) ** 2)
				pts = pts[: far + 1]
			if casing:
				path(ctx, pts)
				ctx.set_source_rgba(*hexrgb(casing[1], 0.9))
				ctx.set_line_width(width + casing[0])
				ctx.set_dash([])
				ctx.stroke()
			path(ctx, pts)
			ctx.set_source_rgba(*hexrgb(colour))
			ctx.set_line_width(width)
			ctx.set_dash(dash or [])
			ctx.stroke()
		ctx.set_dash([])

	# Ferries under everything, dashed like their wakes; then the Silver Line; then rail.
	for r in data['routes']:
		if r['mode'] == 'ferry':
			stroke_shapes(r, 2.4, r['color'], dash=[10, 8], longest=True)
	for r in data['routes']:
		if r['mode'] == 'silver':
			stroke_shapes(r, 4.2, r['color'], casing=(2.4, PAPER))
	for r in data['routes']:
		if r['mode'] in ('subway', 'light'):
			stroke_shapes(r, 5.4, r['color'], casing=(2.6, PAPER))

	# Stations: rail and Silver Line stops as the app draws them, landings as small rings.
	for s in data['stations']:
		modes = {routes[r]['mode'] for r in s['routes']}
		cx, cy = x(s['lon']), y(s['lat'])
		if not (-10 < cx < W + 10 and -10 < cy < H + 10):
			continue
		ctx.arc(cx, cy, 4.6 if modes & {'subway', 'light'} else 3.6, 0, 2 * math.pi)
		ctx.set_source_rgba(*hexrgb('#ffffff'))
		ctx.fill_preserve()
		ctx.set_source_rgba(*hexrgb(INK))
		ctx.set_line_width(1.8)
		ctx.stroke()

	# The job: the stretch of the B it rides, drawn bold on an ink casing, with pick-up and delivery rings.
	a, b = stations[JOB['from']], stations[JOB['to']]
	best = None
	for s in routes[JOB['route']]['shapes']:
		pts = decode(s)
		i, j = nearest(pts, a['lat'], a['lon']), nearest(pts, b['lat'], b['lon'])
		seg = pts[min(i, j) : max(i, j) + 1]
		if best is None or len(seg) > len(best):
			best = seg
	path(ctx, best)
	ctx.set_source_rgba(*hexrgb(INK))
	ctx.set_line_width(13)
	ctx.stroke()
	path(ctx, best)
	ctx.set_source_rgba(*hexrgb(routes[JOB['route']]['color']))
	ctx.set_line_width(8)
	ctx.stroke()

	font = 'Big Shoulders Display Thin'  # how the static font files name their family; the bold face is the 700 weight
	for st, colour, words, dx, dy, align in (
		(a, SIGNAL, 'Pick up', -44, -14, 'center'),
		(b, BRASS, 'Deliver', 0, 34, 'center')
	):
		cx, cy = x(st['lon']), y(st['lat'])
		ctx.arc(cx, cy, 11, 0, 2 * math.pi)
		ctx.set_source_rgba(*hexrgb('#ffffff'))
		ctx.fill_preserve()
		ctx.set_source_rgba(*hexrgb(colour))
		ctx.set_line_width(5)
		ctx.stroke()
		ctx.select_font_face(font, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
		ctx.set_font_size(23)
		ext = ctx.text_extents(words)
		xb, _yb, tw = ext[0], ext[1], ext[2]
		tx = cx + dx - (tw / 2 + xb if align == 'center' else 0)
		ty = cy + dy
		ctx.move_to(tx, ty)
		ctx.text_path(words)
		ctx.set_source_rgba(*hexrgb(PAPER))
		ctx.set_line_width(5)
		ctx.stroke_preserve()
		ctx.set_source_rgba(*hexrgb(colour))
		ctx.fill()

	surface.flush()
	buf = np.ndarray((H * SCALE, W * SCALE, 4), np.uint8, surface.get_data())
	bgra = buf.astype(float) / 255
	alpha = bgra[..., 3:4]
	over = bgra[..., [2, 1, 0]]  # premultiplied colour
	base = survey().astype(float) / 255
	out = (over + base * (1 - alpha)) * 255
	img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
	# Three sizes for srcset: wide screens, ordinary ones and phones.
	for name, width, q in (('map-wide.jpg', W * SCALE, 74), ('map.jpg', W, 80), ('map-small.jpg', W // 2, 80)):
		out_img = img if width == img.width else img.resize((width, round(width * H / W)), Image.LANCZOS)
		out_img.save(OUT / name, quality=q, optimize=True, progressive=True)
		print('wrote', name, out_img.size, os.path.getsize(OUT / name))


if __name__ == '__main__':
	main()
