// Shape rules of the forge: the architecture of each room made of pieces (a catalogue of shapes inspired by Mars Base
// Lab: arcades, pillars, vaults, apses, roofs, buttresses, window openings, breaches). Each room asks for them in `shapes`:
//   { "shape": "arcade", "spacing": 3 }      (the options of each one, in its function)
// Every piece is a CONVEX solid (so it passes as it is to a TrenchBroom solid on export):
//   { type: "box",   x0, y0, z0, x1, y1, z1 }
//   { type: "prism", pts: [[x, z]...], y0, y1 }                    polygon in plan, from y0 to y1
//   { type: "profile", axis: "x"|"z", from, to, pts: [[t, y]...] } polygon in section, extruded along `axis`
//                                                                     (t is z if axis = "x"; x if axis = "z")
//   { type: "solid", vs: [[x, y, z]...] }                          the convex hull of those points (domes, cones)
// The round ones (columns, round plans, domes, cones, wells, spiral stairs, arch crowns) are in shapes-round.mjs;
// roofs, gables and chimneys are in shapes-roof.mjs.
// Marks: opening (a window opening or breach cut in a wall: not a solid), outside (goes outside its room's box, declared:
// "roof" or "outer_wall"; it may not overlap another room), wall (goes in the thickness of a wall of its room: arch
// crowns), walkable (walked on: steps, landings; does not block passage), ceiling (goes away with "Roofs" in the viewer).
// Rooms of type stair with `climb` carry their straight stair (straightStair, shape "straight_stair").
// They are checked by checks.mjs (pieces, clear_passage, stairs, walk).
// Metres, Godot axes: X east, Y up, Z south; side n = z0, s = z1, w = x0, e = x1.

import { ROUND_SHAPES, column, halfDome, roundWall, doorCrown, openingCrown, hull2d } from "./shapes-round.mjs";
import { ROOF_SHAPES, batteredButtress } from "./shapes-roof.mjs";
import { OUTDOOR_SHAPES, jitteredRocks } from "./shapes-outdoor.mjs";
import { KIT_SHAPES } from "./kit.mjs";

const box = (x0, y0, z0, x1, y1, z1) => ({ type: "box", x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1) });
const dimensions = (s) => { const [x0, z0, x1, z1] = s.box; return { x0, z0, x1, z1, y0: s.y0 ?? 0, y1: (s.y0 ?? 0) + s.height }; };
const longAxis = (c) => (c.x1 - c.x0 >= c.z1 - c.z0 ? "x" : "z");
/** Arc of a circle in section: k+1 points from a0 to a1 (radians) with centre (tc, yc) and radius r. */
const arc = (tc, yc, r, a0, a1, k) => Array.from({ length: k + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / k; return [tc + r * Math.cos(a), yc + r * Math.sin(a)]; });

/** The box a piece occupies (for checking and drawing). */
export function pieceBox(p) {
  if (p.type === "box") return p;
  if (p.type === "solid") {
    const k = (i) => p.vs.map((v) => v[i]);
    return { x0: Math.min(...k(0)), x1: Math.max(...k(0)), y0: Math.min(...k(1)), y1: Math.max(...k(1)), z0: Math.min(...k(2)), z1: Math.max(...k(2)) };
  }
  if (p.type === "prism") {
    const xs = p.pts.map((q) => q[0]), zs = p.pts.map((q) => q[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0: p.y0, y1: p.y1 };
  }
  const ts = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
  const [t0, t1] = [Math.min(...ts), Math.max(...ts)];
  return p.axis === "x" ? { x0: p.from, x1: p.to, z0: t0, z1: t1, y0: Math.min(...ys), y1: Math.max(...ys) }
    : { z0: p.from, z1: p.to, x0: t0, x1: t1, y0: Math.min(...ys), y1: Math.max(...ys) };
}
/** The outline of a piece in plan as a convex polygon [[x, z]...]. */
export function pieceOutline(p) {
  if (p.type === "prism") return p.pts;
  if (p.type === "solid") return hull2d(p.vs.map(([x, , z]) => [x, z]));
  const c = pieceBox(p);
  return [[c.x0, c.z0], [c.x1, c.z0], [c.x1, c.z1], [c.x0, c.z1]];
}
/** Distance from a point to a convex polygon, whichever way it turns (0 if inside). */
export function polygonDistance([x, z], pts) {
  let d = Infinity, pos = true, neg = true;
  for (let i = 0; i < pts.length; i += 1) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1e-9;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    d = Math.min(d, Math.hypot(x - ax - u * ex, z - az - u * ez));
    const cr = ex * (z - az) - ez * (x - ax);
    if (cr < 0) pos = false;
    if (cr > 0) neg = false;
  }
  return pos || neg ? 0 : d;
}
const overlaps = (a, b, e = 0.02) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > e && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > e && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > e;

