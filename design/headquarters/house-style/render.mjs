import fs from 'node:fs';
import path from 'node:path';
import { buildScene } from './scene.mjs';

const U = 3; // px per grid unit
const INK = '#263238';
const f = (n) => +(n * U).toFixed(2);

// ---------------- palettes ----------------
const A = {
  chair: '#7E9A88', bell: '#D9B66A',
  sky: '#F3F4EC', wallp: '#F1EAD6', wallpS: '#E4D8BA', panel: '#B48F73', panelDk: '#9C785F', panelLt: '#C9A88C',
  frame: '#F7F5EC', glass: '#D5DFDC', glassLt: '#FFFFFF', paper: '#FBF8EE', paperDk: '#9A9584',
  wood: '#C9A27E', woodDk: '#A27D60', woodLt: '#DDBF9C', green: '#7E9A88', greenDk: '#5E7A68', greenLt: '#A3B9A8',
  signG: '#2E4A3A', gilt: '#D9B66A', giltDk: '#B89446', brick: '#B9806F', brickDk: '#8E4A3A',
  kraft: '#DCC193', kraftDk: '#C29E6E', string: '#263238', crate: '#E3CB9A', crateDk: '#263238',
  metal: '#59626A', iron: '#2F373C', cellar: '#ECE8DA', cellarDk: '#263238', cellarUnf: '#F2EFE5',
  unf: '#F3F0E6', unfDk: '#263238', unfProp: '#E6DCC4', ladder: '#D8C59E', sheet: '#FCFBF6', sheetDk: '#263238', lath: '#E9DFC6',
  stone: '#A47F6A', stoneDk: '#7D5C4B', slab: '#A89A88', slate: '#A2A8AD', slateLt: '#263238', cornice: '#8A6C5B',
  earth: '#E4DDCB', lineR: '#A8443A', lineB: '#3F6E8C', lineG: '#2E6A4A', lineY: '#C9962E', capBlue: '#6A829A',
  trunk: '#A8765A', pot: '#BE7558', leaf: '#7FA286', lampGlass: '#F2E3B0', glow: '#E8C97A', open: '#FCFBF4', openDk: '#E9E4D3',
  kerb: '#263238', person: INK, ink: INK, sack: '#E8DEC2', wire: INK,
};
const B = {
  chair: '#2E4A3A', bell: '#D9B66A',
  sky: '#E6E9DA', wallp: '#EDE3CA', wallpS: '#DCCCA6', panel: '#5A3A2A', panelDk: '#472D20', panelLt: '#78533B',
  frame: '#F3F4EC', glass: '#9FB7BA', glassLt: '#E6EEEC', paper: '#F7F3E6', paperDk: '#B3AA93',
  wood: '#8A5A3C', woodDk: '#5E3C28', woodLt: '#A8774F', green: '#2E4A3A', greenDk: '#1F3328', greenLt: '#4C6C55',
  signG: '#2E4A3A', gilt: '#D9B66A', giltDk: '#AD8B43', brick: '#8E4A3A', brickDk: '#6E3A2E',
  kraft: '#C9A46E', kraftDk: '#A8834F', string: '#6E5236', crate: '#D2AE74', crateDk: '#9E7B47',
  metal: '#3B4246', iron: '#263238', cellar: '#D9D3C3', cellarDk: '#BDB5A1', cellarUnf: '#E6E1D5',
  unf: '#ECE7D8', unfDk: '#D2C9B2', unfProp: '#D8C9A6', ladder: '#C9B184', sheet: '#F7F6EE', sheetDk: '#D6D4C6', lath: '#DED2B5',
  stone: '#6B4A3B', stoneDk: '#4E3427', slab: '#3E2A1F', slate: '#4A4F55', slateLt: '#6A7178', cornice: '#3A2A22',
  earth: '#7D6E58', lineR: '#B0453A', lineB: '#3C6E96', lineG: '#2E6A4A', lineY: '#D49A2A', capBlue: '#3C5670',
  trunk: '#7A4A30', pot: '#B0603F', leaf: '#4E7A57', lampGlass: '#E8DDB5', glow: '#E8C97A', open: '#F3F4EC', openDk: '#DAD6C6',
  kerb: '#5E3126', person: INK, ink: INK, sack: '#CDBF9C', wire: INK,
};
const Bdk = { chair: '#1F3328', green: '#1F3328', wood: '#6E4630', woodLt: '#8A5A3C', sack: '#AE9F7C', trunk: '#5E3824', sheet: '#D9D7CA', unfProp: '#BFAE88', leaf: '#3A5E42', capBlue: '#2C4257', brick: '#6E3A2E', gilt: '#AD8B43' };

