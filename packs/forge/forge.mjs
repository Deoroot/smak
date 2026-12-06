// The forge's core: from a place's sheet (an object already read) to a plan. No Node in it: the command line
// (sheets.mjs) and the viewer in the browser both use it, and both give the same plan from the same seed.
// Everything in the plan carries `rule`: the part of the sheet it comes from (the viewer shows it and highlights what the same rule made).
// The floor plan is fixed (the sheet gives it); the seed only changes enemies, loot, figures and how the props are scattered.
// Metres, Godot axes: X east, Y up, Z south. room box = [x0, z0, x1, z1]; side n = z0, s = z1, w = x0, e = x1.

import { toMetres } from "./goldsrc.mjs";
import { makePieces, pieceBox, pieceOutline, polygonDistance } from "./shapes.mjs";
import { insideOutline, ROUND_WALL } from "./shapes-round.mjs";
import { makeLights } from "./lights.mjs";
import { lightPass } from "./lighting.mjs";
import { groundAt } from "./shapes-outdoor.mjs";
import { makeSurroundings } from "./surroundings.mjs";
import { makeLevelExits, markLeader } from "./exits.mjs";
import { fitsClear, headingOf, rectOf, insideRect, DOOR_CLEARANCE, passable, inWall, passageBetweenDoors, blockingOutlines, checkUse } from "./use.mjs";

/** Seeded pseudo-random generator (mulberry32). */
export function random(seed) {
  let a = seed >>> 0 || 1;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.between = (lo, hi) => lo + f() * (hi - lo);
  f.int = (lo, hi) => Math.floor(f.between(lo, hi + 1));
  return f;
}

// ── rooms and walls ──
const boxOf = (s) => ({ x0: s.box[0], z0: s.box[1], x1: s.box[2], z1: s.box[3], y0: s.y0 ?? 0, y1: (s.y0 ?? 0) + s.height });
const overlapLength = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

/** The wall two boxes share (in plan), or null. axis "x": the wall is a plane x = constant. */
export function sharedWall(a, b) {
  const e = 1e-6;
  if (Math.abs(a.x1 - b.x0) < e || Math.abs(b.x1 - a.x0) < e) {
    const x = Math.abs(a.x1 - b.x0) < e ? a.x1 : a.x0;
    const t0 = Math.max(a.z0, b.z0), t1 = Math.min(a.z1, b.z1);
    if (t1 - t0 > e) return { axis: "x", fixed: x, t0, t1, sideA: x === a.x1 ? "e" : "w" };
  }
  if (Math.abs(a.z1 - b.z0) < e || Math.abs(b.z1 - a.z0) < e) {
    const z = Math.abs(a.z1 - b.z0) < e ? a.z1 : a.z0;
    const t0 = Math.max(a.x0, b.x0), t1 = Math.min(a.x1, b.x1);
    if (t1 - t0 > e) return { axis: "z", fixed: z, t0, t1, sideA: z === a.z1 ? "s" : "n" };
  }
  return null;
}

/** Point on one side of the box at fraction t (0..1) along it, and its inward normal. */
function sidePoint(c, side, t) {
  switch (side) {
    case "n": return { x: c.x0 + (c.x1 - c.x0) * t, z: c.z0, nx: 0, nz: 1, length: c.x1 - c.x0 };
    case "s": return { x: c.x0 + (c.x1 - c.x0) * t, z: c.z1, nx: 0, nz: -1, length: c.x1 - c.x0 };
    case "w": return { x: c.x0, z: c.z0 + (c.z1 - c.z0) * t, nx: 1, nz: 0, length: c.z1 - c.z0 };
    default: return { x: c.x1, z: c.z0 + (c.z1 - c.z0) * t, nx: -1, nz: 0, length: c.z1 - c.z0 };
  }
}

// ── doors ──
export { CLOSED_DOORS, passable, inWall } from "./use.mjs";
/** Trapdoor: the default opening (m, in x and in z) and the floor slab: the room above starts between 0 and `floor_gap` m above
 *  the ceiling of the one below (as what roofing in checks.mjs takes as covered). */
export const TRAPDOOR = { width: 1, length: 1, floor_gap: 0.3 };

/** A trapdoor between two rooms one above the other: in the floor of the upper one, with a ladder from the lower one.
 *  at: [fx, fz], fractions of the plan they share (0.5 by default). */
function trapdoor(base, p, A, B) {
  const [lo, hi] = A.c.y0 <= B.c.y0 ? [A, B] : [B, A];
  const width = p.width ?? TRAPDOOR.width, length = p.length ?? TRAPDOOR.length;
  const ox0 = Math.max(lo.c.x0, hi.c.x0), ox1 = Math.min(lo.c.x1, hi.c.x1), oz0 = Math.max(lo.c.z0, hi.c.z0), oz1 = Math.min(lo.c.z1, hi.c.z1);
  const gap = hi.c.y0 - lo.c.y1;
  const t = { ...base, axis: "y", width: width, length: length, lower: lo.id, upper: hi.id, y: hi.c.y0, fromY: lo.c.y0, height: hi.c.y0 - lo.c.y0 };
  if (ox1 - ox0 <= 0 || oz1 - oz0 <= 0 || gap < -0.01 || gap > TRAPDOOR.floor_gap + 1e-6) return { ...t, error: "the rooms are not one above the other" };
  const [fx, fz] = [].concat(p.at ?? [0.5, 0.5]), m = 0.1;
  const fixed = (a0, a1, f, w) => Math.min(a1 - w / 2 - m, Math.max(a0 + w / 2 + m, a0 + (a1 - a0) * f));
  return { ...t, x: fixed(ox0, ox1, fx, width), z: fixed(oz0, oz1, fz ?? fx, length), fits: ox1 - ox0 >= width + 2 * m && oz1 - oz0 >= length + 2 * m };
}