/** A rectangle in the wall `side` of c: from t0 to t1 along it, from y0 to y1, with thickness g centred on the wall. */
function onWall(c, side, t0, t1, y0, y1, g = 0.5) {
  if (side === "n" || side === "s") { const z = side === "n" ? c.z0 : c.z1; return box(t0, y0, z - g / 2, t1, y1, z + g / 2); }
  const x = side === "w" ? c.x0 : c.x1;
  return box(x - g / 2, y0, t0, x + g / 2, y1, t1);
}
/** The sill: how far it passes each side of the opening, its height and how far it sticks out of each face of the wall (m). */
const SILL_SIDE = 0.1, SILL_HEIGHT = 0.12, SILL_PROJECTS = 0.15;
/** The part of a box that stays inside room c (on the side of the wall `side`). */
function clipInward(b, c, side) {
  return { ...b, ...(side === "n" && { z0: c.z0 }), ...(side === "s" && { z1: c.z1 }), ...(side === "w" && { x0: c.x0 }), ...(side === "e" && { x1: c.x1 }) };
}
const lengthOf = (c, side) => (side === "n" || side === "s" ? [c.x0, c.x1] : [c.z0, c.z1]);
const sidesOf = (v) => (v === "all" ? ["n", "s", "w", "e"] : [].concat(v ?? []));
/** Does the box hit another room (not its own) or a door of its own? */
function collides(b, s, ctx, { withDoors = true, toSky = false } = {}) {
  if (ctx.boxes.some((o) => o.id !== s.id && !(toSky && o.sky) && overlaps(b, o))) return true;
  if (!withDoors) return false;
  return ctx.doors.some((p) => !p.error && (p.a === s.id || p.b === s.id) && overlaps(b, p.axis === "y"
    // the trapdoor: the ladder's shaft, from the floor below to 2 m above the one above
    ? { x0: p.x - p.width / 2 - 0.3, x1: p.x + p.width / 2 + 0.3, z0: p.z - p.length / 2 - 0.3, z1: p.z + p.length / 2 + 0.3, y0: p.fromY, y1: p.y + 2 }
    : {
      x0: p.axis === "x" ? p.x - 0.4 : p.x - p.width / 2 - 0.3, x1: p.axis === "x" ? p.x + 0.4 : p.x + p.width / 2 + 0.3,
      z0: p.axis === "z" ? p.z - 0.4 : p.z - p.width / 2 - 0.3, z1: p.axis === "z" ? p.z + 0.4 : p.z + p.width / 2 + 0.3,
      y0: p.y, y1: p.y + p.height,
    }));
}

/** Is box b within ROCK_CLEAR (m) of a door of room s (the doorway and the floor in front of it, both sides)? */
const ROCK_CLEAR = 1.5;
function nearDoor(b, s, doors) {
  return doors.some((p) => !p.error && p.axis !== "y" && (p.a === s.id || p.b === s.id) && overlaps(b, p.axis === "x"
    ? { x0: p.x - ROCK_CLEAR, x1: p.x + ROCK_CLEAR, z0: p.z - p.width / 2 - ROCK_CLEAR, z1: p.z + p.width / 2 + ROCK_CLEAR, y0: p.y - 1, y1: p.y + p.height }
    : { x0: p.x - p.width / 2 - ROCK_CLEAR, x1: p.x + p.width / 2 + ROCK_CLEAR, z0: p.z - ROCK_CLEAR, z1: p.z + ROCK_CLEAR, y0: p.y - 1, y1: p.y + p.height }));
}