const K = '#263238', Bn = '#6B4A3B', Gr = '#2E4A3A', Au = '#D9B66A', Br = '#8E4A3A', Sl = '#4A4F55', Cr = '#F3F4EC';
const C = {
  chair: Br, bell: Bn,
  sky: Cr, wallp: Au, wallpS: Cr, panel: Gr, panelDk: K, panelLt: Bn,
  frame: Cr, glass: Sl, glassLt: Cr, paper: Cr, paperDk: Au,
  wood: Br, woodDk: K, woodLt: Bn, green: Gr, greenDk: K, greenLt: Gr,
  signG: Gr, gilt: Au, giltDk: Bn, brick: Br, brickDk: Bn,
  kraft: Au, kraftDk: Br, string: Bn, crate: Au, crateDk: Bn,
  metal: K, iron: K, cellar: Sl, cellarDk: K, cellarUnf: Cr,
  unf: Cr, unfDk: Au, unfProp: Au, ladder: Au, sheet: Cr, sheetDk: Au, lath: Cr,
  stone: Bn, stoneDk: K, slab: K, slate: Sl, slateLt: K, cornice: K,
  earth: Bn, lineR: Br, lineB: Sl, lineG: Gr, lineY: Au, capBlue: Sl,
  trunk: Bn, pot: Br, leaf: Gr, lampGlass: Au, glow: Au, open: Cr, openDk: Au,
  kerb: K, person: K, ink: K, sack: Cr, wire: K,
};
const Cdk = { chair: Bn, sheet: Au, sack: Au, green: K, wood: K, unfProp: Bn, leaf: K, capBlue: K, trunk: K, brick: Bn, crate: Bn, gilt: Bn, woodLt: K };

// ---------------- person (shared vector form) ----------------
function personPrims(cx, foot, pose) {
  const t = foot - 15;
  const p = [];
  p.push({ t: 'e', cx, cy: t + 1.8, rx: 1.6, ry: 1.8, c: 'person' });
  p.push({ t: 'r', x: cx - 0.5, y: t + 3.2, w: 1, h: 1.2, c: 'person' });
  p.push({ t: 'p', pts: [[cx - 2.3, t + 4.2], [cx - 1.6, t + 3.8], [cx + 1.6, t + 3.8], [cx + 2.3, t + 4.2], [cx + 1.8, t + 10.2], [cx - 1.8, t + 10.2]], c: 'person' });
  p.push({ t: 'r', x: cx - 1.7, y: t + 10, w: 1.5, h: 5, c: 'person' });
  p.push({ t: 'r', x: cx + 0.2, y: t + 10, w: 1.5, h: 5, c: 'person' });
  if (pose === 'point') {
    p.push({ t: 'l', pts: [[cx - 1.8, t + 4.6], [cx - 4.4, t + 2.6], [cx - 6.4, t + 0.2]], c: 'person', w: 1 });
    p.push({ t: 'r', x: cx + 1.8, y: t + 4.3, w: 1, h: 5.6, c: 'person' });
  } else if (pose === 'carry') {
    p.push({ t: 'r', x: cx - 2.9, y: t + 4.3, w: 1, h: 4.6, c: 'person' });
    p.push({ t: 'r', x: cx + 1.9, y: t + 4.3, w: 1, h: 4.6, c: 'person' });
    p.push({ t: 'r', x: cx - 3.4, y: t + 6.4, w: 6.8, h: 3.8, c: 'kraft', prop: 1 });
    p.push({ t: 'l', pts: [[cx, t + 6.4], [cx, t + 10.2]], c: 'string', w: 0.3, tex: 1 });
    p.push({ t: 'r', x: cx - 1.9, y: t - 0.3, w: 3.8, h: 1, c: 'person' });
    p.push({ t: 'r', x: cx + 1.2, y: t + 0.3, w: 1.6, h: 0.5, c: 'person' });
  } else {
    p.push({ t: 'r', x: cx - 2.9, y: t + 4.3, w: 1, h: 5.6, c: 'person' });
    p.push({ t: 'r', x: cx + 1.9, y: t + 4.3, w: 1, h: 5.6, c: 'person' });
  }
  return p;
}

