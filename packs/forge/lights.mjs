// The forge's lights: from the place's sheet to lights with their object (no magic: each light comes from a torch, a
// candle, a lamp, a brazier or a hearth), and the light that reaches each point of the path, with the same sum as the
// Godot checker (the game's lights.gd: Godot's falloff, a wall in between cuts it, plus the ambient). No Three and no
// Node: used by forge.mjs (places the lights), checks.mjs (lights and darkness) and the viewer (the "Light" mode).
//
// In the sheet:
//   "light": { "profile": "layer_1", "ambient": 0.081, "sky": 0.1 }   the ambient of the visual profile (energy x luminance
//          of its colour; the test compares it with assets/profiles/<profile>/surroundings.tres) and what the sky adds in the
//          rooms with "sky": true. Optional: "dark": [15, 30] and "longest_stretch": 20 (L7 of the game's quality standard).
//   room: "lights": [ { "source": "torch", "side": "n", "at": 0.3 },    on a wall (side n/s/e/w, 0..1 along it)
//                    { "source": "candle", "on": "altar" },              on a prop of its room (the n-th, "n": 0)
//                    { "source": "lamp", "x": 42, "z": 18 },           hanging from the ceiling (without x, z: at the centre)
//                    { "source": "dim", "x": 1, "y": 0.5, "z": 2 } ]    a light with no object on purpose (a crack)
//   "y" (optional) is the height of the light above the room's floor.

import { passable } from "./use.mjs";

/** Below this, a point of the path is dark (the Godot checker's, calibrated with layer 1). */
export const DARK_THRESHOLD = 0.15;
/** L7: between 15 and 30 % of the path dark, and no dark stretch longer than 20 m in a row. */
export const DARK = [15, 30], LONGEST_DARK = 20;
/** How often the path is measured (m) and at what height above the floor. */
export const ROUTE_STEP = 0.5, ROUTE_HEIGHT = 1.0;
/** A light needs its object within this distance (m). */
export const SOURCE_DISTANCE = 1.0;

// Each source: energy, range (m) and attenuation as in Godot; colour (0..1); where it goes (wall, on a prop, hanging or
// loose) and at what height above the floor. The torch is the one of scenes/objetos/psx/antorcha_psx.tscn (torch.gd).
// object: the box that is drawn [width, height, depth] and how far below the light its centre is.
export const SOURCES = {
  torch: { energy: 2.4, range: 7.5, attenuation: 1, color: [1, 0.72, 0.47], where: "wall", height: 2.2, projection: 0.35, object: [0.15, 0.5, 0.3], below: 0.5 },
  candle: { energy: 0.7, range: 4, attenuation: 1, color: [1, 0.8, 0.55], where: "on", height: 0.25, object: [0.3, 0.25, 0.15], below: 0.15 },
  lamp: { energy: 1.5, range: 6.5, attenuation: 1, color: [1, 0.78, 0.52], where: "hanging", height: 2.6, object: [0.3, 0.4, 0.3], below: 0.1 },
  brazier: { energy: 1.8, range: 6, attenuation: 1, color: [1, 0.55, 0.3], where: "on", height: 0.3, object: [0.6, 0.2, 0.6], below: 0.2 },
  hearth: { energy: 2.6, range: 8, attenuation: 1, color: [1, 0.6, 0.32], where: "on", height: 0.4, object: [0.8, 0.3, 0.5], below: 0.3 },
  dim: { energy: 0.5, range: 4, attenuation: 1, color: [0.62, 0.7, 0.8], where: "loose", height: 1, object: null },
  // an industrial sodium lamp, hanging high in a hall or on a mast: strong, orange, wide
  sodium: { energy: 3, range: 12, attenuation: 1, color: [1, 0.62, 0.3], where: "hanging", height: 3.2, object: [0.6, 0.25, 0.6], below: 0.1 },
};

const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The point of the room's wall `side` at fraction `at`, and its normal pointing inwards. Round rooms: on the circle. */
function wallPoint(s, side, at) {
  const [x0, z0, x1, z1] = s.box;
  if (s.floorplan === "round") {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = Math.min(x1 - x0, z1 - z0) / 2;
    const [nx, nz] = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[side];
    return { x: cx + nx * r, z: cz + nz * r, nx: -nx, nz: -nz };
  }
  switch (side) {
    case "n": return { x: x0 + (x1 - x0) * at, z: z0, nx: 0, nz: 1 };
    case "s": return { x: x0 + (x1 - x0) * at, z: z1, nx: 0, nz: -1 };
    case "w": return { x: x0, z: z0 + (z1 - z0) * at, nx: 1, nz: 0 };
    default: return { x: x1, z: z0 + (z1 - z0) * at, nx: -1, nz: 0 };
  }
}