function makeDoors(sheet, rooms) {
  const def = sheet.door ?? { width: 1.6, height: 2.4 };
  return sheet.doors.map((p, i) => {
    const A = rooms.get(p.a), B = rooms.get(p.b);
    if (!A || !B) throw new Error(`door ${p.a}–${p.b}: room ${!A ? p.a : p.b} does not exist`);
    const m = sharedWall(A.c, B.c);
    const width = p.width ?? def.width, height = p.height ?? def.height;
    const y = p.y ?? Math.max(A.c.y0, B.c.y0);
    const base = { id: `door_${i}`, a: p.a, b: p.b, type: p.type ?? "open", from: p.from ?? null, width: width, height: height, y,
      crown: p.crown ?? ((p.type ?? "open") === "arch" ? "round_arch" : null), rule: `doors[${i}] ${p.a}–${p.b}`,
      ...(p.name ? { name: p.name } : {}), ...(p.starts_open !== undefined ? { starts_open: !!p.starts_open } : {}), ...(p.opened_by ? { opened_by: p.opened_by, need: p.need ?? 1 } : {}), ...(p.one_way ? { one_way: true } : {}) };
    if (base.type === "trapdoor") return trapdoor(base, p, A, B);
    const at = p.at ?? 0.5;
    if (!m && p.side) {
      // an opening in a side of A that faces B without sharing a wall (the high gallery over the open cloister)
      const q = sidePoint(A.c, p.side, at);
      return { ...base, axis: p.side === "n" || p.side === "s" ? "z" : "x", x: q.x, z: q.z, fits: q.length >= width - 1e-6, on: true };
    }
    if (!m) return { ...base, error: "the rooms do not share a wall" };
    const length = m.t1 - m.t0;
    const t = Math.min(m.t1 - width / 2, Math.max(m.t0 + width / 2, m.t0 + length * at));
    const [x, z] = m.axis === "x" ? [m.fixed, t] : [t, m.fixed];
    return { ...base, axis: m.axis, x, z, fits: length >= width - 1e-6 };
  });
}

/** Doors of a room, with the side of the room they are on. */
function doorsOf(id, doors) {
  return doors.filter((p) => !p.error && inWall(p) && (p.a === id || p.b === id));
}
/** All the passage openings of a room, trapdoors too: what props must not cover. */
function openingsOf(id, doors) {
  return doors.filter((p) => !p.error && (p.a === id || p.b === id));
}
function doorSide(c, p) {
  if (p.axis === "x") return Math.abs(p.x - c.x0) < 1e-6 ? "w" : "e";
  return Math.abs(p.z - c.z0) < 1e-6 ? "n" : "s";
}

