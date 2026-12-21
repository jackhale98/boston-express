// Shared scene for the four style boards. Units: 1u = 3 px (120 x 240 grid).
// Every style draws the same primitives; only the rendering changes.

export function buildScene(opts = {}) {
  const NY = opts.city === 'nyc';
  const SLAB = NY ? 'slabNY' : 'slab';
  const groups = [];
  let cur = null;
  const G = (id, outline = false) => { cur = { id, outline, prims: [] }; groups.push(cur); return cur; };
  const R = (x, y, w, h, c, o = {}) => cur.prims.push({ t: 'r', x, y, w, h, c, ...o });
  const P = (pts, c, o = {}) => cur.prims.push({ t: 'p', pts, c, ...o });
  const E = (cx, cy, rx, ry, c, o = {}) => cur.prims.push({ t: 'e', cx, cy, rx, ry, c, ...o });
  const L = (pts, c, w = 0.4, o = {}) => cur.prims.push({ t: 'l', pts, c, w, ...o });
  const S = (o) => cur.prims.push({ t: 's', ...o }); // special (sign text, person sprite)

  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

  // ---------- helpers ----------
  const shiftGroup = (g, dx) => {
    for (const pr of g.prims) {
      if (pr.t === 'r') pr.x += dx;
      else if (pr.t === 'e') pr.cx += dx;
      else if (pr.pts) pr.pts = pr.pts.map(([x, y]) => [x + dx, y]);
    }
  };
  const tinCeiling = (x, y, w, gaps = []) => {
    R(x, y, w, 2.2, 'tin');
    for (let xx = x + 0.6; xx < x + w - 1; xx += 2) R(xx, y + 0.6, 1, 1, 'tinDk', { tex: 1 });
    for (const [gx, gw] of gaps) { R(x + gx, y, gw, 2.2, 'tinGap', { tex: 1 }); L([[x + gx + 0.6, y], [x + gx + 0.6, y + 2.2]], 'tinDk', 0.4, { tex: 1 }); L([[x + gx + gw - 1.2, y], [x + gx + gw - 1.2, y + 2.2]], 'tinDk', 0.4, { tex: 1 }); }
    R(x, y + 2.2, w, 0.6, 'tinDk', { tex: 1 });
  };
  const wallNY = (x, y, w, h, un = null) => {
    G('wall', false);
    R(x, y, w, h, 'nyBrick', { ol: 0 });
    if (un) for (const poly of un.raw) P(poly.map(([px, py]) => [x + px, y + py]), 'brickRaw', { ol: 0, tex: 1 });
    let row = 0;
    for (let yy = y + 5; yy < y + h - 1; yy += 2.5, row++) {
      L([[x, yy], [x + w, yy]], 'nyBrickDk', 0.3, { tex: 1 });
      for (let xx = x + (row % 2 ? 1.5 : 4); xx < x + w; xx += 5) L([[xx, yy - 2.5], [xx, yy]], 'nyBrickDk', 0.3, { tex: 1 });
    }
    tinCeiling(x, y, w, un ? un.gaps : []);
    if (un) R(x, y + h - 1.2, w * 0.45, 1.2, 'castIronDk', { tex: 1 });
    else R(x, y + h - 1.2, w, 1.2, 'castIronDk', { tex: 1 });
  };
  // Boston: wallpaper strips hung on bare plaster, panelling half fitted
  const paperStrip = (sx, top, sw, bottom, torn = false) => {
    if (!torn) {
      R(sx, top, sw, bottom - top, 'wallp', { tex: 1 });
      for (let xx = Math.ceil((sx - 1) / 3) * 3 + 1; xx < sx + sw - 0.5; xx += 3) if (xx >= sx) R(xx, top, 1, bottom - top, 'wallpS', { tex: 1 });
      L([[sx, top], [sx, bottom]], 'unfDk', 0.3, { tex: 1 });
      L([[sx + sw, top], [sx + sw, bottom]], 'unfDk', 0.3, { tex: 1 });
      L([[sx, bottom], [sx + sw, bottom]], 'unfDk', 0.3, { tex: 1 });
      return;
    }
    const b = top + (bottom - top) * 0.55;
    const pts = [[sx, top], [sx + sw, top], [sx + sw, b - 2], [sx + sw * 0.7, b + 1], [sx + sw * 0.45, b - 1], [sx + sw * 0.2, b + 2.2], [sx, b + 0.5]];
    P(pts, 'wallp', { tex: 1 });
    for (let xx = Math.ceil((sx - 1) / 3) * 3 + 1; xx < sx + sw - 0.5; xx += 3) if (xx >= sx) {
      const yb = xx < sx + sw * 0.3 ? b + 1.2 : xx < sx + sw * 0.6 ? b - 0.5 : b - 1.2;
      R(xx, top, 1, yb - top, 'wallpS', { tex: 1 });
    }
    // the curling corner
    L([...pts, pts[0]], 'unfDk', 0.3, { tex: 1 });
    P([[sx + sw * 0.7, b + 1], [sx + sw, b - 2], [sx + sw + 0.8, b + 1.4], [sx + sw * 0.8, b + 2.6]], 'paperBack');
  };
  const wallUnfinished = (x, y, w, h, flip = false) => {
    if (NY) return wallNY(x, y, w, h, flip
      ? { raw: [[[0, 3], [9, 3], [11, 9], [7, 15], [0, 14]], [[20, 20], [27, 18], [32, 21], [32, 32], [18, 32], [17, 26]]], gaps: [[6, 6], [22, 4]] }
      : { raw: [[[0, 16], [8, 14], [12, 20], [10, 32], [0, 32]], [[16, 3], [26, 3], [24, 9], [17, 10]]], gaps: [[12, 4], [24, 6]] });
    G('wall', false);
    R(x, y, w, h, 'plaster', { ol: 0 });
    const dado = y + h - 10;
    const strips = flip ? [[w - 12, false], [w - 6, false], [w - 18, true]] : [[0, false], [6, false], [12, true]];
    for (const [sx, torn] of strips) paperStrip(x + sx, y + 1, 6, dado, torn);
    // lath where the plaster is missing
    const lx = flip ? x + 2 : x + w - 12;
    R(lx, y + 4, 8, 6, 'lath', { tex: 1 });
    for (let yy = y + 5; yy < y + 10; yy += 1.4) L([[lx, yy], [lx + 8, yy]], 'unfDk', 0.35, { tex: 1 });
    // panelling half fitted, bare boards beyond
    const px0 = flip ? x + w * 0.5 : x, pw = w * 0.5;
    R(x, dado, w, 10, 'unf', { ol: 0 });
    for (let xx = x + 2; xx < x + w; xx += 3) L([[xx, dado], [xx, y + h]], 'unfDk', 0.3, { tex: 1 });
    R(px0, dado, pw, 10, 'panel', { ol: 0 });
    for (let i = 0; i < 2; i++) R(px0 + i * pw / 2 + 1, dado + 2, pw / 2 - 2, 5, 'panelDk', { tex: 1 });
    R(px0, dado - 0.4, pw, 1, 'panelLt', { tex: 1 });
    R(px0, y + h - 1, pw, 1, 'panelDk', { tex: 1 });
    R(x, y, w, 1, 'panel', { tex: 1 });
  };
  const wallFinished = (x, y, w, h) => {
    if (NY) return wallNY(x, y, w, h);
    G('wall', false);
    R(x, y, w, h, 'wallp', { ol: 0 });
    for (let sx = x + 1; sx < x + w - 0.5; sx += 3) R(sx, y, 1, h - 9, 'wallpS', { tex: 1 });
    R(x, y, w, 1, 'panel', { tex: 1 });
    R(x, y + h - 9, w, 9, 'panel', { ol: 0 });
    const n = Math.max(1, Math.round(w / 8)); const pw = w / n;
    for (let i = 0; i < n; i++) R(x + i * pw + 1, y + h - 7, pw - 2, 5, 'panelDk', { tex: 1 });
    R(x, y + h - 10, w, 1, 'panelLt', { tex: 1 });
    R(x, y + h - 1, w, 1, 'panelDk', { tex: 1 });
  };
  const wallBrick = (x, y, w, h, base = 'cellar', joint = 'cellarDk') => {
    G('wall', false);
    R(x, y, w, h, base, { ol: 0 });
    let row = 0;
    for (let yy = y + 3; yy < y + h; yy += 3, row++) {
      L([[x, yy], [x + w, yy]], joint, 0.3, { tex: 1 });
      for (let xx = x + (row % 2 ? 2 : 5); xx < x + w; xx += 6) L([[xx, yy], [xx, yy + 3 > y + h ? y + h : yy + 3]], joint, 0.3, { tex: 1 });
    }
  };
  const wallBoards = (x, y, w, h) => {
    G('wall', false);
    R(x, y, w, h, 'unf', { ol: 0 });
    for (let xx = x + 3; xx < x + w; xx += 3) L([[xx, y], [xx, y + h]], 'unfDk', 0.3, { tex: 1 });
  };
  const archPts = (x0, top, w, h) => {
    const r = w / 2, cx = x0 + r, cy = top + r, pts = [];
    for (let i = 0; i <= 12; i++) { const a = Math.PI + (Math.PI * i) / 12; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    pts.push([x0 + w, top + h], [x0, top + h]);
    return pts;
  };
  const windowArch = (x0, top, boarded = false) => {
    G('win', false);
    P(archPts(x0, top, 11, 15), boarded ? 'unfDk' : 'frameNY');
    P(archPts(x0 + 1, top + 1, 9, 13), 'glass', { tex: 1 });
    if (boarded) {
      L([[x0 + 2, top + 4], [x0 + 9, top + 13.5]], 'unfDk', 0.5, { tex: 1 });
      L([[x0 + 9, top + 4], [x0 + 2, top + 13.5]], 'unfDk', 0.5, { tex: 1 });
      return;
    }
    R(x0 + 5, top + 1, 1, 13, 'frameNY', { tex: 1 });
    R(x0 + 1, top + 5.5, 9, 0.8, 'frameNY', { tex: 1 });
    R(x0 + 1, top + 9.6, 9, 0.9, 'frameNY', { tex: 1 });
    L([[x0 + 1.8, top + 9], [x0 + 4, top + 6.8]], 'glassLt', 0.5, { tex: 1 });
    R(x0 + 4.3, top - 0.6, 2.4, 1.8, 'castIron');
    R(x0 - 1, top + 15, 13, 1, 'castIron');
  };
  const windowSash = (x0, top) => {
    if (NY) return windowArch(x0, top);
    G('win', false);
    R(x0, top, 11, 11, 'frame');
    R(x0 + 1, top + 1, 4, 4, 'glass', { tex: 1 }); R(x0 + 6, top + 1, 4, 4, 'glass', { tex: 1 });
    R(x0 + 1, top + 6, 4, 4, 'glass', { tex: 1 }); R(x0 + 6, top + 6, 4, 4, 'glass', { tex: 1 });
    L([[x0 + 1.6, top + 3.6], [x0 + 3.6, top + 1.6]], 'glassLt', 0.5, { tex: 1, noPx: 1 });
    L([[x0 + 6.6, top + 3.6], [x0 + 8.6, top + 1.6]], 'glassLt', 0.5, { tex: 1, noPx: 1 });
    R(x0 + 1, top + 1, 1, 1, 'glassLt', { tex: 1, noVec: 1 }); R(x0 + 6, top + 1, 1, 1, 'glassLt', { tex: 1, noVec: 1 });
    R(x0 - 1, top + 11, 13, 1, 'frame');
  };
  const person = (cx, foot, pose = 'stand') => {
    G('person', false);
    S({ kind: 'person', cx, foot, pose });
  };
  const crate = (x, y, w, h, mark = true) => {
    R(x, y, w, h, 'crate');
    R(x, y, w, 1, 'crateDk', { tex: 1 }); R(x, y + h - 1, w, 1, 'crateDk', { tex: 1 });
    R(x, y, 1, h, 'crateDk', { tex: 1 }); R(x + w - 1, y, 1, h, 'crateDk', { tex: 1 });
    L([[x + 1, y + h - 1], [x + w - 1, y + 1]], 'crateDk', 0.7, { tex: 1 });
    if (mark) R(x + w / 2 - 1, y + h / 2 + 0.4, 2, 1.2, 'ink', { tex: 1 });
  };
  const parcel = (x, y, w, h, c = 'kraft') => {
    R(x, y, w, h, c);
    L([[x + w / 2, y], [x + w / 2, y + h]], 'string', 0.3, { tex: 1, noPx: 1 });
    L([[x, y + h / 2], [x + w, y + h / 2]], 'string', 0.3, { tex: 1, noPx: 1 });
  };
  const ladder = (x1, y1, x2, y2, spread = 4, c = 'ladder') => {
    // rails from bottom (x1,y1) to top (x2,y2), second rail offset by spread in x
    G('ladder', false);
    L([[x1, y1], [x2, y2]], c, 0.9);
    L([[x1 + spread, y1], [x2 + spread, y2]], c, 0.9);
    const n = Math.floor(Math.abs(y1 - y2) / 3.5);
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 0.5);
      const xa = x1 + (x2 - x1) * t, ya = y1 + (y2 - y1) * t;
      L([[xa, ya], [xa + spread, ya]], c, 0.6);
    }
  };
  const dustSheet = (x, w, foot, h) => {
    G('sheet', true);
    P([[x, foot], [x + 1, foot - h * 0.55], [x + w * 0.18, foot - h * 0.92], [x + w * 0.5, foot - h], [x + w * 0.82, foot - h * 0.9], [x + w - 1, foot - h * 0.5], [x + w, foot]], 'sheet');
    P([[x + w * 0.62, foot - h * 0.85], [x + w * 0.82, foot - h * 0.9], [x + w - 1, foot - h * 0.5], [x + w, foot], [x + w * 0.7, foot]], 'sheet', { sh: 1 });
    L([[x + w * 0.3, foot - h * 0.85], [x + w * 0.24, foot]], 'sheetDk', 0.4, { tex: 1 });
    L([[x + w * 0.52, foot - h * 0.95], [x + w * 0.48, foot]], 'sheetDk', 0.4, { tex: 1 });
  };
  const paintPot = (x, foot) => {
    G('pot', true);
    R(x, foot - 3, 3, 3, 'metal');
    R(x, foot - 3, 3, 0.8, 'unfDk');
    L([[x + 0.3, foot - 3], [x + 1.5, foot - 4.5], [x + 2.7, foot - 3]], 'metal', 0.3);
  };

  // ---------- sky ----------
  G('sky'); R(0, 0, 120, 240, 'sky', { ol: 0 });

  // ---------- roof ----------
  if (!NY) {
  G('chimney', false);
  for (const cx of [32, 94]) {
    R(cx - 3, 2, 6, 10, 'stone'); R(cx - 4, 1, 8, 2, 'cornice');
    L([[cx - 3, 5], [cx + 3, 5]], 'stoneDk', 0.3, { tex: 1 }); L([[cx - 3, 8], [cx + 3, 8]], 'stoneDk', 0.3, { tex: 1 });
  }
  G('cresting', false);
  L([[26, 8], [100, 8]], 'iron', 0.5);
  for (let x = 28; x <= 98; x += 5) { L([[x, 8], [x, 10]], 'iron', 0.4); }
  for (const x of [26, 63, 100]) { L([[x, 10], [x, 5]], 'iron', 0.5); E(x, 5, 0.8, 0.8, 'iron'); }

  const O = [[9, 44], [14, 17], [26, 10], [100, 10], [112, 17], [117, 44]];
  const I = [[14, 44], [18.5, 19], [28, 14], [98, 14], [107.5, 19], [112, 44]];
  G('roof', false);
  P(O, 'slate');
  const lerp = (a, b, t) => a + (b - a) * t;
  // slate courses across the cut bands
  for (let y = 41; y > 19; y -= 2.5) {
    const to = (44 - y) / 27, ti = (44 - y) / 25;
    const xo = lerp(9, 14, to), xi = lerp(14, 18.5, ti);
    L([[xo, y], [xi, y]], 'slateLt', 0.35, { tex: 1 });
    L([[126 - xo, y], [126 - xi, y]], 'slateLt', 0.35, { tex: 1 });
  }
  L([[27, 12], [99, 12]], 'slateLt', 0.35, { tex: 1 });
  for (let x = 30; x < 98; x += 4) L([[x, 10], [x, 12]], 'slateLt', 0.3, { tex: 1 });
  for (let x = 32; x < 98; x += 4) L([[x, 12], [x, 14]], 'slateLt', 0.3, { tex: 1 });
  // curb mouldings at the slope break

  // attic interior (unfinished)
  G('attic', false);
  P(I, 'plaster');
  for (const [sx, torn] of [[38, false], [44, false], [50, true], [74, false], [80, true]]) paperStrip(sx, 14.5, 6, 41, torn);
  R(14.5, 41, 97, 3, 'unf', { ol: 0 });
  for (let x = 16; x < 111; x += 3) L([[x, 41], [x, 44]], 'unfDk', 0.3, { tex: 1 });
  G('attlath', false);
  R(84, 30, 6, 6, 'lath', { tex: 1 });
  for (let yy = 31; yy < 36; yy += 1.4) L([[84, yy], [90, yy]], 'unfDk', 0.35, { tex: 1 });
  // rafters on the slopes
  L([[16, 32], [20.5, 18.2]], 'unfDk', 0.6, { tex: 1 }); L([[110, 32], [105.5, 18.2]], 'unfDk', 0.6, { tex: 1 });
  // dormers in the back slope
  for (const cx of [29, 63, 97]) {
    G('dormer', false);
    P([[cx - 7, 21], [cx, 16], [cx + 7, 21]], 'slate');
    R(cx - 6, 21, 12, 13, 'slate');
    windowSash(cx - 5, 22);
  }
  ladder(46, 44, 48, 26, 4);
  dustSheet(66, 16, 44, 9);
  G('boards', true);
  P([[100, 44], [103.5, 27], [105, 27.3], [101.6, 44]], 'unfProp');
  P([[102.2, 44], [105.6, 29], [107, 29.4], [103.8, 44]], 'unfProp', { sh: 1 });
  paintPot(86, 44);

  // cornice
  G('cornice', false);
  R(7, 44, 112, 3, 'cornice');
  for (let x = 8; x < 118; x += 2) R(x, 46, 1, 1, 'stoneDk', { tex: 1 });
  } else {
    // flat roof: stair bulkhead, rooftop shed (the unfinished room), water tower
    G('bulkhead', false);
    R(16, 27, 16, 13, 'brick');
    for (let y = 29.5; y < 40; y += 2.5) L([[16, y], [32, y]], 'brickDk', 0.3, { tex: 1 });
    R(15, 25, 18, 2, 'castIronDk');
    R(19.5, 30.5, 6, 9.5, 'woodDk'); R(20.5, 31.5, 4, 3.4, 'wood', { tex: 1 }); R(20.5, 35.6, 4, 3.4, 'wood', { tex: 1 });
    E(24, 35.2, 0.4, 0.4, 'gilt', { tex: 1 });
    R(27.5, 30.5, 3, 3.4, 'glass');
    G('shedwall', false);
    R(37, 20, 46, 20, 'unf', { ol: 0 });
    for (let x = 40; x < 82; x += 3) L([[x, 20], [x, 40]], 'unfDk', 0.3, { tex: 1 });
    R(67, 24, 9, 8, 'unfDk'); R(68, 25, 7, 6, 'glass', { tex: 1 });
    L([[68, 25], [75, 31]], 'unfDk', 0.4, { tex: 1 }); L([[75, 25], [68, 31]], 'unfDk', 0.4, { tex: 1 });
    ladder(43, 40, 45, 22, 4);
    dustSheet(54, 12, 40, 9);
    G('shedboards', true);
    P([[70, 40], [74, 33], [75.4, 33.4], [71.6, 40]], 'unfProp');
    paintPot(76.5, 40);
    G('shedframe', false);
    P([[34, 20], [86, 20], [85, 17], [35, 17]], 'tarRoof');
    R(35.5, 20, 2, 20, 'wood'); R(82.5, 20, 2, 20, 'wood');
    G('tower', false);
    for (const [a, b] of [[[90, 40], [91.5, 25]], [[106, 40], [104.5, 25]], [[95.5, 40], [95.8, 25]], [[100.5, 40], [100.2, 25]]]) L([a, b], 'woodDk', 0.8);
    L([[90.8, 32.5], [104.9, 26.5]], 'woodDk', 0.45); L([[91.2, 26.5], [105.3, 32.5]], 'woodDk', 0.45);
    L([[90.2, 39], [105.5, 33.5]], 'woodDk', 0.45); L([[90.6, 33.5], [105.9, 39]], 'woodDk', 0.45);
    R(89, 24, 18, 1.5, 'woodDk');
    G('tank', true);
    R(90, 10, 16, 14, 'tank');
    for (let x = 92; x < 106; x += 2) L([[x, 10], [x, 24]], 'tankDk', 0.3, { tex: 1 });
    for (const y of [13, 17.5, 21.5]) R(90, y, 16, 0.7, 'iron', { tex: 1 });
    P([[88.6, 10.5], [107.4, 10.5], [98, 3.5]], 'tankRoof');
    E(98, 3, 0.8, 0.8, 'iron');
    G('cornice', false);
    R(5, 39.6, 116, 2.6, 'castIron');
    R(7, 42.2, 112, 4.8, 'castIronDk');
    for (let x = 9; x < 117; x += 6) P([[x, 42.2], [x + 2.2, 42.2], [x + 2.2, 44.6], [x + 1.4, 47], [x, 47]], 'castIron');
  }

  // ---------- rooms ----------
  // TOP FLOOR y 47-79: Parlour (13-79), unfinished (81-113)
  wallFinished(13, 47, 66, 32);
  windowSash(24, 51); windowSash(NY ? 52 : 58, 51);
  // picture in gilt frame between windows
  G('picture', false);
  R(42, 53, 9, 7, 'gilt'); R(43, 54, 7, 5, 'glass', { tex: 1 }); P([[43, 59], [45.5, 56], [47.5, 58], [50, 55.5], [50, 59]], 'green', { tex: 1 });
  if (NY) shiftGroup(cur, -3);
  // rug
  G('rug', true);
  R(16, 78, 34, 1, 'brick');
  R(18, 78, 30, 1, 'gilt', { tex: 1 }); R(20, 78, 26, 1, 'brick', { tex: 1 });
  // armchair (wingback) facing out
  G('armchair', true);
  P([[20, 73], [20, 64.5], [21.5, 63], [28.5, 63], [30, 64.5], [30, 73]], 'chair');
  R(17.5, 65.5, 3.5, 7, 'chair', { sh: 1 }); R(29, 65.5, 3.5, 7, 'chair', { sh: 1 });
  R(17, 69.5, 4.5, 6, 'chair'); R(28.5, 69.5, 4.5, 6, 'chair');
  R(21, 71.5, 8, 3, 'greenLt');
  R(17.5, 75, 15, 1.6, 'greenDk');
  R(18.5, 76.6, 1.2, 1.4, 'woodDk'); R(30.3, 76.6, 1.2, 1.4, 'woodDk');
  // buttons
  for (const bx of [23, 25, 27]) E(bx, 66.5, 0.35, 0.35, 'greenDk', { tex: 1 });
  // tea table
  G('table', true);
  R(34, 70.5, 10, 1.3, 'wood');
  R(38.4, 71.8, 1.2, 5, 'woodDk');
  P([[35.5, 78], [38.4, 76.5], [39.6, 76.5], [42.5, 78]], 'woodDk');
  // teapot + cup
  G('teapot', true);
  E(37.5, 68.8, 1.6, 1.5, 'gilt'); R(36.9, 66.8, 1.2, 0.7, 'gilt'); L([[39, 68.4], [40.4, 67.2]], 'gilt', 0.5);
  R(41, 69.2, 1.6, 1.2, 'paper');
  if (NY) {
    G('radiator', true);
    R(49.6, 71, 10.8, 0.9, 'radiator');
    R(50, 71.9, 10, 6.1, 'radiator');
    for (let x = 51.2; x < 59.5; x += 1.6) L([[x, 72.4], [x, 77.5]], 'radiatorDk', 0.45, { tex: 1 });
    R(50.6, 78, 1, 1, 'radiatorDk'); R(58.4, 78, 1, 1, 'radiatorDk');
  }
  // palm on a stand
  G('palm', true); const palmGroup = cur;
  R(67, 70, 6, 1, 'wood'); R(68, 71, 1, 7, 'woodDk'); R(71, 71, 1, 7, 'woodDk'); R(67.5, 77, 5, 1, 'woodDk');
  R(68, 66, 4, 4, 'pot');
  P([[70, 66], [64, 61], [66, 61.5], [70, 65]], 'leaf');
  P([[70, 66], [76, 60.5], [74, 61.5], [70, 65]], 'leaf');
  P([[70, 66], [69, 57], [70.6, 58], [70.6, 65.5]], 'leaf');
  P([[70, 66], [64.5, 65], [66, 63.8]], 'leaf', { sh: 1 });
  P([[70, 66], [75.5, 64.5], [74, 63.5]], 'leaf', { sh: 1 });

  if (NY) shiftGroup(palmGroup, 2.5);
  // unfinished (top right)
  wallUnfinished(81, 47, 32, 32, false);
  windowSash(99, 51);
  ladder(86, 79, 89, 55, 4);
  dustSheet(97, 14, 79, 10);
  paintPot(92, 79);

  // MIDDLE FLOOR y 82-114: Dispatcher, Mail, Telegraph
  wallFinished(13, 82, 32, 32);
  G('chart', false);
  R(15, 84.5, 28, 1.2, 'woodDk');
  R(16, 85.7, 26, 12.3, 'paper');
  for (let x = 19; x < 42; x += 4) L([[x, 85.7], [x, 98]], 'paperDk', 0.25, { tex: 1, noPx: 1 });
  for (let y = 88.7; y < 98; y += 3) L([[16, y], [42, y]], 'paperDk', 0.25, { tex: 1, noPx: 1 });
  L([[17.5, 95.5], [22, 92], [27, 92], [31, 88], [40.5, 87.5]], 'lineR', 0.8, { tex: 1 });
  L([[18, 88], [23, 89.5], [28, 95], [40.5, 96]], 'lineB', 0.8, { tex: 1 });
  L([[25, 86.7], [27, 92], [29, 97]], 'lineG', 0.8, { tex: 1 });
  L([[34, 86.7], [35, 92], [40, 93]], 'lineY', 0.8, { tex: 1 });
  for (const [x, y] of [[22, 92], [27, 92], [31, 88], [28, 95], [23, 89.5], [35, 92]]) E(x, y, 0.6, 0.6, 'paper', { dot: 1 });
  R(15, 98, 28, 1.2, 'woodDk');
  G('desk', true);
  R(14.5, 103, 20, 1.5, 'wood');
  R(15.5, 104.5, 7, 9.5, 'wood');
  R(16.3, 105.5, 5.4, 3.5, 'woodLt', { tex: 1 }); R(16.3, 109.8, 5.4, 3.4, 'woodLt', { tex: 1 });
  R(18.4, 107, 1.2, 0.6, 'gilt', { tex: 1 }); R(18.4, 111.3, 1.2, 0.6, 'gilt', { tex: 1 });
  R(32.5, 104.5, 1.5, 9.5, 'wood', { sh: 1 });
  R(22.5, 104.5, 10, 1.5, 'woodDk', { tex: 1 });
  G('papers', true); R(16.5, 102, 5, 1, 'paper');
  G('phone', true);
  E(26.5, 102.6, 1.9, 0.5, 'metal');
  R(26.1, 98.4, 0.8, 4, 'metal');
  P([[25.3, 97], [27.7, 97], [27.1, 98.6], [25.9, 98.6]], 'metal');
  R(28.1, 98.5, 0.9, 2.6, 'metal'); L([[28.5, 101.1], [29, 103]], 'metal', 0.3, { tex: 1 });
  person(39, 114, 'point');

  wallFinished(47, 82, 32, 32);
  G('pigeon', true);
  R(49.5, 84.5, 27, 15.5, 'wood');
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
    const cx0 = 50.5 + c * 4.25, cy0 = 85.5 + r * 3.55;
    R(cx0, cy0, 3.5, 2.8, 'woodDk', { tex: 1 });
    const k = (r * 6 + c) * 7 % 5;
    if (k < 3) R(cx0 + 0.4, cy0 + 1.2 - (k === 0 ? 0.6 : 0), k === 1 ? 2.2 : 2.7, k === 0 ? 2.2 : 1.6, k === 2 ? 'kraft' : 'paper', { tex: 1 });
  }
  R(48.5, 100, 29, 1.5, 'wood');
  R(49.5, 101.5, 1.3, 12.5, 'woodDk'); R(75.2, 101.5, 1.3, 12.5, 'woodDk');
  R(50.8, 108, 24.4, 1, 'woodDk');
  G('sack', true);
  P([[51.5, 114], [51, 108.5], [53, 104.5], [55.3, 103.4], [57.7, 103.4], [60, 104.5], [62, 108.5], [61.5, 114]], 'sack');
  P([[58.5, 103.6], [60, 104.5], [62, 108.5], [61.5, 114], [58.5, 114]], 'sack', { sh: 1 });
  R(55.2, 101.8, 2.6, 1.8, 'sack');
  R(54.8, 103, 3.4, 0.8, 'brick', { tex: 1 });
  R(51.4, 109.5, 10.2, 1.2, 'brick', { tex: 1 });
  G('sack2', true);
  P([[63, 114], [63.5, 110], [66, 107.5], [71, 107], [74.5, 109], [76, 114]], 'sack');
  P([[71, 107], [74.5, 109], [76, 114], [72, 114]], 'sack', { sh: 1 });
  P([[74.5, 109], [77.5, 107.8], [77.8, 109.3], [75.5, 110.4]], 'sack');
  R(64, 111, 11.4, 1.2, 'brick', { tex: 1 });
  // a few letters on the floor
  G('letter', true); R(66.5, 113.2, 2.4, 0.8, 'paper');

  wallFinished(81, 82, 32, 32);
  windowSash(99, 86);
  G('wires', false);
  L([[87.5, 100], [84.5, 97], [84.5, 84.5], [113, 84.5]], 'wire', 0.35);
  L([[88.5, 100], [85.8, 97.4], [85.8, 85.7], [113, 85.7]], 'wire', 0.35);
  for (const [x, y] of [[84.5, 91], [85.8, 91], [96, 84.5], [96, 85.7]]) E(x, y, 0.55, 0.55, 'paper');
  G('tdesk', true);
  R(83, 103, 26, 1.5, 'wood');
  R(84, 104.5, 1.4, 9.5, 'woodDk'); R(106.6, 104.5, 1.4, 9.5, 'woodDk');
  R(85.4, 108.4, 21.2, 1, 'woodDk');
  G('jars', true);
  R(88, 109.4, 3.6, 4.6, 'glass'); R(88.3, 108.6, 3, 0.8, 'metal');
  R(92.6, 109.4, 3.6, 4.6, 'glass'); R(92.9, 108.6, 3, 0.8, 'metal');
  G('sounder', true);
  R(84.8, 100.8, 6.8, 2.2, 'wood');
  R(85.8, 97.6, 1.9, 3.2, 'gilt'); R(88.6, 97.6, 1.9, 3.2, 'gilt');
  R(85.4, 96.6, 5.6, 1, 'metal'); R(90.6, 96.4, 0.8, 4.4, 'metal');
  G('key', true);
  R(92, 102.1, 6.2, 0.9, 'wood');
  L([[93, 101.7], [97.2, 100.9]], 'gilt', 0.6);
  E(97.6, 100.7, 0.9, 0.55, 'ink');
  G('glamp', true);
  E(104, 102.6, 1.9, 0.5, 'gilt');
  R(103.6, 99.2, 0.8, 3.2, 'gilt');
  P([[100.6, 99.6], [101.3, 97.6], [106.7, 97.6], [107.4, 99.6]], 'green');
  R(100.6, 99.4, 6.8, 0.5, 'greenDk', { tex: 1 });
  R(103, 99.9, 2, 0.5, 'glow', { tex: 1 });

  // LOWER FLOOR y 117-149: Porters (13-79), unfinished (81-113)
  wallFinished(13, 117, 66, 32);
  windowSash(NY ? 66 : 57, 121);
  G('pegrail', false);
  R(15, 124, 31, 1.2, 'woodDk');
  for (const x of [19, 26, 33, 40]) {
    G('cap', true);
    R(x - 0.3, 125.2, 0.6, 1.2, 'woodDk');
    P([[x - 2.8, 125.9], [x + 2.4, 125.9], [x + 1.9, 128.3], [x - 2.3, 128.3]], 'capBlue');
    R(x - 2.8, 125.9, 5.2, 0.7, 'capBlue', { sh: 1 });
    R(x - 2.3, 128.3, 4.2, 0.9, 'ink');
    E(x + 1, 127.1, 0.45, 0.45, 'gilt', { tex: 1 });
    P([[x + 1.7, 129.1], [x + 4.4, 129.9], [x + 4.2, 130.5], [x + 1.4, 129.9]], 'ink');
  }
  G('bench', true);
  R(16, 132, 28, 1.8, 'wood');
  R(17, 133.8, 1.2, 3.7, 'woodDk'); R(41.8, 133.8, 1.2, 3.7, 'woodDk');
  R(15, 137.5, 30, 1.6, 'wood');
  R(16, 139.1, 28, 1.2, 'woodDk', { sh: 1 });
  R(17, 140.3, 1.4, 8.7, 'woodDk'); R(41.6, 140.3, 1.4, 8.7, 'woodDk');
  R(18.4, 145, 23.2, 1, 'woodDk');
  G('trolley', true);
  R(49, 142.5, 22, 1.5, 'wood');
  R(50, 144, 20, 0.9, 'metal');
  L([[70.5, 143], [76, 132]], 'metal', 0.8); L([[74.8, 132], [77.4, 132]], 'metal', 0.9);
  E(53.5, 146.6, 2.4, 2.4, 'metal'); E(53.5, 146.6, 0.8, 0.8, 'gilt', { tex: 1 });
  E(65.5, 146.6, 2.4, 2.4, 'metal'); E(65.5, 146.6, 0.8, 0.8, 'gilt', { tex: 1 });
  G('trunk', true);
  R(51.5, 135.5, 16, 7, 'trunk');
  R(51.5, 135.5, 16, 1.4, 'trunk', { sh: 1 });
  R(54.5, 135.5, 1, 7, 'woodDk', { tex: 1 }); R(63.5, 135.5, 1, 7, 'woodDk', { tex: 1 });
  R(51.5, 135.5, 1.2, 1.2, 'gilt', { tex: 1 }); R(66.3, 135.5, 1.2, 1.2, 'gilt', { tex: 1 });
  R(51.5, 141.3, 1.2, 1.2, 'gilt', { tex: 1 }); R(66.3, 141.3, 1.2, 1.2, 'gilt', { tex: 1 });
  R(58.8, 137.8, 1.4, 1.4, 'gilt', { tex: 1 });
  G('valise', true);
  R(54.5, 131.6, 9, 3.9, 'brick');
  L([[57.4, 131.6], [57.9, 130.4], [60.1, 130.4], [60.6, 131.6]], 'ink', 0.4);

  wallUnfinished(81, 117, 32, 32, true);
  windowSash(98, 121);
  G('plank', true);
  P([[95.6, 149], [97.6, 128], [99, 128.2], [97.2, 149]], 'unfProp');
  dustSheet(83, 12, 149, 14);
  G('steps', false);
  L([[99, 149], [103.5, 131]], 'ladder', 0.9); L([[110, 149], [105.5, 131]], 'ladder', 0.9);
  R(102.8, 130.2, 3.4, 1.2, 'ladder');
  for (const t of [0.3, 0.55, 0.8]) L([[99 + 4.5 * (1 - t), 131 + 18 * t - 0], [99 + 4.5 * (1 - t) + 3, 131 + 18 * t]], 'ladder', 0.7);
  G('planks', true);
  R(95.5, 146.5, 11, 1.2, 'unfProp'); R(96.5, 147.7, 10, 1.3, 'unfProp', { sh: 1 });
  paintPot(108.5, 149);

  // SIGN BAND
  G('sign', false);
  R(7, 152, 112, 7, NY ? 'signOx' : 'signG');
  R(8, 152.8, 110, 0.4, NY ? 'signCream' : 'gilt', { tex: 1, noPx: 1 }); R(8, 157.8, 110, 0.4, NY ? 'signCream' : 'gilt', { tex: 1, noPx: 1 });
  S({ kind: 'sign', x: 63, y: 155.5, text: '[COMPANY NAME] EXPRESS', font: NY ? 'sans' : 'serif' });

  // GROUND FLOOR y 159-197: Counter (13-45), Dock (47-113)
  wallFinished(13, 159, 32, 38);
  windowSash(24, 162);
  G('clock', true);
  E(17.5, 166.5, 2.4, 2.4, 'wood'); E(17.5, 166.5, 1.8, 1.8, 'paper');
  L([[17.5, 166.5], [17.5, 165.2]], 'ink', 0.3, { tex: 1 }); L([[17.5, 166.5], [18.5, 166.9]], 'ink', 0.3, { tex: 1 });
  person(31, 193, 'clerk');
  G('counter', true);
  R(13.5, 187.5, 31.5, 1.6, 'woodLt');
  R(14.5, 189.1, 30.5, 7.9, 'wood');
  for (const x of [16, 25.6, 35.2]) { R(x, 190.2, 8.3, 5.2, 'woodDk', { tex: 1 }); R(x + 1, 191, 6.3, 3.6, 'wood', { tex: 1 }); }
  R(14.5, 195.8, 30.5, 1.2, 'woodDk', { tex: 1 });
  G('ledger', true);
  P([[16, 187.5], [16.6, 185.5], [19.6, 186.1], [22.6, 185.5], [23.2, 187.5]], 'paper');
  L([[19.6, 186.1], [19.6, 187.5]], 'paperDk', 0.3, { tex: 1 });
  R(15.8, 187.1, 7.6, 0.5, 'brick', { tex: 1 });
  G('inkwell', true);
  R(24.5, 186.1, 1.6, 1.4, 'ink'); L([[25.3, 186.1], [26.8, 183.3]], 'paperDk', 0.35);
  G('bell', true);
  R(36.8, 186.8, 5.4, 0.7, 'giltDk');
  P([[37.2, 186.8], [37.4, 185.4], [38.2, 184.5], [39.5, 184.2], [40.8, 184.5], [41.6, 185.4], [41.8, 186.8]], 'bell');
  R(39.15, 183.1, 0.7, 1.2, 'giltDk'); E(39.5, 183, 0.7, 0.45, 'giltDk');

  // Dock
  if (NY) wallNY(47, 159, 66, 38); else wallBrick(47, 159, 66, 38);
  if (NY) {
    G('door', false);
    R(66, 162, 26, 35, 'castIronDk');
    R(68, 164.5, 22, 32.5, 'open');
    R(68, 190.2, 22, 6.8, 'openDk', { tex: 1 });
    R(65, 160.6, 28, 2.2, 'castIron');
    for (let x = 67; x < 92; x += 3) E(x, 161.7, 0.35, 0.35, 'castIronDk', { tex: 1 });
    P([[62.5, 164.5], [68, 166], [68, 197], [62.5, 197]], 'castIron');
    P([[90, 166], [95.5, 164.5], [95.5, 197], [90, 197]], 'castIron', { sh: 1 });
    for (const [xa, xb] of [[63.4, 67.2], [90.8, 94.6]]) {
      R(xa, 168, xb - xa, 11, 'castIronDk', { tex: 1 }); R(xa, 182, xb - xa, 12, 'castIronDk', { tex: 1 });
      for (let y = 167; y < 196; y += 4) { E(xa + 0.2, y, 0.3, 0.3, 'ink', { tex: 1 }); E(xb - 0.2, y, 0.3, 0.3, 'ink', { tex: 1 }); }
    }
  } else {
  G('door', false);
  R(70, 163, 26, 34, 'woodDk');
  R(72, 165, 22, 32, 'open');
  L([[72, 190], [94, 190]], 'openDk', 0.4, { tex: 1 });
  R(72, 190.2, 22, 6.8, 'openDk', { tex: 1 });
  // leaves folded back
  P([[67, 165], [72, 166.5], [72, 197], [67, 197]], 'wood');
  P([[94, 166.5], [99, 165], [99, 197], [94, 197]], 'wood', { sh: 1 });
  L([[67, 181], [72, 181.5]], 'woodDk', 0.4, { tex: 1 }); L([[94, 181.5], [99, 181]], 'woodDk', 0.4, { tex: 1 });
  L([[68.6, 165.5], [68.6, 197]], 'woodDk', 0.3, { tex: 1 }); L([[70.3, 166], [70.3, 197]], 'woodDk', 0.3, { tex: 1 });
  L([[95.7, 166], [95.7, 197]], 'woodDk', 0.3, { tex: 1 }); L([[97.4, 165.5], [97.4, 197]], 'woodDk', 0.3, { tex: 1 });
  // hoist beam over the door
  }
  if (!NY) {
  G('hoist', false);
  R(60, 161, 18, 1.4, 'metal');
  L([[64, 162.4], [64, 171]], 'metal', 0.35);
  P([[63.2, 171], [64.8, 171], [64.8, 172.2], [64, 173.2], [63, 172.6], [63.6, 172.2], [64, 172.5], [64.2, 172]], 'metal');
  }
  G('crates', true); crate(49, 188, 8.5, 9); crate(58, 188, 8.5, 9, false); crate(52.5, 180, 9, 8);
  person(NY ? 79 : 83, 196, 'carry');
  if (NY) {
    G('elev', false);
    R(99, 161, 13.2, 1.8, 'castIronDk');
    R(100, 162.8, 1.2, 34.2, 'castIron'); R(110.2, 162.8, 1.2, 34.2, 'castIron');
    L([[104.6, 165.5], [104.6, 180]], 'rope', 0.4); L([[106.6, 165.5], [106.6, 180]], 'rope', 0.4);
    E(105.6, 164.6, 1.7, 1.7, 'metal'); E(105.6, 164.6, 0.5, 0.5, 'gilt', { tex: 1 });
    R(101.2, 179.6, 9, 1, 'castIronDk');
    L([[101.6, 180.6], [101.6, 188]], 'castIronDk', 0.4); L([[109.8, 180.6], [109.8, 188]], 'castIronDk', 0.4);
    G('elevcrate', true); crate(102.4, 181.6, 6.8, 6.4);
    G('elevdeck', true); R(100.6, 188, 10.8, 1.6, 'wood'); R(101.2, 189.6, 9.6, 0.8, 'castIronDk');
    G('crank', true);
    L([[97.2, 172.6], [104, 165.6]], 'metal', 0.35);
    E(97.2, 176, 2.8, 2.8, 'castIron'); E(97.2, 176, 1.8, 1.8, 'nyBrick', { tex: 1 });
    for (let a = 0; a < 6; a++) L([[97.2, 176], [97.2 + 2.2 * Math.cos(a * Math.PI / 3), 176 + 2.2 * Math.sin(a * Math.PI / 3)]], 'castIronDk', 0.35, { tex: 1 });
    E(97.2, 176, 0.6, 0.6, 'castIronDk');
    L([[97.2, 176], [95, 178.6]], 'metal', 0.6); E(94.8, 178.9, 0.6, 0.6, 'wood');
    R(98.6, 178.4, 1.4, 18.6, 'castIronDk');
  } else {
  G('handtruck', false);
  L([[103, 196], [108.5, 173]], 'metal', 0.8);
  L([[106.8, 175], [110.2, 174.2]], 'metal', 0.7);
  R(100.6, 195.2, 6, 0.9, 'metal');
  G('htcrate', true);
  crate(101.5, 186, 7, 9.2);
  G('htwheel', true);
  E(105.3, 194.6, 2.3, 2.3, 'metal'); E(105.3, 194.6, 0.8, 0.8, 'gilt', { tex: 1 });
  }

  // ---------- structure: slabs, partitions, walls ----------
  const column = (cx, y0, h) => {
    G('column', false);
    R(cx - 0.3, y0, 0.6, h, 'castIronDk', { tex: 1 });
    R(cx - 0.9, y0 + 1.6, 1.8, h - 3.2, 'castIron');
    L([[cx, y0 + 2.2], [cx, y0 + h - 2.2]], 'castIronDk', 0.3, { tex: 1 });
    P([[cx - 2.1, y0], [cx + 2.1, y0], [cx + 1.3, y0 + 1.6], [cx - 1.3, y0 + 1.6]], 'castIron');
    P([[cx - 1.3, y0 + h - 1.6], [cx + 1.3, y0 + h - 1.6], [cx + 2.1, y0 + h], [cx - 2.1, y0 + h]], 'castIron');
  };
  const partition = (x, y, h) => { if (NY) column(x + 1, y, h); else { G('part', false); R(x, y, 2, h, 'slab'); } };
  G('slabs', false);
  for (const y of [79, 114, 149]) R(13, y, 100, 3, SLAB);
  partition(79, 47, 32);
  partition(45, 82, 32); partition(79, 82, 32);
  partition(79, 117, 32);
  partition(45, 159, 38);
  // the cut side walls
  G('walls', false);
  for (const x of [9, 113]) {
    R(x, 47, 4, 150, NY ? 'castIron' : 'stone');
    let row = 0;
    if (NY) {
      for (let y = 51; y < 197; y += 4) L([[x, y], [x + 4, y]], 'castIronDk', 0.3, { tex: 1 });
      for (const y of [79, 114, 149]) R(x - 0.4, y, 4.8, 1.6, 'castIronDk');
    } else for (let y = 50; y < 197; y += 3, row++) {
      L([[x, y], [x + 4, y]], 'stoneDk', 0.3, { tex: 1 });
      L([[x + (row % 2 ? 1.5 : 2.6), y], [x + (row % 2 ? 1.5 : 2.6), y + 3]], 'stoneDk', 0.3, { tex: 1 });
    }
  }

  // ---------- street, cellar ----------
  G('earth', false);
  R(0, 202, 120, 38, 'earth', { ol: 0 });
  // cellar walls (foundation)
  G('found', false);
  const FW = NY ? 'granite' : 'stoneDk';
  R(9, 202, 4, 33, FW); R(113, 202, 4, 33, FW);
  for (const x of [9, 113]) for (let y = 205; y < 235; y += 3) L([[x, y], [x + 4, y]], NY ? 'graniteDk' : 'stone', 0.3, { tex: 1 });
  R(9, 232, 108, 3, SLAB);

  // Depot (13-79), unfinished (81-113), y 202-232
  wallBrick(13, 202, 66, 30);
  G('beam', false);
  for (const x of [23, 45, 67]) R(x, 202, 2, 1.6, 'woodDk', { tex: 1 });
  for (const [x0, x1] of [[15, 35], [37, 57], [59, 77]]) {
    G('shelf', true);
    R(x0, 204, 1.2, 28, 'wood'); R(x1 - 1.2, 204, 1.2, 28, 'wood');
    for (const y of [210.5, 218.5, 226.5]) R(x0, y, x1 - x0, 1.2, 'wood');
  }
  for (const [x0, x1] of [[15, 35], [37, 57], [59, 77]]) {
    for (const yb of [210.5, 218.5, 226.5, 232]) {
      let x = x0 + 1.6;
      while (x < x1 - 3.5) {
        const w = 2.5 + Math.floor(rnd() * 4) * 0.8;
        const h = 2.5 + Math.floor(rnd() * 4) * 0.9;
        if (x + w > x1 - 1.4) break;
        const r = rnd();
        G('parcel', true); cur.pxEdge = true;
        parcel(x, yb - h, w, h, r < 0.62 ? 'kraft' : r < 0.82 ? 'paper' : 'kraftDk');
        x += w + 0.4;
      }
    }
  }
  wallBrick(81, 202, 32, 30);
  ladder(86, 232, 88, 203, 4);
  G('bucket', true);
  P([[94, 228], [98, 228], [97.5, 232], [94.5, 232]], 'metal'); L([[94.2, 228], [96, 225.8], [97.8, 228]], 'metal', 0.3);
  dustSheet(100, 11, 232, 8);
  partition(79, 202, 30);

  if (NY) {
    G('sidewalk', false);
    R(0, 197, 120, 5, 'setts');
    L([[0, 199.5], [120, 199.5]], 'settsDk', 0.4, { tex: 1 });
    for (let x = 1; x < 120; x += 3.4) L([[x, 197], [x, 199.5]], 'settsDk', 0.4, { tex: 1 });
    for (let x = 2.7; x < 120; x += 3.4) L([[x, 199.5], [x, 202]], 'settsDk', 0.4, { tex: 1 });
    R(0, 197, 120, 0.6, 'castIronDk', { tex: 1 });
    G('hydrant', true);
    R(2, 196.2, 4.6, 0.8, 'hydrant');
    R(2.6, 190.6, 3.4, 5.6, 'hydrant');
    P([[2.4, 190.7], [6.2, 190.7], [5.6, 189.1], [4.3, 188.5], [3, 189.1]], 'hydrant');
    R(3.9, 187.6, 0.8, 1, 'hydrant', { sh: 1 });
    R(1.4, 192.2, 1.3, 1.6, 'hydrant', { sh: 1 }); R(5.9, 192.2, 1.3, 1.6, 'hydrant', { sh: 1 });
    R(2.6, 191.4, 3.4, 0.6, 'hydrant', { sh: 1 });
  } else {
  // sidewalk
  G('sidewalk', false);
  R(0, 197, 120, 5, 'brick');
  L([[0, 199.5], [120, 199.5]], 'brickDk', 0.35, { tex: 1 });
  for (let x = 2; x < 120; x += 4) L([[x, 197], [x, 199.5]], 'brickDk', 0.35, { tex: 1 });
  for (let x = 0; x < 120; x += 4) L([[x, 199.5], [x, 202]], 'brickDk', 0.35, { tex: 1 });
  R(0, 197, 120, 0.6, 'kerb', { tex: 1 });

  // gas lamp
  G('lamp', true);
  R(1.8, 194.5, 4.4, 2.5, 'iron');
  R(3.4, 168, 1.2, 26.5, 'iron');
  R(2.6, 172, 2.8, 1, 'iron');
  P([[1.6, 167.5], [6.4, 167.5], [5.6, 161], [2.4, 161]], 'lampGlass');
  L([[4, 161], [4, 167.5]], 'iron', 0.3, { tex: 1 });
  P([[1.4, 161], [6.6, 161], [4, 158.4]], 'iron');
  R(3.6, 157.4, 0.8, 1.2, 'iron');
  }

  groups.rooms = [
    ...[[13, 47, 66, 32], [13, 82, 32, 32], [47, 82, 32, 32], [81, 82, 32, 32], [13, 117, 66, 32], [13, 159, 32, 38], [47, 159, 66, 38], [13, 202, 66, 30]].map((r) => ({ lit: true, rect: r })),
    ...[[81, 47, 32, 32], [81, 117, 32, 32], [81, 202, 32, 30]].map((r) => ({ lit: false, rect: r })),
    NY ? { lit: false, rect: [37, 20, 46, 20] } : { lit: false, pts: [[14, 44], [18.5, 19], [28, 14], [98, 14], [107.5, 19], [112, 44]] },
  ];
  return groups;
}