// ---------------- vector renderer ----------------
function vector(style, opts = {}) {
  const groups = buildScene(opts);
  const pal = { ...style.pal, ...(opts.night ? style.night : {}) };
  const out = [];
  const lineInk = (c) => style.inkLines && !/^line|glow|gilt|wire|person|kraft/.test(c);
  const shapeAttrs = (pr, grp) => {
    let fill = pal[pr.c] ?? '#FF00FF';
    if (pr.sh && style.dk && style.dk[pr.c]) fill = (opts.night && style.nightDk && style.nightDk[pr.c]) || style.dk[pr.c];
    let s = `fill="${fill}"`;
    const sw = style.strokeW(pr, grp);
    if (sw) s += ` stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round"`;
    return s;
  };
  const shape = (pr, attrs) => {
    if (pr.t === 'r') return `<rect x="${f(pr.x)}" y="${f(pr.y)}" width="${f(pr.w * (pr.c === 'wallpS' && style.stripe ? style.stripe : 1))}" height="${f(pr.h)}" ${attrs}></rect>`;
    if (pr.t === 'p') return `<polygon points="${pr.pts.map(([x, y]) => f(x) + ',' + f(y)).join(' ')}" ${attrs}></polygon>`;
    if (pr.t === 'e') return `<ellipse cx="${f(pr.cx)}" cy="${f(pr.cy)}" rx="${f(pr.rx)}" ry="${f(pr.ry)}" ${attrs}></ellipse>`;
    return '';
  };
  const emit = (pr, grp) => {
    if (pr.t === 's') {
      if (pr.kind === 'person') { for (const q of personPrims(pr.cx, pr.foot, pr.pose)) emit(q, q.prop ? { outline: true } : grp); return; }
      if (pr.kind === 'sign') { out.push(style.sign(pr)); return; }
    }
    if (pr.t === 'l') {
      const col = lineInk(pr.c) ? INK : (pal[pr.c] ?? '#FF00FF');
      const w = style.lineW(pr, grp);
      out.push(`<polyline points="${pr.pts.map(([x, y]) => f(x) + ',' + f(y)).join(' ')}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"></polyline>`);
      return;
    }
    out.push(shape(pr, shapeAttrs(pr, grp)));
    const h = style.hatch && style.hatch(pr, grp);
    if (h) out.push(shape(pr, `fill="url(#${h})"`));
  };
  for (const g of groups) for (const pr of g.prims) if (!pr.noVec) emit(pr, g);
  const rp0 = (r) => r.rect ? `M${f(r.rect[0])} ${f(r.rect[1])}h${f(r.rect[2])}v${f(r.rect[3])}h${-f(r.rect[2])}Z` : 'M' + r.pts.map(([x, y]) => f(x) + ' ' + f(y)).join('L') + 'Z';
  if (!opts.night && groups.rooms && style.dimUnfinished) {
    out.push(`<path d="${groups.rooms.filter((r) => !r.lit).map(rp0).join(' ')}" fill="#34465A" fill-opacity="0.28"></path>`);
  }
  if (opts.night) {
    const rp = (r) => r.rect ? `M${f(r.rect[0])} ${f(r.rect[1])}h${f(r.rect[2])}v${f(r.rect[3])}h${-f(r.rect[2])}Z` : 'M' + r.pts.map(([x, y]) => f(x) + ' ' + f(y)).join('L') + 'Z';
    const lit = groups.rooms.filter((r) => r.lit), dark = groups.rooms.filter((r) => !r.lit);
    out.push(`<path d="M0 0H360V720H0Z ${lit.map(rp).join(' ')}" fill="#2A3440" fill-opacity="0.5" fill-rule="evenodd"></path>`);
    out.push(`<path d="${lit.map(rp).join(' ')}" fill="#E8C97A" fill-opacity="0.22"></path>`);
    out.push(`<path d="${dark.map(rp).join(' ')}" fill="#161C24" fill-opacity="0.42"></path>`);
    const lamp = groups.find((g) => g.id === 'lamp');
    if (lamp) {
      out.push(`<circle cx="12" cy="492.6" r="22" fill="#E8C97A" fill-opacity="0.16"></circle><circle cx="12" cy="492.6" r="12" fill="#E8C97A" fill-opacity="0.22"></circle>`);
      out.push(`<polygon points="0,591 33,591 24,606 0,606" fill="#E8C97A" fill-opacity="0.18"></polygon>`);
    }
    for (const g of groups) if (g.id === 'sign' || g.id === 'lamp') for (const pr of g.prims) emit(pr, g);
    // a light edge on rooftop shapes that would vanish against the night sky
    const EDGE = '#8E9BAA';
    for (const g of groups) if (['tower', 'tank', 'shedframe', 'bulkhead', 'chimney', 'cresting'].includes(g.id)) for (const pr of g.prims) {
      if (pr.tex) continue;
      const pts = (pr.t === 'l' || pr.t === 'p') ? pr.pts.map(([x, y]) => f(x) + ',' + f(y)).join(' ') : null;
      if (pr.t === 'l') out.push(`<polyline points="${pts}" fill="none" stroke="${EDGE}" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"></polyline>`);
      else if (pr.t === 'p') out.push(`<polygon points="${pts}" fill="none" stroke="${EDGE}" stroke-width="0.9" stroke-linejoin="round"></polygon>`);
      else if (pr.t === 'r') out.push(`<rect x="${f(pr.x)}" y="${f(pr.y)}" width="${f(pr.w)}" height="${f(pr.h)}" fill="none" stroke="${EDGE}" stroke-width="0.9"></rect>`);
      else if (pr.t === 'e') out.push(`<ellipse cx="${f(pr.cx)}" cy="${f(pr.cy)}" rx="${f(pr.rx)}" ry="${f(pr.ry)}" fill="none" stroke="${EDGE}" stroke-width="0.9"></ellipse>`);
    }
  }
  return `<svg width="360" height="720" viewBox="0 0 360 720" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${style.aria}">` + (style.defs || '') + out.join('') + `</svg>`;
}

