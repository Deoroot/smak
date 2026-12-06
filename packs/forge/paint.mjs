// The forge: the textures painted by hand (by code, with their seed: they always come out the same), at SIDE x SIDE px,
// repeatable across the four edges and with 32 colours at most (4 inks x 8 tones, with ordered dither). No photos or
// AI. No engine or Node: both viewers use it (viewer/textures.js) and test/forge.mjs.
import { materialDef, SIDE, TONES, DITHER } from "./materials.mjs";

// -- seeded random and repeatable noise --
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; };
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const md = (a, n) => ((a % n) + n) % n;
/** Repeatable value noise: a grid of `cells` x `cells` that wraps around, smoothly interpolated. Returns f(x, y) in [0, 1]. */
function repeatableNoise(r, cells) {
  const g = Array.from({ length: cells * cells }, r), step = SIDE / cells;
  const s = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / step, fy = y / step, i = Math.floor(fx), j = Math.floor(fy), u = s(fx - i), v = s(fy - j);
    const at = (a, b) => g[md(b, cells) * cells + md(a, cells)];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}
/** Noise of several octaves (4, 8 and 16 cells), in [-0.5, 0.5]. */
function fbm(r) {
  const o = [repeatableNoise(r, 4), repeatableNoise(r, 8), repeatableNoise(r, 16)];
  return (x, y) => (o[0](x, y) * 0.5 + o[1](x, y) * 0.3 + o[2](x, y) * 0.2) - 0.5;
}

// -- patterns: each one fills ink (0..3) and light (0..1, 0.5 = the base colour) of each pixel --
/** Courses of pieces (ashlar, bricks, flagstones): random cuts in each course, dark joint, light edge on top and
 *  dark at the bottom. variation 0 = equal pieces with staggered joints. */