// ── props: one generator per kind of mess ──
// Each returns boxes {type, x, y, z, w, h, d, turn} in metres (centre of the base). The caller sets the rule.
const GEN = {
  /** A row of things parallel to a wall with a door, on the inside, with their back to that door (`front` towards the room:
   *  the top of the overturned table faces whoever comes in, use.mjs). gapped: a gap and a throw. */
  barricade(s, g, r, ctx) {
    const p = ctx.doors.find((q) => inWall(q) && ((q.a === s.id && q.b === g.door) || (q.b === s.id && q.a === g.door)));
    if (!p) return [];
    const side = doorSide(s.c, p);
    const { nx, nz } = sidePoint(s.c, side, 0.5);
    const far = g.distance ?? r.between(1.8, 2.6);
    const [w, h, d] = g.size ?? SIZES[g.type] ?? [1.8, 0.9, 0.5];
    const n = g.n ?? 4;
    const out = [];
    const gap = g.gapped ? r.int(0, n - 1) : -1;
    const front = headingOf(nx, nz), base = (((180 - front) % 360) + 360) % 360; // +z of the model towards the room
    const one = (i) => {
      const t = (i - (n - 1) / 2) * (w * 0.95);
      let x = p.x + nx * far + (nz !== 0 ? t : 0);
      let z = p.z + nz * far + (nx !== 0 ? t : 0);
      let turn = base;
      if (i === gap) { x += nx * r.between(1, 2) + r.between(-0.5, 0.5); z += nz * r.between(1, 2) + r.between(-0.5, 0.5); turn += r.between(25, 70); }
      // inside the room even if the door is in a corner (the night stair's)
      const mg = Math.max(w, d) / 2 + 0.2;
      x = Math.min(s.c.x1 - mg, Math.max(s.c.x0 + mg, x));
      z = Math.min(s.c.z1 - mg, Math.max(s.c.z0 + mg, z));
      const thrown = i === gap;
      return { type: g.type, x, y: s.c.y0, z, w, h, d, turn: turn + r.between(-6, 6), front: thrown ? undefined : front, against: p.id, thrown: thrown || undefined };
    };
    for (let i = 0; i < n; i += 1) if (i !== gap) out.push(one(i));
    // the thrown one, last: it looks for a place without closing the gap it leaves (nor leaving what is behind, the altar, without a way in)
    if (gap >= 0) {
      const room = watchRoom(s, ctx, out);
      let q = one(gap);
      for (let attempt = 1; attempt < SCATTER_ATTEMPTS && !room.stillFine(q); attempt += 1) q = one(gap);
      out.splice(gap, 0, q);
    }
    return out;
  },
  /** Small things thrown in a fan from a door inwards (what came in, came in that way). */
  splinters(s, g, r, ctx) {
    const p = ctx.doors.find((q) => inWall(q) && ((q.a === s.id && q.b === g.door) || (q.b === s.id && q.a === g.door)));
    if (!p) return [];
    const { nx, nz } = sidePoint(s.c, doorSide(s.c, p), 0.5);
    return Array.from({ length: g.n ?? 8 }, () => {
      const far = r.between(0.5, 3.5), spread = r.between(-0.6, 0.6) * far;
      return { type: g.type ?? "splinter", x: p.x + nx * far + nz * spread, y: s.c.y0, z: p.z + nz * far + nx * spread, w: r.between(0.2, 0.9), h: 0.06, d: 0.12, turn: r.between(0, 180) };
    });
  },
  /** Marks on the floor of the room towards one of its doors (drag marks, footprints). */
  traces(s, g, r, ctx) {
    const p = ctx.doors.find((q) => inWall(q) && ((q.a === s.id && q.b === g.toward) || (q.b === s.id && q.a === g.toward)));
    if (!p) return [];
    const cx = (s.c.x0 + s.c.x1) / 2, cz = (s.c.z0 + s.c.z1) / 2;
    const n = g.n ?? 6;
    const turn = (Math.atan2(p.z - cz, p.x - cx) * -180) / Math.PI;
    return Array.from({ length: n }, (_, i) => {
      const t = (i + 0.5) / n;
      return { type: g.type ?? "traces", x: cx + (p.x - cx) * t + r.between(-0.3, 0.3), y: s.c.y0, z: cz + (p.z - cz) * t + r.between(-0.3, 0.3), w: 1.2, h: 0.02, d: 0.35, turn };
    });
  },
  /** A prop placed by hand (the viewer drags it: viewer/edit.js): at x, z, with its turn (and its front, if it has one; the
   *  one of a wall prop that was fixed). It spends no randomness: fixing one does not change the rest. It goes before the others of its room. */
  placed(s, g) {
    const [w, h, d] = g.size ?? SIZES[g.type] ?? [1, 1, 1];
    return [{ type: g.type, x: g.x, y: s.c.y0, z: g.z, w, h, d, turn: g.turn ?? 0, ...(g.front !== undefined ? { front: g.front } : {}), ...(g.fallen ? { fallen: true } : {}) }];
  },
  /** n things along a wall, spread out, without covering its doors. */
  wall(s, g, r, ctx) {
    const [w, h, d] = g.size ?? SIZES[g.type] ?? [1, 1, 1];
    const n = g.n ?? 3;
    const openings = doorsOf(s.id, ctx.doors).filter((p) => doorSide(s.c, p) === g.side);
    const out = [];
    const covers = (x, z) => openings.some((p) => Math.hypot(p.x - x, p.z - z) < p.width / 2 + Math.max(w, d) / 2 + 0.3);
    for (let i = 0; i < n; i += 1) {
      const { length, nz: nz0 } = sidePoint(s.c, g.side, 0.5);
      if (length < 0.1) continue;
      // if it covers a door, it moves along the wall (WALL_STEP by WALL_STEP m, to one side and the other) without leaving
      // its stretch (1/n of the wall); if it fits nowhere, it is not placed
      const middle = (i + 0.5) / n, slack = 0.5 / n - ((nz0 !== 0 ? w : d) / 2) / length, step = WALL_STEP / length;
      let spot = null;
      for (let k = 0; k * step <= Math.max(0, slack) && !spot; k += 1) {
        for (const t of k ? [middle - k * step, middle + k * step] : [middle]) {
          const q = sidePoint(s.c, g.side, t);
          if (!covers(q.x, q.z)) { spot = q; break; }
        }
      }
      if (!spot) continue;
      const { x, z, nx, nz } = spot;
      // the size along the wall is w if the wall runs in x (sides n/s), d if it runs in z
      const depth = nz !== 0 ? d : w;
      const px = x + nx * (depth / 2 + 0.1), pz = z + nz * (depth / 2 + 0.1);
      out.push({ type: g.type, x: px, y: s.c.y0, z: pz, w, h, d, turn: r.between(-4, 4), front: headingOf(nx, nz) });
    }
    return out;
  },
  /** Rows parallel to an axis (tables, benches, desks). fallen_share: the fraction thrown and turned; the thrown one tries up to
   *  SCATTER_ATTEMPTS places that leave DOOR_CLEARANCE in front of every door, and if none will do it stays standing. */
  rows(s, g, r, ctx) {
    const [w, h, d] = g.size ?? SIZES[g.type] ?? [4, 0.5, 0.4];
    const n = g.rows ?? 2;
    const cx = (s.c.x0 + s.c.x1) / 2, cz = (s.c.z0 + s.c.z1) / 2, doors = openingsOf(s.id, ctx.doors);
    const width = g.axis === "x" ? s.c.z1 - s.c.z0 : s.c.x1 - s.c.x0;
    // the standing ones all go first: the fallen one looks for a place without leaving the room bad with them put down
    const out = [], room = watchRoom(s, ctx, out);
    const rows = Array.from({ length: n }, (_, i) => {
      const t = ((i + 0.5) / n - 0.5) * width * 0.7;
      const falls = r() < (g.fallen_share ?? 0);
      const x = g.axis === "x" ? cx : cx + t, z = g.axis === "x" ? cz + t : cz;
      const standing = { type: g.type, x, y: s.c.y0, z, w, h, d, turn: 0 };
      if (!falls) return { standing };
      // lying on its side: the height becomes the short measure in plan, and the long one stays lying down
      const [cw, ch, cd] = w <= d ? [h, w, d] : [w, d, h];
      // the long one does not sweep the room: its ends move at most FALLEN_END m when turning
      const maxTurn = Math.min(FALLEN_TURN, (Math.asin(Math.min(1, (2 * FALLEN_END) / Math.max(cw, cd))) * 180) / Math.PI);
      return { standing, fallen: (others) => {
        let fits = null;
        for (let attempt = 0; attempt < SCATTER_ATTEMPTS; attempt += 1) {
          const q = { type: g.type, x: x + r.between(-0.6, 0.6), y: s.c.y0, z: z + r.between(-0.6, 0.6), w: cw, h: ch, d: cd, turn: r.between(-maxTurn, maxTurn), fallen: true };
          if (doors.some((pu) => insideRect(rectOf(q), pu.x, pu.z, DOOR_CLEARANCE))) continue;
          fits ??= q;
          if (room.stillFine(q, others)) return q;
        }
        return fits ?? standing;
      } };
    });
    // first all standing (the whole row), then each fall in its place with the others as they are
    for (const f of rows) out.push(f.standing ?? f);
    rows.forEach((f, i) => {
      if (!f.fallen) return;
      out[i] = f.fallen(out.filter((_, j) => j !== i));
      room.placed();
    });
    return out;
  },
  /** n loose things inside the room, away from the walls, without stepping on another prop or its use space (use.mjs) or
   *  covering its own, and without leaving the room bad: a 1 m passage between its doors ("clear_passage") and every prop that is used
   *  reachable ("use"). Up to SCATTER_ATTEMPTS places; if none leaves the room fine, the first that does not get in the way, and if
   *  none, the last (the checks will say). */
  scattered(s, g, r, ctx) {
    const [w, h, d] = g.size ?? SIZES[g.type] ?? [0.8, 0.8, 0.8];
    const m = Math.max(w, d) / 2 + 0.5;
    const out = [], openings = openingsOf(s.id, ctx.doors), room = watchRoom(s, ctx, out);
    for (let k = 0; k < (g.n ?? 3); k += 1) {
      let q = null, fits = null, fine = null;
      for (let attempt = 0; attempt < SCATTER_ATTEMPTS && !fine; attempt += 1) {
        q = { type: g.type, x: r.between(s.c.x0 + m, s.c.x1 - m), y: s.c.y0, z: r.between(s.c.z0 + m, s.c.z1 - m), w, h, d, turn: r.between(0, 360) };
        if (!fitsClear({ ...q, room: s.id }, room.props(), openings) || room.coversFigure(q)) continue;
        fits ??= q;
        if (room.stillFine(q)) fine = q;
      }
      out.push(fine ?? fits ?? q);
      room.placed();
    }
    return out;
  },
};
/** How far a wall prop moves (m) each time it looks for a place without covering a door. */
const WALL_STEP = 0.25;
/** The most a fallen prop of a row turns (degrees), and the most its ends move when turning (m). */
const FALLEN_TURN = 25, FALLEN_END = 0.6;
/** Watches a room while a generator places its props (out): props() those of the room already placed plus out;
 *  stillFine(q, own = out): with q placed, is the 1 m passage between its doors ("clear_passage") and every prop that is
 *  used reachable ("use") still there? What was already bad without q does not count. coversFigure(q): does it cover a fixed figure of the sheet?
 *  placed(): after placing one (how the room is is measured again). With forge(..., { watch: false }) it looks at nothing
 *  (as before 2026-12-03: the tests use it as a seeded fault). */
