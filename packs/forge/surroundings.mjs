// The forge's surroundings: the land around the compound. The terrain (a high with its flat, which drops towards the
// edges), the road that leaves the entrance and goes down to the map's edge, the forest and the treeline: a closed row of
// trees that lets nobody leave the level except by the end of the road. The sheet asks for it with "surroundings"; without it,
// the place is only the building (the sampler).
// The plan is fixed and so is the land: the surroundings come from their own seed (surroundings.seed), not the forge's,
// so changing the seed does not move them or spend random numbers of the props and enemies.
// No Node: used by forge.mjs (makeSurroundings), checks.mjs (SURROUNDINGS_CHECKS) and the viewer (surroundings.js),
// which draws the same terrain with heightAt().
//
// The sheet ("surroundings"; metres):
//   seed, margin          the land's seed; how much land there is around the rooms, on each side
//   level                    the compound's flat: a little below the rooms' floors
//   apron, slope, drop    flat around the rooms; then it drops `drop` m along `slope` m
//   roughness                how much the terrain rises and falls outside the flat (noise)
//   path: { from, side, width, gradient, curve, batter, end }   leaves side `side` (n, s, e, w) of room
//            `from` to the map's edge; never steeper than `gradient`; where the terrain falls more, it goes on an
//            embankment (`batter` m of transition). `end`: where it leads (the level's exit by the road)
//   forest: { clearing, density, separation, height }   no trees within `clearing` m of the rooms; trees per m²
//   treeline: { margin, spacing }  the row of trees that closes the level, `margin` m from the edge, one every `spacing` m
//   sky, floor, base_ground      sky colour (provisional: the good one goes in the visual profile) and materials of the terrain
//                            and the road (materials.mjs)
//   grounds: { rock, leaf_litter, trodden }   which ground is where, besides `floor` (groundAt): rock where the
//            slope passes rock.gradient; leaf litter in the forest, more in the low parts (the damp); `base_ground` on the
//            road and its edge (trodden.verge m) and, half and half, on the trodden flat around the rooms
//   profiles: { name: "assets/profiles/<place>/surroundings.tres" }   the skies to try (the viewer reads them; the first
//            is the default)
//   forest.species_mix: { conifer, broadleaf }   split of the trees (by their place, spending no random)

/** The body that must not pass between two treeline trunks: the walker's radius (viewer/walk.js). */
export const BODY_RADIUS = 0.3;
/** The highest step climbed without jumping (viewer/walk.js): what tells a slope from a cliff. */
export const MAX_STEP = 0.35;
/** Grid of the treeline walk (m). */
export const TREELINE_CELL = 0.5;
/** Trunk of the trees (radius, m) and of the treeline's. */
const TRUNK = [0.18, 0.32], TREELINE_TRUNK = 0.25;
/** Default grounds (groundAt): the slope from which rock shows (and how much more for it to be all rock), the worn
 *  edge of the road (m) and the trodden flat (0..1). */
const GROUNDS = { rock: { mat: "rock", gradient: 0.45, transition: 0.25 }, leaf_litter: { mat: "leaf_litter", from: 4, deep: 6 }, trodden: { verge: 1.5, flat: 0.55 } };

const smooth = (t) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const r2 = (v) => Math.round(v * 100) / 100;