function coursed(m, r, px) {
  const n = fbm(r), rows = SIDE / m.course;
  for (let f = 0; f < rows; f++) {
    // cuts of the course: of `piece` +/- variation, that close exactly at SIDE
    const cuts = [], start = m.variation ? Math.floor(r() * SIDE) : (f % 2) * (m.piece / 2);
    if (m.variation) { let x = 0; while (SIDE - x > m.piece * 1.4) { x += Math.round(m.piece * (1 + (r() * 2 - 1) * m.variation)); cuts.push(x); } }
    else for (let x = m.piece; x < SIDE; x += m.piece) cuts.push(x);
    const tones = [...cuts, SIDE].map(() => (r() * 2 - 1) * m.tone);
    for (let y = f * m.course; y < (f + 1) * m.course; y++) for (let x0 = 0; x0 < SIDE; x0++) {
      const x = md(x0 - start, SIDE), k = cuts.findIndex((c) => x < c), i = k < 0 ? cuts.length : k;
      const left = i ? cuts[i - 1] : 0, dy = y - f * m.course;
      if (dy < m.joint || x - left < m.joint) { px(x0, y, 1, 0.45 + n(x0, y) * 0.3); continue; }
      const edge = dy === m.joint ? 0.1 : dy === m.course - 1 ? -0.1 : 0;
      px(x0, y, (i % 3 === 2 && m.inks.length > 2) ? 2 : 0, 0.5 + tones[i] + n(x0, y) * m.noise * 2 + edge);
    }
  }
}
/** Rubble masonry: irregular stones (Voronoi cells that wrap around) with mortar between them. */
function rubble(m, r, px) {
  const n = fbm(r), k = m.grid, c0 = SIDE / k, pts = [];
  // one centre per cell of a k x k grid, moved at random inside it: stones of similar size
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) pts.push([(i + 0.15 + r() * 0.7) * c0 + (j % 2) * c0 * 0.5, (j + 0.15 + r() * 0.7) * c0, (r() * 2 - 1) * m.tone, Math.floor(r() * (m.inks.length - 1))]);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let d1 = 1e9, d2 = 1e9, c = null;
    for (const p of pts) {
      const dx = Math.abs(x - p[0]), dy = Math.abs(y - p[1]), d = Math.hypot(Math.min(dx, SIDE - dx), Math.min(dy, SIDE - dy));
      if (d < d1) { d2 = d1; d1 = d; c = p; } else if (d < d2) d2 = d;
    }
    const edge = (d2 - d1) / (d2 + d1);
    if (edge < m.joint) px(x, y, 1, 0.5 + n(x, y) * 0.3);
    else px(x, y, c[3] === 0 ? 0 : c[3] + 1, 0.5 + c[2] + n(x, y) * m.noise * 2 + Math.min(0.12, edge * 0.4) - 0.04);
  }
}
/** Spanish tile: courses of curved tiles (light on the ridge, dark in the channels) that overlap one another. */
function tiles(m, r, px) {
  const n = fbm(r), rows = SIDE / m.course, cols = SIDE / m.piece;
  const tones = Array.from({ length: rows * cols }, () => [(r() * 2 - 1) * m.tone, r() < 0.15]);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const f = Math.floor(y / m.course), xs = md(x - (f % 2) * (m.piece / 2), SIDE), c = Math.floor(xs / m.piece);
    const u = (xs % m.piece + 0.5) / m.piece, v = (y % m.course + 0.5) / m.course, [t, other] = tones[f * cols + c];
    const ridge = Math.sin(u * Math.PI) - 0.5, shade = v < 0.2 ? -0.35 : 0;
    if (u < 0.08 || u > 0.92) { px(x, y, 1, 0.5 + n(x, y) * 0.2); continue; }
    px(x, y, other ? 2 : 0, 0.5 + t + ridge * 0.3 + shade + n(x, y) * m.noise * 2);
  }
}
/** Plaster: smooth with damp stains and, where it has fallen, the stone underneath. */
function plaster(m, r, px) {
  const n = fbm(r), stains = repeatableNoise(r, 4), fallen = fbm(r);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const c = fallen(x, y) + 0.5;
    if (c > m.flaking) { px(x, y, 1, 0.5 + n(x, y) * 0.3 + (c > m.flaking + 0.03 ? 0 : -0.2)); continue; }
    const stain = stains(x, y) > 1 - m.stains;
    px(x, y, stain ? 2 : 0, 0.5 + n(x, y) * m.noise * 2 - (stain ? 0.06 : 0));
  }
}
/** Planks along x: courses of planks of random length, with grain, dark joint and the odd knot. */
function planks(m, r, px) {
  const n = fbm(r), rows = SIDE / m.course;
  for (let f = 0; f < rows; f++) {
    const cuts = [], start = Math.floor(r() * SIDE);
    let x = 0;
    while (true) { const l = Math.round(m.length[0] + r() * (m.length[1] - m.length[0])); if (x + l >= SIDE - m.length[0] / 2) break; x += l; cuts.push(x); }
    const tones = [...cuts, SIDE].map(() => [(r() * 2 - 1) * m.tone, r() * 6, r() < 0.3 ? [r() * SIDE, 1 + r() * (m.course - 2)] : null]);
    for (let y = f * m.course; y < (f + 1) * m.course; y++) for (let x0 = 0; x0 < SIDE; x0++) {
      const xs = md(x0 - start, SIDE), k = cuts.findIndex((c) => xs < c), i = k < 0 ? cuts.length : k;
      const dy = y - f * m.course;
      if (dy === 0 || xs === (i ? cuts[i - 1] : 0)) { px(x0, y, 1, 0.5 + n(x0, y) * 0.2); continue; }
      const [t, phase, knot] = tones[i];
      const grain = Math.sin(dy * 1.7 + phase + n(x0, y) * 6) * m.grain;
      const inKnot = knot && Math.hypot(md(xs - knot[0] + SIDE / 2, SIDE) - SIDE / 2, (dy - knot[1]) * 2) < 1.6;
      px(x0, y, inKnot ? 1 : i % 2 ? 2 : 0, 0.5 + t + grain + n(x0, y) * m.noise * 2 + (dy === m.course - 1 ? -0.08 : 0) + (inKnot ? 0.1 : 0));
    }
  }
}
/** Earth: coarse noise, dark stains and light pebbles. */
function earth(m, r, px) {
  const n = fbm(r), dark = repeatableNoise(r, 4), g = new Set();
  for (let i = 0; i < m.pebbles; i++) { const x = Math.floor(r() * SIDE), y = Math.floor(r() * SIDE); g.add(`${x},${y}`); if (r() < 0.4) g.add(`${md(x + 1, SIDE)},${y}`); }
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    if (g.has(`${x},${y}`)) { px(x, y, 1, 0.6 + n(x, y) * 0.3); continue; }
    px(x, y, dark(x, y) > 0.68 ? 2 : 0, 0.5 + n(x, y) * m.noise * 2);
  }
}
/** Grass: background with bare patches of earth and short light and dark blades. */
function grass(m, r, px) {
  const n = fbm(r), bare = repeatableNoise(r, 4), light = new Map();
  for (let i = 0; i < m.blades; i++) {
    const x = Math.floor(r() * SIDE), y = Math.floor(r() * SIDE), l = 2 + Math.floor(r() * 2), d = r() < 0.6 ? 0.16 : -0.16;
    for (let k = 0; k < l; k++) light.set(`${x},${md(y + k, SIDE)}`, d);
  }
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    if (bare(x, y) < m.bald_patches) { px(x, y, 1, 0.45 + n(x, y) * 0.3); continue; }
    px(x, y, n(x, y) > 0.12 ? 2 : 0, 0.5 + n(x, y) * m.noise * 2 + (light.get(`${x},${y}`) ?? 0));
  }
}
/** Water: horizontal waves bent by the noise, with glints. */
function water(m, r, px) {
  const n = fbm(r);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const o = Math.sin(((y + n(x, y) * 10) / SIDE) * m.waves * 2 * Math.PI);
    if (o > 0.93) px(x, y, 1, 0.45); else px(x, y, 0, 0.5 + o * 0.12 + n(x, y) * m.noise);
  }
}
// keyed by the materials' `pattern` names
const PATTERNS = { coursed: coursed, rubble: rubble, tile: tiles, plaster: plaster, boards: planks, earth: earth, grass: grass, water: water };