function watchRoom(s, ctx, out) {
  const outlines = blockingOutlines(ctx.pieces, s), fixed = ctx.fixedFigures(s);
  const withRoom = (ps) => ps.map((o) => ({ ...o, room: s.id, rule: o.rule ?? `rooms.${s.id}.${o.type}` }));
  const props = (own = out) => [...ctx.props.filter((p) => p.room === s.id), ...withRoom(own)];
  const measureRoom = (ps) => {
    const pass = passageBetweenDoors(s, ctx.doors, ps, outlines);
    return { covered: !!pass.blocked_by, cut: pass.cut_off.length, use: checkUse({ rooms: [s], doors: ctx.doors, props: ps, pieces: ctx.pieces }, s.id).length };
  };
  let before = null;
  return {
    props,
    coversFigure: (q) => ctx.watch && fixed.some((f) => onProp(q, f.x, f.z, 0.5)),
    stillFine(q, own = out) {
      if (!ctx.watch) return true;
      before ??= measureRoom(props(own));
      const ps = [...props(own), ...withRoom([q])], pass = passageBetweenDoors(s, ctx.doors, ps, outlines);
      if ((pass.blocked_by && !before.covered) || pass.cut_off.length > before.cut) return false;
      return checkUse({ rooms: [s], doors: ctx.doors, props: ps, pieces: ctx.pieces }, s.id).length <= before.use;
    },
    placed: () => { before = null; },
  };
}
/** How many places a loose prop (or a fallen one of a row) tries before keeping the best it has seen. */
const SCATTER_ATTEMPTS = 24;
const SIZES = { bench: [2, 0.45, 0.4], overturned_table: [2, 1, 0.12], bed: [0.9, 0.6, 2], overturned_cart: [2.6, 1.3, 1.6] };