export const SHAPES = {
  /** Cloister arcade: pillars and round arches at the edge of the garden. spacing (m between pillars), pillar (thickness),
   *  impost (height above the floor where the arches spring). section: "round" = columns with base and capital (shaft
   *  radius: 0.35 of the thickness if not given). */
  arcade(s, f) {
    const c = dimensions(s), g = s.gallery ?? 3, step = f.spacing ?? 3, p = f.pillar ?? 0.5, imp = f.impost ?? 2.4, k = f.segments ?? 6;
    const j = { x0: c.x0 + g, z0: c.z0 + g, x1: c.x1 - g, z1: c.z1 - g };
    const out = [];
    for (const side of ["n", "s", "w", "e"]) {
      const [a0, a1] = side === "n" || side === "s" ? [j.x0, j.x1] : [j.z0, j.z1];
      const fixed = { n: j.z0, s: j.z1, w: j.x0, e: j.x1 }[side];
      const nb = Math.max(1, Math.round((a1 - a0) / step)), bay = (a1 - a0) / nb;
      const alongX = side === "n" || side === "s"; // the arcade runs along x
      const piece = (t0, t1, y0, y1) => (alongX ? box(t0, y0, fixed - p / 2, t1, y1, fixed + p / 2) : box(fixed - p / 2, y0, t0, fixed + p / 2, y1, t1));
      // pillars (the corners only on n and s, so as not to repeat them)
      for (let i = alongX ? 0 : 1; i <= (alongX ? nb : nb - 1); i += 1) {
        const t = a0 + i * bay, t0 = Math.max(a0 - p / 2, t - p / 2), t1 = Math.min(a1 + p / 2, t + p / 2);
        if (f.section !== "round") { out.push({ ...piece(t0, t1, c.y0, c.y1), part: "pillar" }); continue; }
        // column: base, round shaft and capital; from the capital up, solid (the arches rest there)
        const [x, z] = alongX ? [t, fixed] : [fixed, t], cap = c.y0 + imp - 0.3;
        out.push({ ...piece(t0, t1, c.y0, c.y0 + 0.2), part: "column_base" });
        out.push({ ...column(x, z, f.radius ?? p * 0.35, c.y0 + 0.2, cap, 12), part: "shaft" });
        out.push({ ...piece(t0, t1, cap, c.y1), part: "capital" });
      }
      // arches: the solid between the intrados and the line above, in convex pieces
      for (let i = 0; i < nb; i += 1) {
        const tc = a0 + (i + 0.5) * bay, r = (bay - p) / 2, ys = c.y0 + imp;
        const pts = arc(tc, ys, r, Math.PI, 0, k);
        for (let q = 0; q < k; q += 1) {
          const [[ta, ya], [tb, yb]] = [pts[q], pts[q + 1]];
          out.push({ type: "profile", axis: alongX ? "z" : "x", from: fixed - p / 2, to: fixed + p / 2, pts: [[ta, ya], [tb, yb], [tb, c.y1], [ta, c.y1]], part: "arch" });
        }
      }
    }
    return out;
  },
  /** Rows of pillars along the long axis, at `from_wall` from each long wall (the centre), every `spacing` m. With
   *  from_wall = half the width they are pilasters against the wall. stretch [a, b]: what fraction of the length carries
   *  pillars (to leave the apse free). height: how high they rise. section: "round" = columns (otherwise square pillars).
   *  None is put in front of a door. */
  pillars(s, f, r, ctx) {
    const c = dimensions(s), axis = f.axis ?? longAxis(c), step = f.spacing ?? 4.5, a = f.width ?? 0.8, dp = f.from_wall ?? 2;
    const [l0, l1] = axis === "x" ? [c.x0, c.x1] : [c.z0, c.z1], [w0, w1] = axis === "x" ? [c.z0, c.z1] : [c.x0, c.x1];
    const [fa, fb] = f.stretch ?? [0, 1], start = l0 + (l1 - l0) * fa, end = l0 + (l1 - l0) * fb;
    const out = [];
    for (let t = start + step; t <= end - step / 2 + 1e-6; t += step) for (const w of [w0 + dp, w1 - dp]) {
      const b = axis === "x" ? box(t - a / 2, c.y0, w - a / 2, t + a / 2, c.y0 + (f.height ?? s.height * 0.6), w + a / 2)
        : box(w - a / 2, c.y0, t - a / 2, w + a / 2, c.y0 + (f.height ?? s.height * 0.6), t + a / 2);
      if (collides(b, s, ctx)) continue;
      out.push(f.section === "round" ? { ...column((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, a / 2, b.y0, b.y1, f.sides ?? 12), part: "column" } : b);
    }
    return out;
  },
  /** Barrel (or segmental) vault along the long axis: the solid between the intrados and the room's ceiling. arch_rise:
   *  how far it drops from the crown to the springings (half the width = semicircle). */
  vault(s, f) {
    const c = dimensions(s), axis = f.axis ?? longAxis(c), k = f.segments ?? 8;
    const [w0, w1] = axis === "x" ? [c.z0, c.z1] : [c.x0, c.x1], w = w1 - w0, fl = Math.min(f.arch_rise ?? w / 2, w / 2);
    const r = (w * w / 4 + fl * fl) / (2 * fl), tc = (w0 + w1) / 2, yc = c.y1 - r, fi = Math.asin(Math.min(1, w / 2 / r));
    const [from, to] = axis === "x" ? [c.x0, c.x1] : [c.z0, c.z1];
    const pts = arc(tc, yc, r, Math.PI / 2 + fi, Math.PI / 2 - fi, k);
    const out = [];
    for (let q = 0; q < k; q += 1) {
      const [[ta, ya], [tb, yb]] = [pts[q], pts[q + 1]];
      if (c.y1 - ya < 0.02 && c.y1 - yb < 0.02) continue;
      out.push({ type: "profile", axis: axis, from, to, pts: [[ta, ya], [tb, yb], [tb, c.y1], [ta, c.y1]] });
    }
    return out;
  },
  /** Apse: the end `side` of the room becomes semicircular by filling its two corners (radius = half the width).
   *  dome: true = covered with a half dome (quarter of a sphere) that springs one radius below the ceiling. */
  apse(s, f) {
    const c = dimensions(s), side = f.side ?? "e", k = f.segments ?? 6;
    const axisX = side === "e" || side === "w";
    const r = ((axisX ? c.z1 - c.z0 : c.x1 - c.x0)) / 2;
    const end = { e: c.x1, w: c.x0, s: c.z1, n: c.z0 }[side], sg = side === "e" || side === "s" ? 1 : -1;
    const centre = axisX ? [end - sg * r, (c.z0 + c.z1) / 2] : [(c.x0 + c.x1) / 2, end - sg * r];
    const ang0 = axisX ? (sg > 0 ? 0 : Math.PI) : (sg > 0 ? Math.PI / 2 : -Math.PI / 2);
    const out = [];
    for (const lad of [-1, 1]) {
      const corner = axisX ? [end, lad < 0 ? c.z0 : c.z1] : [lad < 0 ? c.x0 : c.x1, end];
      for (let q = 0; q < k; q += 1) {
        const a = ang0 + lad * sg * (Math.PI / 2) * (q / k), b = ang0 + lad * sg * (Math.PI / 2) * ((q + 1) / k);
        const p = (t) => [centre[0] + r * Math.cos(t), centre[1] + r * Math.sin(t)];
        out.push({ type: "prism", pts: [corner, p(a), p(b)], y0: c.y0, y1: c.y1 });
      }
    }
    if (f.dome) out.push(...halfDome(centre[0], centre[1], r, { n: 0, e: 90, s: 180, w: 270 }[side], c.y1, { k: 2 * k }));
    return out;
  },
  /** Buttresses outside the walls `sides`, every `spacing` m; none is put where it would overlap another room or a door.
   *  batter (default yes): the outer face rises plumb and then slopes towards the wall. */
  buttresses(s, f, r, ctx) {
    const c = dimensions(s), step = f.spacing ?? 4.5, a = f.width ?? 0.8, fo = f.depth ?? 1, height = (f.height ?? 0.75) * s.height;
    const out = [];
    for (const side of sidesOf(f.sides)) {
      const [l0, l1] = lengthOf(c, side);
      for (let t = l0 + step; t <= l1 - step / 2 + 1e-6; t += step) {
        const b = { n: box(t - a / 2, c.y0, c.z0 - fo, t + a / 2, c.y0 + height, c.z0), s: box(t - a / 2, c.y0, c.z1, t + a / 2, c.y0 + height, c.z1 + fo),
          w: box(c.x0 - fo, c.y0, t - a / 2, c.x0, c.y0 + height, t + a / 2), e: box(c.x1, c.y0, t - a / 2, c.x1 + fo, c.y0 + height, t + a / 2) }[side];
        if (!collides(b, s, ctx)) out.push({ ...(f.batter === false ? b : batteredButtress(b, side, c, fo, height)), outside: "outer_wall" });
      }
    }
    return out;
  },
  /** Window openings (windows, arrow slits, belfry openings) in the walls `side`: n per side, of width x height, with the
   *  sill y m from the room's floor; stretch [a, b] of the wall. They face the open air or a courtyard (a room with sky),
   *  never another covered room or over a door. crown: round_arch | pointed | segmental (arch at the top of the opening).
   *  sill (default yes): a slab under the opening that sticks out of both faces of the wall (if outside it does not
   *  overlap another room; otherwise, only inside). */
  openings(s, f, r, ctx) {
    const c = dimensions(s), an = f.width ?? 0.8, al = f.height ?? 1.6, y = c.y0 + (f.y ?? 1.2), n = f.n ?? 2;
    const out = [];
    for (const side of sidesOf(f.side)) {
      const [l0, l1] = lengthOf(c, side), [fa, fb] = f.stretch ?? [0, 1];
      for (let i = 0; i < n; i += 1) {
        const t = l0 + (l1 - l0) * (fa + ((fb - fa) * (i + 0.5)) / n);
        const b = onWall(c, side, t - an / 2, t + an / 2, y, y + al);
        if (collides(b, s, ctx, { toSky: true })) continue;
        out.push({ ...b, opening: true, side: side });
        if (f.crown) out.push(...openingCrown(b, f.crown));
        if (f.sill !== false) {
          const ent = onWall(c, side, t - an / 2 - SILL_SIDE, t + an / 2 + SILL_SIDE, y - SILL_HEIGHT, y, 0.4 + 2 * SILL_PROJECTS);
          if (!collides(ent, s, ctx, { withDoors: false })) out.push({ ...ent, part: "sill", outside: "outer_wall" });
          else out.push({ ...clipInward(ent, c, side), part: "sill" });
        }
      }
    }
    return out;
  },
  /** Breach in a wall (side, at in 0..1, width, height) and rubble fallen into the room. */
  breach(s, f, r) {
    const c = dimensions(s), side = f.side ?? "w", an = f.width ?? 2.5, al = f.height ?? 2.5;
    const [l0, l1] = lengthOf(c, side), t = l0 + (l1 - l0) * (f.at ?? 0.5);
    const out = [{ ...onWall(c, side, t - an / 2, t + an / 2, c.y0, c.y0 + al), opening: true, side: side }];
    const nx = { w: 1, e: -1, n: 0, s: 0 }[side], nz = { n: 1, s: -1, w: 0, e: 0 }[side];
    const [mx, mz] = side === "n" || side === "s" ? [t, side === "n" ? c.z0 : c.z1] : [side === "w" ? c.x0 : c.x1, t];
    for (let i = 0; i < (f.debris_heap ?? 6); i += 1) {
      const far = r.between(0.6, 2.6), lat = r.between(-an / 2, an / 2), w = r.between(0.3, 0.8), h = r.between(0.2, 0.5);
      const x = mx + nx * far + nz * lat, z = mz + nz * far + nx * lat;
      out.push({ ...box(x - w / 2, c.y0, z - w / 2, x + w / 2, c.y0 + h, z + w / 2), part: "debris" });
    }
    return out;
  },
  ...ROUND_SHAPES,
  /** Blocks: boxes given whole, `boxes: [{ box: [x0, z0, x1, z1], y0, height, mat, walkable }]`, y0 in the sheet's
   *  heights as a room's (by default the room's floor). Crates, machines, gantries: each a piece of its own `mat`; a
   *  walkable one is walked on and does not count as blocking a passage. */
  blocks(s, f) {
    return (f.boxes ?? []).map((q, i) => {
      if (!Array.isArray(q.box) || q.box.length !== 4) throw new Error(`rooms.${s.id}: a "blocks" shape's boxes[${i}] needs its box [x0, z0, x1, z1]`);
      const [x0, z0, x1, z1] = q.box, y0 = q.y0 ?? s.y0 ?? 0;
      return { ...box(x0, y0, z0, x1, y0 + (q.height ?? 1), z1), part: "block", ...(q.mat ? { mat: q.mat } : {}), ...(q.walkable ? { walkable: true } : {}) };
    });
  },
  /** Rock walls: rough boulders (convex hulls) along the room's `sides` (or "all"), from the wall inwards up to `depth`,
   *  one about every `spacing`, rising to `reach` of the room's height (0 to 1). A boulder over a door or into another
   *  room is left out. For outdoor rooms carved out of rock: a canyon, a cave. Their material: the room's wall. */
  rocks(s, f, r, ctx) {
    if (f.jitter || f.scatter) return jitteredRocks(s, f, r, ctx, collides); // shapes-outdoor.mjs
    const c = dimensions(s), depth = f.depth ?? 2, step = f.spacing ?? 3, reach = f.reach ?? 0.6, out = [];
    for (const side of sidesOf(f.sides ?? "all")) {
      const [a0, a1] = lengthOf(c, side), n = Math.max(1, Math.round((a1 - a0) / step)), along = (a1 - a0) / n;
      // from (u along the side, v inwards from the wall, y) to the room's x, y, z
      const at = ([u, v, y]) => (side === "n" ? [u, y, c.z0 + v] : side === "s" ? [u, y, c.z1 - v] : side === "w" ? [c.x0 + v, y, u] : [c.x1 - v, y, u]);
      for (let i = 0; i < n; i += 1) {
        const lo = Math.max(a0, a0 + (i - 0.2 * r()) * along), hi = Math.min(a1, a0 + (i + 1 + 0.2 * r()) * along), w = hi - lo;
        const d = depth * (0.55 + 0.45 * r()), h = (c.y1 - c.y0) * reach * (0.55 + 0.45 * r()), y0 = c.y0, j = () => 0.15 * r();
        const pts = [[lo, 0, y0], [hi, 0, y0], [lo + w * j(), d * (0.75 + j()), y0], [hi - w * j(), d * (0.75 + j()), y0],
          [lo + w * 0.08, d * (0.6 + j()), y0 + h * (0.4 + j())], [hi - w * 0.08, d * (0.6 + j()), y0 + h * (0.4 + j())],
          [lo + w * (0.2 + j()), 0, y0 + h], [hi - w * (0.2 + j()), 0, y0 + h * (0.85 + j())], [lo + w * (0.4 + j()), d * (0.25 + j()), y0 + h * (0.9 + j() / 2)]].map(at);
        const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[2]);
        const b = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0, y1: y0 + h };
        if (collides(b, s, ctx) || nearDoor(b, s, ctx.doors)) continue;
        out.push({ type: "solid", vs: pts, part: "rock" });
      }
    }
    return out;
  },
  ...ROOF_SHAPES,
  ...OUTDOOR_SHAPES,
  ...KIT_SHAPES,
};