const SIGN_FONT = "'Source Serif 4', Georgia, serif";
const signText = (fill, weight, size, extra = '') => (pr) => `<text x="${f(pr.x)}" y="${f(pr.y) + 4.3}" text-anchor="middle" font-family="${SIGN_FONT}" font-weight="${weight}" font-size="${size}" letter-spacing="1.4" fill="${fill}" ${extra}>${pr.text}</text>`;

const styleA = {
  pal: A, aria: 'The Boston building in cutaway, engraved style', inkLines: true,
  defs: `<defs>
<pattern id="aH" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="2.2" stroke="${INK}" stroke-width="0.55"></line></pattern>
<pattern id="aHs" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="3.2" stroke="${INK}" stroke-width="0.45"></line></pattern>
<pattern id="aX" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="2.2" stroke="${INK}" stroke-width="0.6"></line><line x1="0" y1="0" x2="2.2" y2="0" stroke="${INK}" stroke-width="0.6"></line></pattern>
<pattern id="aV" width="1.8" height="4" patternUnits="userSpaceOnUse"><line x1="0.9" y1="0" x2="0.9" y2="4" stroke="${INK}" stroke-width="0.45"></line></pattern>
<pattern id="aHz" width="4" height="2" patternUnits="userSpaceOnUse"><line x1="0" y1="1" x2="4" y2="1" stroke="${INK}" stroke-width="0.45"></line></pattern>
<pattern id="aE" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="6" stroke="${INK}" stroke-width="0.5"></line><circle cx="3" cy="2" r="0.45" fill="${INK}"></circle></pattern>
</defs>`,
  strokeW: (pr, g) => {
    if (pr.c === 'person' || pr.ol === 0) return 0;
    if (pr.tex) return ['wallpS', 'glass', 'gilt', 'brick', 'lineR'].includes(pr.c) ? 0 : 0.4;
    return g.outline ? 0.75 : 0.9;
  },
  lineW: (pr) => pr.tex ? (/^line/.test(pr.c) ? 1.9 : 0.45) : Math.max(0.6, pr.w * U * 0.75),
  hatch: (pr) => {
    if (pr.t === 'l' || pr.tex) return null;
    if (pr.c === 'slab' || pr.c === 'cornice') return 'aX';
    if (pr.c === 'stone' || pr.c === 'stoneDk') return 'aH';
    if (pr.c === 'panel' || pr.c === 'woodDk' || pr.c === 'metal') return 'aV';
    if (pr.c === 'earth') return 'aE';
    if (pr.c === 'slate') return 'aHz';
    if (pr.sh) return 'aHs';
    return null;
  },
  sign: signText('#D9B66A', 600, 12.5),
};

const styleB = {
  pal: B, dk: Bdk, aria: 'The Boston building in cutaway, clear-line style', inkLines: false,
  strokeW: (pr, g) => (pr.c === 'person' || pr.ol === 0 || pr.tex) ? 0 : 1.1,
  lineW: (pr) => pr.tex ? (/^line/.test(pr.c) ? 2 : 0.8) : Math.max(1.1, pr.w * U * 0.8),
  sign: signText('#D9B66A', 600, 12.5),
};
// in clear line the detail lines are ink
styleB.inkLines = true;

const styleC = {
  stripe: 0.5,
  pal: C, dk: Cdk, aria: 'The Boston building in cutaway, flat poster style', inkLines: false,
  strokeW: () => 0,
  lineW: (pr) => pr.tex ? (/^line/.test(pr.c) ? 2.1 : 0.9) : Math.max(1.2, pr.w * U * 0.85),
  sign: signText(Au, 700, 12.5),
};