// ── figures: enemies and people, with pose and heading ──
// heading in degrees: 0 = faces north (-Z), 90 = east (+X). The height of each pose is used by checks.mjs (figures).
export const POSE_HEIGHT = { standing: 1.75, guard: 1.75, praying: 1.35, crouched: 1.1, asleep: 0.45, fallen: 0.4 };
/** Pose of the enemies by fight (the sheet can change it in fights.poses). */
const FIGHT_POSE = { guard: "guard", ambush: "crouched", tense: "asleep" };
// rounded to 0.01 degrees: atan2 does not give the same last bit in Node and in the browser
const headingTowards = (dx, dz) => Math.round(((((Math.atan2(dx, -dz) * 180) / Math.PI) % 360) + 360) % 360 * 100) / 100;
/** Is (x, z) inside the plan of a turned prop, widened by `margin`? */
export function onProp(p, x, z, margin = 0) {
  const a = (p.turn * Math.PI) / 180, dx = x - p.x, dz = z - p.z;
  const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
  return Math.abs(lx) <= p.w / 2 + margin && Math.abs(lz) <= p.d / 2 + margin;
}
/** A bed where one can sleep: one of a row against the wall or loose, not one of a barricade or a thrown one. */
export const isBed = (p) => p.type === "bed" && /\] (wall|rows|scattered|placed)\b/.test(p.rule ?? "") && !p.fallen;

/** Does a standing figure fit at (x, z) of the room? Away from pieces, props, other figures and the garden. */
function freeSpot(s, q, ctx, others, margin) {
  if (q.x < s.c.x0 + margin || q.x > s.c.x1 - margin || q.z < s.c.z0 + margin || q.z > s.c.z1 - margin) return false;
  if (s.type === "cloister" && insideGarden(s, q)) return false;
  if (s.floorplan === "round" && !insideOutline(s, q.x, q.z, margin)) return false;
  if (others.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 1.2)) return false;
  if (ctx.props.some((p) => p.room === s.id && onProp(p, q.x, q.z, 0.35))) return false;
  return ctx.obstacles(s).every((pl) => polygonDistance([q.x, q.z], pl) >= 0.45);
}
function nearestDoor(s, q, ctx) {
  let best = null;
  for (const p of doorsOf(s.id, ctx.doors)) if (!best || Math.hypot(p.x - q.x, p.z - q.z) < Math.hypot(best.x - q.x, best.z - q.z)) best = p;
  return best;
}
/** A figure in the room with its pose: asleep on a free bed, crouched behind a tall prop (on the other side from the
 *  nearest door, looking at it), standing guard looking at the nearest door, the rest wherever they fit. */