// Coordinates are rounded to 0.1 mm: Math.sin/cos do not give the same last bit in Node and in the browser, and the plan
// has to be identical in both (test/viewer.mjs).
const r4 = (v) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 + 0 : Array.isArray(v) ? v.map(r4) : v);
const roundPiece = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, r4(v)]));

/** The straight stair's largest riser in a stair-type room (m), and the clearance above each step. */
export const STRAIGHT_RISER = 0.18, STRAIGHT_HEADROOM = 2.1;
/** The straight stair of a stair-type room with `climb` ({ from: side below, rise }): solid steps across its whole
 *  width (less 4 %), from the floor to their tread, from one end of the room to the other. */
export function straightStair(s) {
  const c = dimensions(s), { from, rise } = s.climb, alongZ = from === "n" || from === "s";
  // `inset`: the treads run between the walls' faces, not their middles (a GoldSrc sheet's: half a wall each end), so
  // the first tread does not stand in the doorway below and the last meets the sill of the door above
  const inset = s.climb.inset ?? 0, length = (alongZ ? c.z1 - c.z0 : c.x1 - c.x0) - 2 * inset, n = Math.max(2, Math.ceil(rise / (s.climb.riser ?? STRAIGHT_RISER) - 1e-9)), tread = length / n;
  const direction = from === "n" || from === "w" ? 1 : -1, start = (alongZ ? (direction > 0 ? c.z0 : c.z1) : (direction > 0 ? c.x0 : c.x1)) + direction * inset;
  const m = ((alongZ ? c.x1 - c.x0 : c.z1 - c.z0) * 0.04) / 2, stepClimb = { from: c.y0, to: c.y0 + rise, headroom: s.climb.headroom ?? STRAIGHT_HEADROOM, ...(s.climb.most ? { most: s.climb.most } : {}) };
  return Array.from({ length: n }, (_, i) => {
    const a = start + direction * i * tread, b = a + direction * tread, y1 = c.y0 + ((i + 1) * rise) / n;
    const pz = alongZ ? box(c.x0 + m, c.y0, a, c.x1 - m, y1, b) : box(a, c.y0, c.z0 + m, b, y1, c.z1 - m);
    return { ...pz, part: "tread", tread: i, walkable: true, climb: stepClimb };
  });
}