const H = {
  ...B,
  slab: '#6A4C3A', stone: '#6B4A3B', stoneDk: '#5E4232', slabNY: '#5E6366',
  castIron: '#6E7376', castIronDk: '#4F5457', granite: '#8C8A82', graniteDk: '#6E6C66',
  nyBrick: '#DCD6C7', nyBrickDk: '#C4BCAA', tin: '#BDB9AE', tinDk: '#A09B8E', frameNY: '#3B4A45',
  setts: '#7E8284', settsDk: '#55595B', hydrant: '#7A3328', radiator: '#A3A8AA', radiatorDk: '#6E7376',
  signOx: '#6E2A24', signCream: '#F1E8D6', tarRoof: '#3B3F44', tank: '#8A6A48', tankDk: '#6A4E34', tankRoof: '#4A4F55', rope: '#9A8560',
  plaster: '#C9BFAD', brickRaw: '#9A5C47', tinGap: '#5A5750', paperBack: '#F7F1E0',
  sheet: '#FBFBF7', unf: '#E3DCCA', unfDk: '#CCC2AA', cellarUnf: '#DED7C7', wire: INK,
};
const Hdk = { ...Bdk, sheet: '#C4C8C2', hydrant: '#5A2520', castIron: '#5E6366', bell: '#AD8B43' };
const Hnight = { sky: '#2A3440', glass: '#34404C', glassLt: '#56657A', lampGlass: '#F2D88E', open: '#4C5C70', openDk: '#3E4C5E' };
const hatchDefs = `<defs>
<pattern id="hD" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="2.6" stroke="${INK}" stroke-width="0.6"></line></pattern>
<pattern id="hX" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="2.6" stroke="${INK}" stroke-width="0.55"></line><line x1="0" y1="0" x2="2.6" y2="0" stroke="${INK}" stroke-width="0.55"></line></pattern>
<pattern id="hE" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="6" stroke="${INK}" stroke-width="0.6"></line><circle cx="3" cy="2" r="0.5" fill="${INK}"></circle></pattern>
<pattern id="hS" width="3" height="2.2" patternUnits="userSpaceOnUse"><line x1="0" y1="1.1" x2="3" y2="1.1" stroke="#7A8188" stroke-width="0.5"></line></pattern>
</defs>`;
const HATCH = { stone: 'hD', stoneDk: 'hD', castIron: 'hD', granite: 'hD', slab: 'hX', slabNY: 'hX', earth: 'hE', slate: 'hS' };
const styleH = {
  dimUnfinished: true,
  pal: H, dk: Hdk, night: Hnight, aria: 'The company building in cutaway, house style', inkLines: true, defs: hatchDefs,
  strokeW: (pr) => (pr.c === 'person' || pr.ol === 0 || pr.tex) ? 0 : 1.1,
  lineW: (pr) => pr.tex ? (/^line/.test(pr.c) ? 2 : 0.8) : Math.max(1.1, pr.w * U * 0.8),
  hatch: (pr, g) => (pr.t === 'l' || pr.tex || g.outline) ? null : (HATCH[pr.c] ?? null),
  sign: (pr) => pr.font === 'sans'
    ? `<text x="${f(pr.x)}" y="${f(pr.y) + 4.6}" text-anchor="middle" font-family="Oswald, 'Arial Narrow', sans-serif" font-weight="600" font-size="13.5" letter-spacing="2.2" fill="#F1E8D6">${pr.text}</text>`
    : signText('#D9B66A', 600, 12.5)(pr),
};