function placeFigure(s, pose, r, ctx, others, margin, fixed = {}) {
  if (fixed.x !== undefined) return { x: fixed.x, y: s.c.y0, z: fixed.z, heading: fixed.heading ?? 0 };
  if (pose === "asleep") {
    const beds = ctx.props.filter((p) => p.room === s.id && isBed(p) && !others.some((o) => o.x === p.x && o.z === p.z));
    if (beds.length) {
      const c = beds[r.int(0, beds.length - 1)];
      return { x: c.x, y: c.y + c.h, z: c.z, heading: (((-c.turn - (c.w > c.d ? 90 : 0) + (r() < 0.5 ? 0 : 180)) % 360) + 720) % 360 };
    }
  }
  if (pose === "crouched") {
    const covers = ctx.props.filter((p) => p.room === s.id && p.h >= 0.4 && !p.fallen);
    for (let attempt = 0; attempt < 12 && covers.length; attempt += 1) {
      const p = covers[r.int(0, covers.length - 1)], pu = nearestDoor(s, p, ctx);
      if (!pu) break;
      const l = Math.hypot(p.x - pu.x, p.z - pu.z) || 1, ux = (p.x - pu.x) / l, uz = (p.z - pu.z) / l;
      const far = Math.max(p.w, p.d) / 2 + 0.7;
      const q = { x: p.x + ux * far + r.between(-0.4, 0.4), z: p.z + uz * far + r.between(-0.4, 0.4) };
      if (freeSpot(s, q, ctx, others, 0.4)) return { ...q, y: s.c.y0, heading: headingTowards(pu.x - q.x, pu.z - q.z) };
    }
  }
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const q = { x: r.between(s.c.x0 + margin, s.c.x1 - margin), z: r.between(s.c.z0 + margin, s.c.z1 - margin) };
    if (!freeSpot(s, q, ctx, others, Math.min(margin, 0.5))) continue;
    const pu = nearestDoor(s, q, ctx);
    const heading = pose === "guard" && pu ? headingTowards(pu.x - q.x, pu.z - q.z) : r.between(0, 360);
    return { ...q, y: s.c.y0, heading };
  }
  return null;
}
/** A fixed enemy (fixed_enemies of the room): where it says, without spending randomness; asleep, on the bed under it. */
function fixedEnemy(s, f, pose, ctx) {
  const bed = pose === "asleep" ? ctx.props.find((p) => p.room === s.id && isBed(p) && onProp(p, f.x, f.z)) : null;
  return { x: f.x, y: bed ? bed.y + bed.h : s.c.y0, z: f.z, heading: f.heading ?? 0 };
}
function placeEnemies(sheet, s, r, ctx) {
  const table = sheet.fights?.enemies ?? {};
  const n = s.fight ? table[s.fight] ?? 1 : 0;
  const m = sheet.fights?.wall_margin ?? 1;
  const pose = { ...FIGHT_POSE, ...(sheet.fights?.poses ?? {}) }[s.fight] ?? "standing";
  // the fixed ones (dragged in the viewer: viewer/edit.js) go first and count in those of the fight
  const out = (s.fixed_enemies ?? []).map((f, k) => ({ room: s.id, ...fixedEnemy(s, f, pose, ctx), pose, group: s.id, fight: s.fight ?? null, rule: `rooms.${s.id}.fixed_enemies[${k}]` }));
  for (let i = out.length; i < n; i += 1) {
    const p = placeFigure(s, pose, r, ctx, out, m);
    if (p) out.push({ room: s.id, ...p, pose, group: s.id, fight: s.fight, rule: `rooms.${s.id}.fight = ${s.fight}` });
  }
  // the room's boss (a version sets it: "bosses" in versions.mjs); standing, away from the walls, or where boss_at says
  if (s.boss) {
    const p = placeFigure(s, "standing", r, ctx, out, Math.max(m, 1.5), s.boss_at ?? {});
    if (p) out.push({ room: s.id, ...p, pose: "standing", group: `${s.id}_boss`, boss: s.boss, rule: `rooms.${s.id}.boss = ${s.boss}` });
  }
  return markLeader(s, out); // one group per room (game/src/groups/), with its leader: exits.mjs
}
/** Figures that do not fight (the sheet's `figures`): the player at the start, the dead monks... n of each. */
function placeFigures(sheet, rooms, r, ctx, enemies) {
  const out = [];
  (sheet.figures ?? []).forEach((f, i) => {
    const s = rooms.get(f.room);
    if (!s) throw new Error(`figures[${i}]: room ${f.room} does not exist`);
    for (let k = 0; k < (f.n ?? 1); k += 1) {
      const pose = f.pose ?? "standing";
      const p = placeFigure(s, pose, r, ctx, [...enemies, ...out], 0.8, f);
      if (p) out.push({ room: s.id, ...p, pose, faction: f.faction ?? "people", rule: `figures[${i}] ${f.faction ?? "people"} ${pose}` });
    }
  });
  return out;
}

// ── loot ──
function insideGarden(s, q) {
  const g = s.gallery ?? 0;
  return g > 0 && q.x > s.c.x0 + g && q.x < s.c.x1 - g && q.z > s.c.z0 + g && q.z < s.c.z1 - g;
}
/** How far (m) a corner of loot moves away from a fixed one so as not to sit next to it. */
const FIXED_LOOT_DISTANCE = 1.5;
/** Loot in the free corners of the room (Shadow Tower and Thief: corners, off the path). The fixed ones (fixed_loot,
 *  from the viewer) go first and count in "loot"; the shuffle is the same with fixed ones or without (the randomness does not change). */
function placeLoot(s, r) {
  // in a round room, the "corners" are the four points at 45 degrees against its wall
  const [cx, cz, ra, rb] = [(s.c.x0 + s.c.x1) / 2, (s.c.z0 + s.c.z1) / 2, (s.c.x1 - s.c.x0) / 2 - ROUND_WALL - 0.2, (s.c.z1 - s.c.z0) / 2 - ROUND_WALL - 0.2];
  const corners = s.floorplan === "round" ? [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([u, v]) => [cx + u * ra * Math.SQRT1_2 - u * 0.7, cz + v * rb * Math.SQRT1_2 - v * 0.7])
    : [[s.c.x0, s.c.z0], [s.c.x1, s.c.z0], [s.c.x0, s.c.z1], [s.c.x1, s.c.z1]];
  for (let i = corners.length - 1; i > 0; i -= 1) { const j = r.int(0, i); [corners[i], corners[j]] = [corners[j], corners[i]]; }
  const fixed = (s.fixed_loot ?? []).map((b, k) => ({ room: s.id, x: b.x, y: s.c.y0, z: b.z, rule: `rooms.${s.id}.fixed_loot[${k}]` }));
  const loose = corners.map(([x, z]) => ({
    room: s.id, x: x + Math.sign((s.c.x0 + s.c.x1) / 2 - x) * 0.7, y: s.c.y0, z: z + Math.sign((s.c.z0 + s.c.z1) / 2 - z) * 0.7, rule: `rooms.${s.id}.loot = ${s.loot}`,
  })).filter((b) => fixed.every((f) => Math.hypot(f.x - b.x, f.z - b.z) >= FIXED_LOOT_DISTANCE));
  return [...fixed, ...loose.slice(0, Math.max(0, (s.loot ?? 0) - fixed.length))];
}