// -- from ink and light to colours: 8 tones per ink, ordered dither --
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** The TONES colours of an ink: from 55 % to 145 % of the base colour. */
export const tonesOf = (hex) => Array.from({ length: TONES }, (_, k) => rgb(hex).map((c) => Math.max(0, Math.min(255, Math.round(c * (0.55 + (0.9 * k) / (TONES - 1)))))));

/** Paints a material: { side, data } with RGBA data (Uint8ClampedArray), row 0 = v 0. Always the same for the same name.
 *  own: the sheet's own materials (they come before the forge's). */
export function paint(name, own) {
  const m = materialDef(name, own);
  if (!m) throw new Error(`there is no material "${name}"`);
  if (!PATTERNS[m.pattern]) throw new Error(`material "${name}": there is no pattern "${m.pattern}" (there are ${Object.keys(PATTERNS).join(", ")})`);
  const inks = m.inks.map(tonesOf), data = new Uint8ClampedArray(SIDE * SIDE * 4);
  const px = (x, y, ink, light) => {
    const b = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * DITHER / (TONES - 1);
    const k = Math.max(0, Math.min(TONES - 1, Math.round((light + b) * (TONES - 1)))), c = inks[Math.min(ink, inks.length - 1)][k], i = (y * SIDE + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  };
  PATTERNS[m.pattern](m, seeded(hash(name)), px);
  return { side: SIDE, data: data };
}