// ---------------- pixel renderer ----------------
const PX = {
  ink: '#263238', cream: '#F3F4EC', sage: '#E6E9DA', glow: '#E8C97A', stone: '#6B4A3B', stoneDk: '#4E3427', slab: '#3E2A1F',
  green: '#2E4A3A', greenLt: '#4E7A57', greenDk: '#1F3328', gilt: '#D9B66A', giltDk: '#A8834F', slate: '#4A4F55', slateLt: '#6A7178',
  brick: '#8E4A3A', brickDk: '#6E3A2E', wallp: '#EDE3CA', wallpS: '#D9CAA4', wood: '#8A5A3C', woodLt: '#B07E52',
  kraft: '#C9A46E', glass: '#9FB7BA', unf: '#E2DCCB', unfDk: '#C8BC9C', earth: '#7D6E58', cellar: '#CFC8B6', blue: '#3C5670',
};
const PMAP = {
  chair: 'green', bell: 'gilt',
  sky: 'sage', wallp: 'wallp', wallpS: 'wallpS', panel: 'stoneDk', panelDk: 'slab', panelLt: 'wood',
  frame: 'cream', glass: 'glass', glassLt: 'cream', paper: 'cream', paperDk: 'unfDk',
  wood: 'wood', woodDk: 'stoneDk', woodLt: 'woodLt', green: 'green', greenDk: 'ink', greenLt: 'greenLt',
  signG: 'green', gilt: 'gilt', giltDk: 'giltDk', brick: 'brick', brickDk: 'brickDk',
  kraft: 'kraft', kraftDk: 'giltDk', string: 'giltDk', crate: 'kraft', crateDk: 'giltDk',
  metal: 'slate', iron: 'ink', cellar: 'cellar', cellarDk: 'unfDk', cellarUnf: 'unf',
  unf: 'unf', unfDk: 'unfDk', unfProp: 'unfDk', ladder: 'woodLt', sheet: 'cream', sheetDk: 'unf', lath: 'unfDk',
  stone: 'stone', stoneDk: 'stoneDk', slab: 'slab', slate: 'slate', slateLt: 'slateLt', cornice: 'slab',
  earth: 'earth', lineR: 'brick', lineB: 'blue', lineG: 'green', lineY: 'gilt', capBlue: 'blue',
  trunk: 'stone', pot: 'brick', leaf: 'greenLt', lampGlass: 'glow', glow: 'glow', open: 'cream', openDk: 'unf',
  kerb: 'brickDk', person: 'ink', ink: 'ink', sack: 'unfDk', wire: 'slate',
};
const PDK = { wallp: 'wallpS', wood: 'stoneDk', woodLt: 'wood', green: 'greenDk', greenLt: 'green', kraft: 'giltDk', unfDk: 'giltDk', cream: 'unf', unf: 'unfDk', brick: 'brickDk', gilt: 'giltDk', stone: 'stoneDk', blue: 'ink', slate: 'ink' };

const FONT = {
  '[': ['11', '1.', '1.', '1.', '11'], ']': ['11', '.1', '.1', '.1', '11'], ' ': ['..', '..', '..', '..', '..'],
  C: ['.11', '1..', '1..', '1..', '.11'], O: ['.1.', '1.1', '1.1', '1.1', '.1.'], M: ['1...1', '11.11', '1.1.1', '1...1', '1...1'],
  P: ['11.', '1.1', '11.', '1..', '1..'], A: ['.1.', '1.1', '111', '1.1', '1.1'], N: ['1..1', '11.1', '1.11', '1..1', '1..1'],
  Y: ['1.1', '1.1', '.1.', '.1.', '.1.'], E: ['111', '1..', '11.', '1..', '111'], X: ['1.1', '1.1', '.1.', '1.1', '1.1'],
  R: ['11.', '1.1', '11.', '1.1', '1.1'], S: ['.11', '1..', '.1.', '..1', '11.'],
};