/** All the pieces of the place's rooms, with their room and their rule: each room's shapes, the wall of the round-plan
 *  ones (cut by their doors and openings) and the doors' arch crowns (`crown`, in room a). */
export function makePieces(rooms, doors, r, profile = null) {
  const boxes = rooms.map((s) => ({ id: s.id, sky: !!s.sky, ...dimensions(s) }));
  const ctx = { boxes, doors, profile }; // profile: a GoldSrc sheet's numbers (the kit's stairs take its riser)
  const out = [];
  for (const s of rooms) {
    const from = out.length;
    (s.shapes ?? []).forEach((f, i) => {
      const gen = SHAPES[f.shape];
      if (!gen) throw new Error(`rooms.${s.id}.shapes[${i}]: there is no shape "${f.shape}"`);
      for (const p of gen(s, f, r, { ...ctx, previous: out.slice(from) })) out.push({ ...roundPiece(p), shape: f.shape, room: s.id, rule: `rooms.${s.id}.shapes[${i}] ${f.shape}`, ...(f.mat !== undefined && { mat: f.mat }) });
    });
    if (s.type === "stair" && s.climb) for (const p of straightStair(s)) out.push({ ...roundPiece(p), shape: "straight_stair", room: s.id, rule: `rooms.${s.id}.climb` });
    if (s.floorplan === "round") {
      const openings = out.slice(from).filter((p) => p.opening);
      for (const p of roundWall(s, doors, openings)) out.push({ ...roundPiece(p), shape: "round_floorplan", room: s.id, rule: `rooms.${s.id}.floorplan round` });
    } else if (s.floorplan && s.floorplan !== "rectangular") throw new Error(`rooms.${s.id}.floorplan: there is no plan "${s.floorplan}"`);
  }
  // the crown goes in the room of the wall that holds it: the covered one before the open-sky one, and the one that reaches its height
  const byId = new Map(boxes.map((c) => [c.id, c]));
  for (const p of doors) {
    const [A, B] = [byId.get(p.a), byId.get(p.b)];
    const fits = (c) => c && c.y1 >= p.y + p.height - 0.05;
    const room = [A, B].filter(fits).sort((u, v) => u.sky - v.sky)[0]?.id ?? p.a;
    for (const q of doorCrown(p)) out.push({ ...roundPiece(q), shape: "crown", room, rule: `${p.rule} crown ${p.crown}` });
  }
  return out;
}