/** The plan's lights (forge puts them, after the props). What cannot be placed comes out with `error` (seen by "lights"). */
export function makeLights(sheet, props) {
  const out = [];
  for (const s of sheet.rooms) {
    (s.lights ?? []).forEach((l, i) => {
      const f = SOURCES[l.source], rule = `rooms.${s.id}.lights[${i}] ${l.source}`;
      const base = { id: `light_${out.length}`, source: l.source, room: s.id, rule };
      if (!f) { out.push({ ...base, error: `there is no source «${l.source}» (there are ${Object.keys(SOURCES).join(", ")})` }); return; }
      const y0 = s.y0 ?? 0, height = l.y ?? f.height;
      let x, y, z, object = null, error = null, wall = null;
      if (f.where === "wall") {
        if (!["n", "s", "e", "w"].includes(l.side)) error = `a ${l.source} goes on a wall: "side" is missing (n, s, e, w)`;
        else {
          const q = wallPoint(s, l.side, l.at ?? 0.5);
          x = q.x + q.nx * f.projection; z = q.z + q.nz * f.projection; y = y0 + height;
          wall = { side: l.side, x: q.x, z: q.z };
          object = { x: q.x + q.nx * f.object[2] / 2, y: y - f.below, z: q.z + q.nz * f.object[2] / 2, w: q.nx ? f.object[2] : f.object[0], h: f.object[1], d: q.nx ? f.object[0] : f.object[2] };
        }
      } else if (f.where === "on") {
        const p = props.filter((q) => q.room === s.id && q.type === l.on)[l.n ?? 0];
        if (!p) error = `a ${l.source} on «${l.on ?? "?"}», but there is no such prop in ${s.id}`;
        else {
          x = p.x; z = p.z; y = p.y + p.h + (l.y ?? f.height);
          object = { x, y: p.y + p.h + f.object[1] / 2, z, w: f.object[0], h: f.object[1], d: f.object[2], on: p.type };
        }
      } else {
        x = l.x ?? (s.box[0] + s.box[2]) / 2; z = l.z ?? (s.box[1] + s.box[3]) / 2;
        y = y0 + height;
        if (f.where === "hanging") object = { x, y: y + f.object[1] / 2 - f.below, z, w: f.object[0], h: f.object[1], d: f.object[2], chain: y0 + s.height };
      }
      out.push({ ...base, x, y, z, energy: f.energy, range: f.range, attenuation: f.attenuation, color: f.color, object, wall, ...(error && { error }) });
    });
  }
  return out;
}

/** What a light gives at d metres (Godot's falloff: (1 - (d/range)^4)^2 / d^attenuation, times energy and luminance). */
export function contribution(l, d) {
  if (d >= l.range) return 0;
  const at = Math.max(1 - (d / l.range) ** 4, 0) ** 2 * Math.max(d, 1e-4) ** -l.attenuation;
  return l.energy * at * luminance(l.color);
}

/** The light at p = [x, y, z] (in room `room`): ambient (+ sky if the room has it) + each light that sees it.
 *  see(from, to): whether there is no wall in between (checks.mjs, lineOfSight). */
export function lightAt(plan, p, room, see) {
  const L = plan.light ?? {};
  let total = (L.ambient ?? 0) + (plan.rooms.find((s) => s.id === room)?.sky ? L.sky ?? 0 : 0);
  for (const l of plan.lights ?? []) {
    if (l.error) continue;
    const d = Math.hypot(l.x - p[0], l.y - p[1], l.z - p[2]);
    if (d >= l.range) continue;
    if (!see(p, [l.x, l.y, l.z])) continue;
    total += contribution(l, d);
  }
  return total;
}

/** The player's path, sampled every ROUTE_STEP m at ROUTE_HEIGHT above the floor: from room centre to the door and from
 *  there to the centre of the next one (as pathLegs). Each sample: { x, y, z, room, m } (m: metres from the
 *  start). It is measured in the middle of each little piece, never right on a door's plane. */
export function lightRoute(plan) {
  const room = new Map(plan.rooms.map((s) => [s.id, s]));
  const c = (s) => [(s.box[0] + s.box[2]) / 2, (s.y0 ?? 0) + ROUTE_HEIGHT, (s.box[1] + s.box[3]) / 2];
  const out = [];
  let m = 0;
  const leg = (a, b, id) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(length / ROUTE_STEP));
    for (let i = 0; i < n; i += 1) {
      const t = (i + 0.5) / n;
      out.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t, room: id, m: m + length * t });
    }
    m += length;
  };
  for (let i = 0; i + 1 < plan.path.length; i += 1) {
    const A = room.get(plan.path[i]), B = room.get(plan.path[i + 1]);
    const p = plan.doors.find((q) => passable(q) && ((q.a === A?.id && q.b === B?.id) || (q.a === B?.id && q.b === A?.id)));
    if (!A || !B || !p) continue; // the broken path is already seen by "path"
    const d = [p.x, p.y + ROUTE_HEIGHT, p.z];
    leg(c(A), d, A.id); leg(d, c(B), B.id);
  }
  return out;
}

/** The darkness of the path: each sample with its light and whether it is dark; the dark % and the dark stretches in a row
 *  ({ from, a, metres, rooms }). Used by the "darkness" check and the viewer (the route painted on the floor). */
export function measureDarkness(plan, see) {
  const threshold = plan.light?.threshold ?? DARK_THRESHOLD;
  const samples = lightRoute(plan).map((q) => { const light = lightAt(plan, [q.x, q.y, q.z], q.room, see); return { ...q, light, dark_spot: light < threshold }; });
  const stretches = [];
  let cur = null;
  for (const q of samples) {
    if (q.dark_spot) {
      if (!cur) { cur = { from: q.m, to: q.m, rooms: [] }; stretches.push(cur); }
      cur.to = q.m;
      if (cur.rooms.at(-1) !== q.room) cur.rooms.push(q.room);
    } else cur = null;
  }
  for (const t of stretches) t.metres = t.a - t.from + ROUTE_STEP;
  const dark_spots = samples.filter((q) => q.dark_spot).length;
  return { samples, stretches, threshold, percent: samples.length ? (100 * dark_spots) / samples.length : 0, metres: samples.at(-1)?.m ?? 0 };
}