// ── views ──
function viewPoint(rooms, ref, eye) {
  const s = rooms.get(ref.room);
  const cx = ref.x ?? (s.c.x0 + s.c.x1) / 2, cz = ref.z ?? (s.c.z0 + s.c.z1) / 2;
  const y = ref.ceiling ? s.c.y1 + eye : ref.y ?? s.c.y0 + eye;
  return [cx, y, cz];
}

// ── measures of the route ──
/** Passage graph: from each room, which rooms one goes to and through which door. A barred door only opens from `from`;
 *  windows are not crossed and closed rooms are not stepped into. openBarred: the state after taking the bar off. */
export function passageGraph(plan, { openBarred = false } = {}) {
  const closed = new Set(plan.rooms.filter((s) => s.closed).map((s) => s.id));
  const g = new Map(plan.rooms.map((s) => [s.id, []]));
  for (const p of plan.doors) {
    if (!passable(p)) continue;
    for (const [from, to] of [[p.a, p.b], [p.b, p.a]]) {
      if (closed.has(to) || closed.has(from)) continue;
      // barred, or one way (a drop, a ladder only down): passed from `from` only
      if (((p.type === "barred" && !openBarred) || p.one_way) && from !== p.from) continue;
      g.get(from)?.push({ a: to, door: p });
    }
  }
  return g;
}
const centre = (s) => [(s.box[0] + s.box[2]) / 2, s.y0 ?? 0, (s.box[1] + s.box[3]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Shortest path between two rooms, from centre to centre through the centre of each door (Dijkstra). */
export function shortestPath(plan, from, to, options) {
  const g = passageGraph(plan, options);
  const room = new Map(plan.rooms.map((s) => [s.id, s]));
  const d = new Map([[from, 0]]), previous = new Map(), done = new Set();
  while (true) {
    let n = null;
    for (const [k, v] of d) if (!done.has(k) && (n === null || v < d.get(n))) n = k;
    if (n === null) return null;
    if (n === to) break;
    done.add(n);
    for (const { a: m, door: p } of g.get(n) ?? []) {
      if (done.has(m)) continue;
      const w = dist(centre(room.get(n)), [p.x, p.y, p.z]) + dist([p.x, p.y, p.z], centre(room.get(m)));
      if (!d.has(m) || d.get(n) + w < d.get(m)) { d.set(m, d.get(n) + w); previous.set(m, n); }
    }
  }
  const route = [to];
  while (route[0] !== from) route.unshift(previous.get(route[0]));
  return { metres: d.get(to), rooms: route };
}

/** Length of the sheet's main path, leg by leg (from centre to centre through the door that joins them). */
export function pathLegs(plan) {
  const room = new Map(plan.rooms.map((s) => [s.id, s]));
  const legs = [];
  for (let i = 0; i + 1 < plan.path.length; i += 1) {
    const a = plan.path[i], b = plan.path[i + 1];
    const p = plan.doors.find((q) => passable(q) && ((q.a === a && q.b === b) || (q.a === b && q.b === a)));
    legs.push({ from: a, a: b, metres: p ? dist(centre(room.get(a)), [p.x, p.y, p.z]) + dist([p.x, p.y, p.z], centre(room.get(b))) : null, door: p?.id ?? null });
  }
  return legs;
}

// ── the plan ──
/**
 * The sheet (with its version already applied, versions.mjs) to a plan. seed: the mess of the props (and, if there is no
 * visit, everything else, as always). Options of the versions:
 *   visit  seed of an entry to the place: enemies, bosses, loot and figures come from it, with the props still
 *   pieces  seed of the shape pieces (by default, the plan's): the versions fix it so that the masonry
 *           is the same in all
 *   watch false: loose props do not look at how they leave their room (watchRoom); only for the tests' seeded fault
 */
export function forge(sheet, seed = 1, { visit = null, pieces: piecesSeed = seed, watch = true } = {}) {
  sheet = toMetres(sheet); // a GoldSrc sheet is in units (goldsrc.mjs): the forge works in metres
  const r = random(seed), rv = visit === null ? r : random(visit * 104729 + 7);
  const rooms = new Map(sheet.rooms.map((s) => [s.id, { ...s, c: boxOf(s) }]));
  const doors = makeDoors(sheet, rooms);
  const pieces = makePieces(sheet.rooms, doors, random(piecesSeed * 7919 + 13), sheet.__profile ?? null);
  const props = [], enemies = [], loot = [];
  // what is in the way of a standing figure: the plan of the solid pieces of its room that come down to head height
  const obstacles = new Map();
  const ctx = { doors, props, pieces, watch: watch, obstacles: (s) => {
    if (!obstacles.has(s.id)) obstacles.set(s.id, pieces.filter((p) => p.room === s.id && !p.opening && !p.outside && p.part !== "ground" && pieceBox(p).y0 < s.c.y0 + 2).map(pieceOutline));
    return obstacles.get(s.id);
  } };
  ctx.fixedFigures = (s) => (sheet.figures ?? []).filter((f) => f.room === s.id && Number.isFinite(f.x) && Number.isFinite(f.z));
  for (const s of rooms.values()) {
    // the ones placed by hand, before anything; the loose ones, after everything: they look for a place without leaving it bad with the rest placed
    const groups = (s.props ?? []).map((g, i) => [g, i]), lastOf = (g) => (g.gen === "scattered" ? 1 : g.gen === "placed" ? -1 : 0);
    groups.sort((a, b) => lastOf(a[0]) - lastOf(b[0]) || a[1] - b[1]);
    groups.forEach(([g, i]) => {
      const gen = GEN[g.gen];
      if (!gen) throw new Error(`rooms.${s.id}.props[${i}]: no generator "${g.gen}"`);
      for (const p of gen(s, g, r, ctx)) props.push({ ...p, room: s.id, rule: `rooms.${s.id}.props[${i}] ${g.gen} ${g.type ?? ""}`.trim(), ...(g.mat ? { mat: g.mat } : {}) });
    });
    if (visit === null) { enemies.push(...placeEnemies(sheet, s, r, ctx)); loot.push(...placeLoot(s, r)); }
  }
  // with a visit, the props of all rooms go first: that way they do not depend on what the visit spends
  if (visit !== null) for (const s of rooms.values()) { enemies.push(...placeEnemies(sheet, s, rv, ctx)); loot.push(...placeLoot(s, rv)); }
  const figures = placeFigures(sheet, rooms, rv, ctx, enemies);
  // who stands where the ground is raised (shapes-outdoor.mjs) stands on it
  for (const q of [...figures, ...enemies, ...loot]) { const gy = Number.isFinite(q.x) ? groundAt(pieces, q.room, q.x, q.z) : null; if (gy !== null && gy > (q.y ?? 0)) q.y = Math.round(gy * 1e4) / 1e4; }
  // after the props (candles and braziers go on them); then the kit's lamps, the moods and the fill (lighting.mjs)
  const lights = lightPass(sheet, sheet.rooms, pieces, makeLights(sheet, props));
  const eye = sheet.eye ?? 1.6;
  const surroundings = makeSurroundings(sheet, rooms); // the land around (surroundings.mjs): from its own seed, spends no randomness
  const views = (sheet.views ?? []).map((v, i) => ({ id: v.id, from: viewPoint(rooms, v.from, eye), toward: viewPoint(rooms, v.toward, 0.5), roomFrom: v.from.room, roomToward: v.toward.room, faceOn: !!v.toward.ceiling, rule: `views[${i}] ${v.id}` }));
  const plan = {
    place: sheet.place, layer: sheet.layer, name: sheet.name, sheet: sheet.sheet, seed: seed,
    ...(sheet.version ? { version: sheet.version } : {}), ...(visit !== null ? { visit } : {}),
    ...(sheet.materials ? { materials: sheet.materials } : {}), // the sheet's own painted materials (materials.mjs)
    entrance: sheet.entrance, exits: sheet.exits ?? [], path: sheet.path ?? [], loops: sheet.loops ?? [], shortcut: sheet.shortcut ?? null, fights: sheet.fights ?? {},
    rooms: [...rooms.values()].map(({ c, props: _p, shapes: _f, lights: _l, ...s }) => ({ ...s, rule: `rooms.${s.id}` })),
    doors: doors, props, enemies: enemies, figures: figures, loot: loot, views: views, pieces: pieces, light: sheet.light ?? null, lights: lights, pack: sheet.pack ?? null,
    surroundings: surroundings, level_exits: makeLevelExits(sheet, rooms, surroundings), // the zones one leaves through (exits.mjs)
    ...(sheet.__profile ? { profile: sheet.__profile, goldsrc: sheet.goldsrc ?? {} } : {}), // the GoldSrc profile's numbers (metres)
  };
  plan.measures = measure(plan);
  return plan;
}

export function measure(plan) {
  const area = (s) => (s.box[2] - s.box[0]) * (s.box[3] - s.box[1]);
  const walkable = plan.rooms.filter((s) => !s.closed && s.type !== "outdoor");
  const legs = pathLegs(plan);
  return {
    rooms: plan.rooms.length,
    indoor_floor_m2: Math.round(walkable.reduce((t, s) => t + area(s), 0)),
    total_floor_m2: Math.round(plan.rooms.filter((s) => !s.closed).reduce((t, s) => t + area(s), 0)),
    path_m: Math.round(legs.reduce((t, x) => t + (x.metres ?? 0), 0)),
    enemies: plan.enemies.length,
    figures: plan.figures?.length ?? 0,
    loot: plan.loot.length,
    props: plan.props.length,
    pieces: plan.pieces?.length ?? 0,
    lights: plan.lights?.length ?? 0,
  };
}