function pixel() {
  const W = 120, H = 240;
  const buf = new Array(W * H).fill(PX.sage);
  const groups = buildScene();
  const col = (c, sh) => { let k = PMAP[c] ?? 'ink'; if (sh && PDK[k]) k = PDK[k]; return PX[k]; };

  function rasterPrim(pr, put) {
    const c = col(pr.c, pr.sh);
    if (pr.t === 'r') {
      const x0 = Math.round(pr.x), y0 = Math.round(pr.y);
      const x1 = Math.max(x0 + 1, Math.round(pr.x + pr.w)), y1 = Math.max(y0 + 1, Math.round(pr.y + pr.h));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) put(x, y, c);
    } else if (pr.t === 'p' || pr.t === 'e') {
      let any = false;
      let minX, maxX, minY, maxY, inside;
      if (pr.t === 'p') {
        const xs = pr.pts.map((p) => p[0]), ys = pr.pts.map((p) => p[1]);
        minX = Math.floor(Math.min(...xs)); maxX = Math.ceil(Math.max(...xs)); minY = Math.floor(Math.min(...ys)); maxY = Math.ceil(Math.max(...ys));
        inside = (px, py) => {
          let ins = false; const pts = pr.pts;
          for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const [xi, yi] = pts[i], [xj, yj] = pts[j];
            if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) ins = !ins;
          }
          return ins;
        };
      } else {
        minX = Math.floor(pr.cx - pr.rx); maxX = Math.ceil(pr.cx + pr.rx); minY = Math.floor(pr.cy - pr.ry); maxY = Math.ceil(pr.cy + pr.ry);
        inside = (px, py) => ((px - pr.cx) / pr.rx) ** 2 + ((py - pr.cy) / pr.ry) ** 2 <= 1.05;
      }
      for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) if (inside(x + 0.5, y + 0.5)) { put(x, y, c); any = true; }
      if (!any) {
        const cx = pr.t === 'e' ? pr.cx : pr.pts.reduce((a, p) => a + p[0], 0) / pr.pts.length;
        const cy = pr.t === 'e' ? pr.cy : pr.pts.reduce((a, p) => a + p[1], 0) / pr.pts.length;
        put(Math.floor(cx), Math.floor(cy), c);
      }
    } else if (pr.t === 'l') {
      for (let i = 0; i + 1 < pr.pts.length; i++) {
        let [x0, y0] = pr.pts[i].map(Math.floor), [x1, y1] = pr.pts[i + 1].map(Math.floor);
        const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
          put(x0, y0, c);
          if (x0 === x1 && y0 === y1) break;
          const e2 = 2 * err;
          if (e2 >= dy) { err += dy; x0 += sx; }
          if (e2 <= dx) { err += dx; y0 += sy; }
        }
      }
    }
  }
  const personPx = (cx0, foot, pose, put) => {
    const cx = Math.floor(cx0), t = foot - 15;
    const P = (x, y) => put(x, y, PX.ink);
    for (let y = 0; y < 3; y++) for (let x = -1; x <= 1; x++) P(cx + x, t + y);
    P(cx, t + 3);
    for (let x = -2; x <= 2; x++) P(cx + x, t + 4);
    for (let y = 5; y < 10; y++) for (let x = -2; x <= 2; x++) if (!(y > 7 && Math.abs(x) === 2)) P(cx + x, t + y);
    for (let y = 10; y < 15; y++) { P(cx - 1, t + y); P(cx + 1, t + y); }
    P(cx - 2, t + 14); P(cx + 2, t + 14);
    if (pose === 'point') {
      P(cx - 3, t + 4); P(cx - 4, t + 3); P(cx - 5, t + 2); P(cx - 5, t + 1); P(cx - 6, t); P(cx - 6, t - 1); P(cx - 7, t - 2);
      for (let y = 5; y < 10; y++) P(cx + 3, t + y);
    } else if (pose === 'carry') {
      for (let y = 5; y < 9; y++) { P(cx - 3, t + y); P(cx + 3, t + y); }
      for (let x = -2; x <= 2; x++) P(cx + x, t - 1);
      P(cx + 3, t);
      // parcel, outlined
      for (let y = 5; y <= 10; y++) for (let x = -4; x <= 4; x++) put(cx + x, t + y, (y === 5 || y === 10 || Math.abs(x) === 4) ? PX.ink : (x === 0 ? PX.giltDk : PX.kraft));
    } else {
      for (let y = 5; y < 10; y++) { P(cx - 3, t + y); P(cx + 3, t + y); }
    }
  };
  const SPR = {
    phone: [25, 96, ['.kk..', '.ks.s', '..s.s', '..s.s', '..s..', '..s..', '.sss.']],
    bell: [37, 184, ['..G..', '.ggg.', 'ggggg', 'GGGGG']],
    teapot: [35, 67, ['..G.....', '.ggg....', 'ggggg.cc', '.ggg..cc']],
    sounder: [85, 99, ['kkkkk.', '.g.g..', '.g.g..', 'wwwwww']],
    key: [92, 99, ['.....k', '...GG.', '.GG...', 'wwwwww']],
    glamp: [100, 97, ['.eeeeee.', 'eeeeeeee', '...ll...', '...G....', '...G....', '..GGG...']],
    inkwell: [24, 183, ['...c', '..c.', '.c..', 'kk..', 'kk..']],
  };
  const SC = { k: PX.ink, s: PX.slate, g: PX.gilt, G: PX.giltDk, w: PX.wood, c: PX.cream, e: PX.green, l: PX.glow };
  for (const g of groups) {
    const layer = new Map();
    const put = (x, y, c) => { if (x >= 0 && x < W && y >= 0 && y < H) layer.set(y * W + x, c); };
    const spr = SPR[g.id];
    if (spr) spr[2].forEach((row, ry) => [...row].forEach((ch, rx) => { if (ch !== '.') put(spr[0] + rx, spr[1] + ry, SC[ch]); }));
    for (const pr of (spr ? [] : g.prims)) {
      if (pr.noPx) continue;
      if (pr.t === 's') {
        if (pr.kind === 'person') personPx(pr.cx, pr.foot, pr.pose, put);
        if (pr.kind === 'sign') {
          const chars = [...pr.text];
          const width = chars.reduce((a, ch) => a + FONT[ch][0].length + 1, -1);
          let x = Math.round(pr.x - width / 2);
          const y0 = 153;
          for (const ch of chars) {
            const gl = FONT[ch];
            gl.forEach((row, ry) => [...row].forEach((v, rx) => { if (v === '1') put(x + rx, y0 + ry, PX.gilt); }));
            x += gl[0].length + 1;
          }
        }
        continue;
      }
      rasterPrim(pr, put);
    }
    if (g.pxEdge) {
      const dark = { [PX.kraft]: PX.giltDk, [PX.cream]: PX.unfDk, [PX.giltDk]: PX.stoneDk };
      const light = { [PX.kraft]: PX.gilt, [PX.giltDk]: PX.kraft };
      const upd = [];
      for (const [k, c] of layer) {
        const x = k % W, y = (k - x) / W;
        if (!layer.has(k + 1) || !layer.has(k + W)) upd.push([k, dark[c] ?? c]);
        else if (!layer.has(k - W) && light[c]) upd.push([k, light[c]]);
      }
      for (const [k, c] of upd) layer.set(k, c);
    } else if (g.outline) {
      for (const k of layer.keys()) {
        const x = k % W, y = (k - x) / W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
          const nk = ny * W + nx;
          if (!layer.has(nk)) buf[nk] = PX.ink;
        }
      }
    }
    for (const [k, c] of layer) buf[k] = c;
  }
  // merge into rects: horizontal runs, then stack identical runs vertically
  const runs = [];
  const open = new Map();
  for (let y = 0; y < H; y++) {
    const rowRuns = [];
    let x = 0;
    while (x < W) { const c = buf[y * W + x]; let x2 = x + 1; while (x2 < W && buf[y * W + x2] === c) x2++; rowRuns.push([x, x2, c]); x = x2; }
    const next = new Map();
    for (const [a, b, c] of rowRuns) {
      const key = a + ':' + b + ':' + c;
      const prev = open.get(key);
      if (prev) { prev.h++; next.set(key, prev); } else { const r = { x: a, y, w: b - a, h: 1, c }; runs.push(r); next.set(key, r); }
    }
    open.clear(); for (const [k, v] of next) open.set(k, v);
  }
  const used = new Set(buf);
  const bg = PX.sage;
  const rects = runs.filter((r) => r.c !== bg).map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.c}"></rect>`);
  return { svg: `<svg width="360" height="720" viewBox="0 0 120 240" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="The Boston building in cutaway, pixel art"><rect x="0" y="0" width="120" height="240" fill="${bg}"></rect>${rects.join('')}</svg>`, colours: used.size, rects: rects.length };
}