/** Repeatable random (mulberry32): () → [0, 1). */
function random(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (x, z, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(s + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
};
/** Value noise in [-1, 1], smooth, repeatable by seed. */
function noise(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z), u = smooth(x - ix), v = smooth(z - iz);
  const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Distance in plan from (x, z) to the rooms' footprint (0 inside). The underground ones count too
 *  (underground): the flat continues over cellars and catacombs, which the land covers (checks.mjs, "roofing"). */
export function footprintDistance(ent, x, z) {
  let m = Infinity;
  for (const [x0, z0, x1, z1] of [...ent.footprint, ...(ent.underground ?? [])]) m = Math.min(m, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return m;
}
/** The closest point of the road: { r: distance in plan to the axis, y: the road's height there, i: leg }. */
export function nearTrail(ent, x, z) {
  const p = ent.path?.points;
  let best = { r: Infinity, y: 0, i: -1 };
  if (!p) return best;
  for (let i = 0; i + 1 < p.length; i += 1) {
    const [ax, ay, az] = p[i], [bx, by, bz] = p[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const r = Math.hypot(x - ax - t * dx, z - az - t * dz);
    if (r < best.r) best = { r, y: ay + t * (by - ay), i };
  }
  return best;
}
/** The terrain without the road: the flat around the rooms, the slope and the noise outside the flat. */
function baseHeight(ent, x, z) {
  const d = footprintDistance(ent, x, z) - ent.apron;
  if (d <= 0) return ent.level;
  const n = noise(x / 16, z / 16, ent.seed) * 0.7 + noise(x / 6, z / 6, ent.seed + 1) * 0.3;
  return ent.level - ent.drop * smooth(d / ent.slope) + ent.roughness * n * smooth(d / 8);
}
/** The terrain's height at (x, z): the base, and the road with its embankment or its cutting. */
export function heightAt(ent, x, z) {
  const h = baseHeight(ent, x, z), c = ent.path;
  if (!c) return h;
  const { r, y } = nearTrail(ent, x, z), a = c.width / 2 + 0.5;
  if (r <= a) return y;
  return r < a + c.batter ? y + (h - y) * smooth((r - a) / c.batter) : h;
}
/** The terrain's slope at (x, z) (rise per metre, differences of 0.5 m). */
export function slopeAt(ent, x, z) {
  const e = 0.5, gx = (heightAt(ent, x + e, z) - heightAt(ent, x - e, z)) / (2 * e), gz = (heightAt(ent, x, z + e) - heightAt(ent, x, z - e)) / (2 * e);
  return Math.hypot(gx, gz);
}
/** Which ground is at (x, z), as weights from 0 to 1 over the usual one (`floor`): { base_ground, rock, leaf_litter }. The viewer
 *  picks per pixel the first whose weight passes a dithered threshold (no colour mixing: edges of loose pixels). */
export function groundAt(ent, x, z) {
  const S = ent.grounds ?? GROUNDS, c = ent.path, d = footprintDistance(ent, x, z);
  const n = noise(x / 3, z / 3, ent.seed + 7) * 0.5 + 0.5;
  let base_ground = 0;
  if (c?.points?.length) { const r = nearTrail(ent, x, z).r - c.width / 2; base_ground = r <= 0 ? 1 : 1 - smooth(r / S.trodden.verge + (n - 0.5) * 0.6); }
  if (d < ent.apron) base_ground = Math.max(base_ground, S.trodden.flat * (1 - smooth((d - ent.apron * 0.5) / (ent.apron * 0.5))) * (0.6 + 0.8 * n));
  const rock = smooth((slopeAt(ent, x, z) - S.rock.gradient) / S.rock.transition + (n - 0.5) * 0.5);
  const deep = smooth((ent.level - heightAt(ent, x, z)) / S.leaf_litter.deep);
  const leaf_litter = smooth((d - ent.forest.clearing + S.leaf_litter.from) / 12) * (0.25 + 0.6 * deep) * (0.5 + n);
  const r2c = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  return { base_ground: r2c(base_ground), rock: r2c(rock), leaf_litter: r2c(leaf_litter) };
}
/** A tree's species and seed, by its place (they do not spend the surroundings' random). */
export function speciesOf(ent, t) {
  const h = (hash(Math.round(t.x * 10), Math.round(t.z * 10), ent.seed + 3) + 1) / 2, e = ent.forest.species_mix ?? { conifer: 1 };
  const total = Object.values(e).reduce((a, b) => a + b, 0) || 1;
  let acc = 0, species = Object.keys(e)[0] ?? "conifer";
  for (const [k, v] of Object.entries(e)) { acc += v / total; if (h < acc) { species = k; break; } }
  return { species, seed: Math.floor(((hash(Math.round(t.z * 10), Math.round(t.x * 10), ent.seed + 5) + 1) / 2) * 1e6) };
}

/** Is (x, z) inside the treeline (the playable part)? */
export const insideTreeline = (ent, x, z) => {
  const m = ent.treeline.margin, [X0, Z0, X1, Z1] = ent.box;
  return x > X0 + m && x < X1 - m && z > Z0 + m && z < Z1 - m;
};

// ── a sheet's surroundings ──
const SIDES = { w: [-1, 0], e: [1, 0], n: [0, -1], s: [0, 1] };

/** The terrain's holes ([x0, z0, x1, z1]): the underground rooms that cross it (a stair going down) and the shaft of
 *  each trapdoor that goes down to an underground room. The viewer does not draw the terrain there (viewer/surroundings.js). */
export function terrainHoles(plan) {
  const ent = plan.surroundings, out = [];
  if (!ent) return out;
  for (const s of plan.rooms) if ((s.y0 ?? 0) < ent.level - 0.01 && (s.y0 ?? 0) + s.height > ent.level) out.push([...s.box]);
  for (const p of plan.doors) if (p.axis === "y" && !p.error && p.fromY < ent.level && p.y >= ent.level) out.push([p.x - p.width / 2, p.z - p.length / 2, p.x + p.width / 2, p.z + p.length / 2]);
  return out;
}

/** From the sheet's "surroundings" and its rooms (the forge's) to the plan's surroundings; null if the sheet does not ask for it. */
export function makeSurroundings(sheet, rooms) {
  const h = sheet.surroundings;
  if (!h) return null;
  const all = [...rooms.values()];
  const footprint = all.filter((s) => (s.y0 ?? 0) >= -0.01).map((s) => s.box);
  const underground = all.filter((s) => (s.y0 ?? 0) < -0.01).map((s) => s.box);
  const M = h.margin ?? 50;
  const box = [Math.min(...all.map((s) => s.box[0])) - M, Math.min(...all.map((s) => s.box[1])) - M, Math.max(...all.map((s) => s.box[2])) + M, Math.max(...all.map((s) => s.box[3])) + M];
  const ent = {
    rule: "surroundings", seed: h.seed ?? 1, box, footprint, underground,
    level: h.level ?? -0.1, apron: h.apron ?? 6, slope: h.slope ?? 40, drop: h.drop ?? 12, roughness: h.roughness ?? 1,
    forest: { clearing: 12, density: 0.02, separation: 3, height: [6, 12], ...h.forest },
    treeline: { margin: 3, spacing: 0.8, ...h.treeline },
    sky: h.sky ?? null, floor: h.floor ?? "grass", base_ground: h.base_ground ?? "earth",
    grounds: { rock: { ...GROUNDS.rock, ...h.grounds?.rock }, leaf_litter: { ...GROUNDS.leaf_litter, ...h.grounds?.leaf_litter }, trodden: { ...GROUNDS.trodden, ...h.grounds?.trodden } },
    profiles: h.profiles ?? null,
    path: null, trees: [],
  };
  const r = random(ent.seed);
  if (h.path) ent.path = makeTrail(ent, h.path, rooms.get(h.path.from), r);
  ent.trees = [...makeTreeline(ent, r), ...makeForest(ent, r)];
  for (const t of ent.trees) Object.assign(t, speciesOf(ent, t));
  return ent;
}

function makeTrail(ent, c, room, r) {
  const trail = { rule: "surroundings.path", from: c.from, side: c.side, width: c.width ?? 3.5, gradient: c.gradient ?? 0.15, batter: c.batter ?? 10, end: c.end ?? null, points: [] };
  if (!room || !SIDES[c.side]) { trail.error = `surroundings.path: there is no room «${c.from}» or the side «${c.side}» is not n, s, e or o`; return trail; }
  const [x0, z0, x1, z1] = room.box, [dx, dz] = SIDES[c.side], [px, pz] = [-dz, dx];
  const sx = dx < 0 ? x0 : dx > 0 ? x1 : (x0 + x1) / 2, sz = dz < 0 ? z0 : dz > 0 ? z1 : (z0 + z1) / 2;
  const phase = r() * Math.PI * 2, curve = c.curve ?? 6, STEP = 2;
  const outside = (x, z) => x < ent.box[0] || x > ent.box[2] || z < ent.box[1] || z > ent.box[3];
  let y = ent.level, before = null;
  for (let t = 0; ; t += STEP) {
    const lat = curve * smooth(t / 15) * Math.sin(t / 23 + phase) - curve * smooth(t / 15) * Math.sin(phase);
    const x = sx + dx * t + px * lat, z = sz + dz * t + pz * lat;
    if (before) {
      const l = Math.hypot(x - before[0], z - before[2]), base = baseHeight(ent, x, z);
      y = Math.min(y + trail.gradient * l, Math.max(y - trail.gradient * l, base));
    }
    before = [r2(x), r2(y), r2(z)];
    trail.points.push(before);
    if (outside(x, z)) break;
  }
  return trail;
}

/** The treeline: a row of trunks `margin` m from the edge, one every `spacing`, open only where the road crosses it. */
function makeTreeline(ent, r) {
  const { margin: m, spacing } = ent.treeline, [X0, Z0, X1, Z1] = ent.box, out = [];
  const sides = [[X0 + m, Z0 + m, 1, 0, X1 - X0 - 2 * m], [X1 - m, Z0 + m, 0, 1, Z1 - Z0 - 2 * m], [X1 - m, Z1 - m, -1, 0, X1 - X0 - 2 * m], [X0 + m, Z1 - m, 0, -1, Z1 - Z0 - 2 * m]];
  const gap = (ent.path?.width ?? 0) / 2 + 1.5;
  for (const [ax, az, ux, uz, length] of sides) {
    for (let t = 0; t < length; t += spacing) {
      const a = t + (r() - 0.5) * 0.2, b = (r() - 0.5) * 0.3; // along ±0.1 and across ±0.15: never more than 1 m between trunks
      const x = ax + ux * a - uz * b, z = az + uz * a + ux * b;
      if (ent.path && nearTrail(ent, x, z).r < gap) continue;
      out.push({ x: r2(x), z: r2(z), r: TREELINE_TRUNK, height: r2(7 + r() * 4), treeline: true });
    }
  }
  return out;
}

/** The forest: loose trees by darts, thicker away from the rooms; never in the clearing or on the road. */
function makeForest(ent, r) {
  const { clearing, density, separation, height } = ent.forest, [X0, Z0, X1, Z1] = ent.box, m = ent.treeline.margin + 1.5;
  const wanted = Math.round((X1 - X0) * (Z1 - Z0) * density), out = [], grid = new Map();
  const key = (x, z) => `${Math.floor(x / separation)},${Math.floor(z / separation)}`;
  const near = (x, z) => {
    const cx = Math.floor(x / separation), cz = Math.floor(z / separation);
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const t of grid.get(`${cx + i},${cz + j}`) ?? []) if (Math.hypot(t.x - x, t.z - z) < separation) return true;
    return false;
  };
  const gap = (ent.path?.width ?? 0) / 2 + 2;
  for (let k = 0; k < wanted * 6 && out.length < wanted; k += 1) {
    const x = X0 + m + r() * (X1 - X0 - 2 * m), z = Z0 + m + r() * (Z1 - Z0 - 2 * m), d = footprintDistance(ent, x, z);
    if (d < clearing || (ent.path && nearTrail(ent, x, z).r < gap) || r() > 0.25 + 0.75 * smooth((d - clearing) / 25) || near(x, z)) continue;
    const t = { x: r2(x), z: r2(z), r: r2(TRUNK[0] + r() * (TRUNK[1] - TRUNK[0])), height: r2(height[0] + r() * (height[1] - height[0])) };
    out.push(t);
    const c = key(x, z);
    if (!grid.has(c)) grid.set(c, []);
    grid.get(c).push(t);
  }
  return out;
}

// ── checks ──
const result = (id, faults) => ({ id, ok: faults.length === 0, faults });

/** footing: each ground-floor room sits on the terrain: it neither floats (a gap over 0.5 m) nor goes through it. */
function footing(plan) {
  const ent = plan.surroundings, f = [];
  if (!ent) return result("footing", f);
  for (const s of plan.rooms) {
    if (Math.abs(s.y0 ?? 0) > 0.01) continue;
    const [x0, z0, x1, z1] = s.box, top = (s.y0 ?? 0) - (s.type === "outdoor" ? 0.06 : 0);
    let worst = null;
    for (let x = x0 + 0.25; x <= x1 - 0.25 + 1e-9; x += 1) for (let z = z0 + 0.25; z <= z1 - 0.25 + 1e-9; z += 1) {
      const h = heightAt(ent, x, z), bad = h > top - 0.02 ? h - top : h < (s.y0 ?? 0) - 0.5 ? h - (s.y0 ?? 0) : 0;
      if (bad && (!worst || Math.abs(bad) > Math.abs(worst.bad))) worst = { bad, x, z };
    }
    if (worst) f.push(`${s.rule}: ${worst.bad > 0 ? `the terrain shows ${worst.bad.toFixed(2)} m through the floor` : `it is ${(-worst.bad).toFixed(2)} m below the floor (floating)`} at (${worst.x.toFixed(1)}, ${worst.z.toFixed(1)}) (surroundings.level ${ent.level})`);
  }
  return result("footing", f);
}

/** trail: the road leaves right next to its room, at the level of its floor, never steeper than its slope, and reaches the edge. */
function trail(plan) {
  const ent = plan.surroundings, f = [];
  if (!ent) return result("trail", f);
  const c = ent.path;
  if (!c) return result("trail", ["surroundings: it has no road (how the level is reached)"]);
  if (c.error) return result("trail", [c.error]);
  const s = plan.rooms.find((q) => q.id === c.from), p = c.points, [a] = p;
  const [x0, z0, x1, z1] = s.box, edge = Math.min(Math.abs(a[0] - x0), Math.abs(a[0] - x1), Math.abs(a[2] - z0), Math.abs(a[2] - z1));
  if (edge > 0.5 || Math.abs(a[1] - (s.y0 ?? 0)) > 0.25) f.push(`surroundings.path: it does not leave ${s.rule} (${edge.toFixed(1)} m from its wall, ${(a[1] - (s.y0 ?? 0)).toFixed(2)} m from its floor)`);
  for (let i = 0; i + 1 < p.length; i += 1) {
    const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][2] - p[i][2]), rise = Math.abs(p[i + 1][1] - p[i][1]) / l;
    if (rise > c.gradient + 0.006) { f.push(`surroundings.path: leg ${i} climbs ${(rise * 100).toFixed(0)} % (max. ${(c.gradient * 100).toFixed(0)} %) at (${p[i][0]}, ${p[i][2]})`); break; }
  }
  const [zx, , zz] = p[p.length - 1], [X0, Z0, X1, Z1] = ent.box;
  if (zx > X0 && zx < X1 && zz > Z0 && zz < Z1) f.push(`surroundings.path: it ends at (${zx}, ${zz}), inside the map: it does not reach the edge`);
  return result("trail", f);
}

/** trees: no tree in the rooms' clearing, on the road or outside the map. */
function trees(plan) {
  const ent = plan.surroundings, f = [];
  if (!ent) return result("trees", f);
  const [X0, Z0, X1, Z1] = ent.box, width = (ent.path?.width ?? 0) / 2 + 0.5;
  ent.trees.forEach((t, i) => {
    const d = footprintDistance(ent, t.x, t.z), cr = ent.path ? nearTrail(ent, t.x, t.z).r : Infinity;
    if (d < ent.forest.clearing) f.push(`surroundings.trees[${i}]: ${d.toFixed(1)} m from the rooms (clearing of ${ent.forest.clearing} m) at (${t.x}, ${t.z})`);
    else if (cr < width + t.r) f.push(`surroundings.trees[${i}]: on the road (${cr.toFixed(1)} m from its axis) at (${t.x}, ${t.z})`);
    else if (t.x < X0 || t.x > X1 || t.z < Z0 || t.z > Z1) f.push(`surroundings.trees[${i}]: outside the map at (${t.x}, ${t.z})`);
  });
  return result("trees", f);
}

/** treeline: walking from the entrance (grid of TREELINE_CELL m, steps of up to MAX_STEP, not passing between trunks
 *  closer than BODY_RADIUS), the treeline is left only by the end of the road, and the end of the road is reached. */
function treeline(plan) {
  const ent = plan.surroundings, f = [];
  if (!ent) return result("treeline", f);
  const c = ent.path;
  if (!c?.points?.length) return result("treeline", ["surroundings.treeline: without a road there is nowhere to start walking"]);
  const [X0, Z0, X1, Z1] = ent.box, C = TREELINE_CELL, nx = Math.ceil((X1 - X0) / C), nz = Math.ceil((Z1 - Z0) / C);
  const cx = (i) => X0 + (i + 0.5) * C, cz = (j) => Z0 + (j + 0.5) * C, id = (i, j) => j * nx + i;
  // the trunks, in 2 m buckets so as to look only at the close ones
  const buckets = new Map(), K = 2;
  for (const t of ent.trees) { const k = `${Math.floor(t.x / K)},${Math.floor(t.z / K)}`; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(t); }
  const nearTrunks = (x, z) => { const out = [], a = Math.floor(x / K), b = Math.floor(z / K); for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) out.push(...(buckets.get(`${a + i},${b + j}`) ?? [])); return out; };
  // does a body pass from (ax, az) to (bx, bz)? each trunk's distance to the leg, more than its radius and the body's
  const passes = (ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    for (const t of nearTrunks((ax + bx) / 2, (az + bz) / 2)) {
      const u = Math.min(1, Math.max(0, ((t.x - ax) * dx + (t.z - az) * dz) / l2));
      if (Math.hypot(t.x - ax - u * dx, t.z - az - u * dz) < t.r + BODY_RADIUS) return false;
    }
    return true;
  };
  const heights = new Float32Array(nx * nz).fill(NaN), H = (i, j) => { const k = id(i, j); if (Number.isNaN(heights[k])) heights[k] = heightAt(ent, cx(i), cz(j)); return heights[k]; };
  const inRoom = (x, z) => ent.footprint.some(([a, b, cc, d]) => x > a && x < cc && z > b && z < d);
  // the treeline's gap by the road: up to the first trunk on each side (at most one treeline step beyond)
  const gap = c.width / 2 + 1.5 + ent.treeline.spacing + C, [p0, p1] = c.points, dl = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
  // it starts 1.5 m outside the entrance room, on the road
  const sx = p0[0] + ((p1[0] - p0[0]) / dl) * 1.5, sz = p0[2] + ((p1[2] - p0[2]) / dl) * 1.5;
  const i0 = Math.floor((sx - X0) / C), j0 = Math.floor((sz - Z0) / C);
  const seen = new Uint8Array(nx * nz), queue = [id(i0, j0)];
  seen[queue[0]] = 1;
  let end = false, escape = null, n = 0;
  while (queue.length) {
    const k = queue.pop(), i = k % nx, j = (k - i) / nx, x = cx(i), z = cz(j);
    n += 1;
    if (!insideTreeline(ent, x, z)) { // outside the treeline: either the end of the road, or a leak
      if (nearTrail(ent, x, z).r < gap) end = true;
      else if (!escape) escape = [x, z];
      continue;
    }
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + a, jj = j + b;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const kk = id(ii, jj), xx = cx(ii), zz = cz(jj);
      if (seen[kk] || inRoom(xx, zz) || Math.abs(H(ii, jj) - H(i, j)) > MAX_STEP || !passes(x, z, xx, zz)) continue;
      seen[kk] = 1; queue.push(kk);
    }
  }
  if (escape) f.push(`surroundings.treeline: the level is left on foot at (${escape[0].toFixed(1)}, ${escape[1].toFixed(1)}), away from the road (${n} cells of ${C} m walked)`);
  if (!end) f.push(`surroundings.treeline: walking from the entrance, the end of the road is not reached${c.end ? ` (to ${c.end})` : ""}`);
  return result("treeline", f);
}

/** The surroundings' checks, for CHECKS (checks.mjs). Without surroundings in the plan, they have nothing to look at. */
export const SURROUNDINGS_CHECKS = { footing, trail, trees, treeline };