// ---------------- boards ----------------
function board(title, svg, bg) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600&amp;family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&amp;display=swap">
<style>
body{margin:0}
</style>
</helmet>
<div style="width: 360px; height: 720px; position: relative; overflow: hidden; background: ${bg}">
${svg}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":360,"height":720}}'>
class Component extends DCLogic {
renderVals() {
return {};
}
}
</script>
</body>
</html>
`;
}

const outDir = process.argv[2];
fs.mkdirSync(outDir, { recursive: true });
const house = {
  HouseBoston: ['House style: Boston', vector(styleH, { city: 'boston' }), H.sky],
  HouseNewYork: ['House style: New York', vector(styleH, { city: 'nyc' }), H.sky],
  HouseBostonNight: ['House style: Boston at dusk', vector(styleH, { city: 'boston', night: true }), '#2A3440'],
  HouseNewYorkNight: ['House style: New York at dusk', vector(styleH, { city: 'nyc', night: true }), '#2A3440'],
};
for (const [k, [t, svg, bg]] of Object.entries(house)) fs.writeFileSync(path.join(outDir, k + '.dc.html'), board(t, svg, bg));
const keys = Object.keys(house);
fs.writeFileSync(path.join(outDir, '..', 'preview2.html'), `<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&display=swap"><style>body{margin:0;background:#888;display:flex;gap:20px;padding:20px;align-items:flex-start}</style></head><body>${keys.map((k) => `<div>${house[k][1]}</div>`).join('')}</body></html>`);
fs.writeFileSync(path.join(outDir, '..', 'thumbs2.html'), `<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&display=swap"><style>body{margin:0;background:#888;display:flex;gap:10px;padding:10px}</style></head><body>${keys.map((k) => `<div style="width:90px;height:180px">${house[k][1].replace('width="360" height="720"', 'width="90" height="180"')}</div>`).join('')}</body></html>`);
