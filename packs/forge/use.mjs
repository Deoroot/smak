// Use space of props (an idea from Habitat Forge: clear / use / pass). Each kind of prop that is used says which side
// it is used from and how much free floor it asks for there: the bed from one flank, the hearth and the altar from the front, the
// table from its long sides. No Node in it: forge.mjs uses it (loose props look for a place without stepping on the use of others) and
// checks.mjs (the "use" check).
//
// Heading in degrees, like the figures': 0 = north (-Z), 90 = east (+X). `front` of a prop: where the side it is used
// from faces; in the forge's models (models/*.mod) it is its +z, and its back (-z) goes against the wall.
// A prop without `front` faces with its +z, turned `turn`. The barricade faces the room and turns its back on its door (`against`).
import { pieceBox, pieceOutline, polygonDistance } from "./shapes.mjs";
import { insideOutline } from "./shapes-round.mjs";

/** Door states that are not crossed: bricked up (the opening filled with masonry) and collapsed (filled with rubble). They serve
 *  so that a version of the place (versions.mjs) closes a way without touching the plan: the opening stays in the wall. */
export const CLOSED_DOORS = ["walled_up", "collapsed"];
/** Can one pass through this door (in some direction)? Windows, those broken in the sheet and closed ones, no. */
export const passable = (p) => !p.error && p.type !== "window" && !CLOSED_DOORS.includes(p.type);
/** Is the door in a wall? The trapdoor (axis "y") is in the floor of the room above: what looks at the opening of
 *  a wall (side, normal, cell in front) skips it and treats it apart (walk.mjs, viewer/scene.js). */
export const inWall = (p) => p.axis !== "y";

/** What each kind asks for. sides: "front" (the side that faces `front`), "long_sides" (the two long flanks) or "all";
 *  depth: free metres from the prop; enough: how many of those sides have to be good; admits: kinds that may be
 *  in its space because they are part of the use (the benches of a table). */
export const USE = {
  bed: { sides: "long_sides", depth: 0.6, enough: 1 },
  table: { sides: "long_sides", depth: 0.6, enough: 1, admits: ["bench", "chair"] },
  bench: { sides: "long_sides", depth: 0.45, enough: 1, admits: ["table"] },
  desk: { sides: "long_sides", depth: 0.7, enough: 1 },
  blanket: { sides: "long_sides", depth: 0.5, enough: 1 },
  hearth: { sides: "front", depth: 1.0, enough: 1 },
  altar: { sides: "front", depth: 1.2, enough: 1 },
  stable: { sides: "front", depth: 1.2, enough: 1 },
  firewood: { sides: "front", depth: 0.6, enough: 1 },
  chair: { sides: "front", depth: 0.4, enough: 1 },
  well: { sides: "all", depth: 0.8, enough: 1 },
  brazier: { sides: "all", depth: 0.6, enough: 1 },
};
/** The lowest that gets in the way (m): splinters, drag marks, bars and fallen doors are stepped on. */
export const LOW = 0.25;
/** Radius of a person (m): how far from an obstacle they can stand. */
export const RADIUS = 0.3;
/** Side of the grid (m) used to look at the floor. */
export const STEP = 0.25;
/** What part of the use space has to stay free (inside the room and without another prop or piece on it). */
export const COVERAGE = 0.75;
/** How much floor (m) loose props leave in front of each door of their room. */
export const DOOR_CLEARANCE = 1.2;
/** How far the barricade may turn (degrees) from having its back to its door. */
export const BARRICADE_TURN = 45;

const rad = (g) => (g * Math.PI) / 180;
/** Direction (x, z) of a heading. */
export const direction = (heading) => [Math.sin(rad(heading)), -Math.cos(rad(heading))];
/** Heading of a direction (rounded to 0.01 degrees: atan2 does not give the same last bit in Node and in the browser). */
export const headingOf = (dx, dz) => Math.round(((((Math.atan2(dx, -dz) * 180) / Math.PI) % 360) + 360) % 360 * 100) / 100;
/** Where the prop faces: its `front`, or its +z turned `turn`. */
export const frontOf = (p) => p.front ?? (((180 - p.turn) % 360) + 360) % 360;
/** A prop that does not count: thrown ones, fallen ones (not used) and those that are stepped on. */
const obstructs = (p) => p.h >= LOW;
export const isBarricade = (p) => /\] barricade\b/.test(p.rule ?? "");

// ── turned rectangles {x, z, hx, hz, a}: centre, half sides on the prop's axes and turn (rad), like the props ──
const axes = (a) => [[Math.cos(a), -Math.sin(a)], [Math.sin(a), Math.cos(a)]];
export const rectOf = (p) => ({ x: p.x, z: p.z, hx: p.w / 2, hz: p.d / 2, a: rad(p.turn) });
function toLocal(r, x, z) {
  const dx = x - r.x, dz = z - r.z;
  return [dx * Math.cos(r.a) - dz * Math.sin(r.a), dx * Math.sin(r.a) + dz * Math.cos(r.a)];
}
export function insideRect(r, x, z, margin = 0) {
  const [lx, lz] = toLocal(r, x, z);
  return Math.abs(lx) <= r.hx + margin && Math.abs(lz) <= r.hz + margin;
}
/** Do two turned rectangles overlap? (separating axes) */
export function overlap(r, q, margin = 0) {
  for (const [ux, uz] of [...axes(r.a), ...axes(q.a)]) {
    const radius = (s) => axes(s.a).reduce((t, [ex, ez], i) => t + Math.abs(ex * ux + ez * uz) * (i ? s.hz : s.hx), 0);
    if (Math.abs((q.x - r.x) * ux + (q.z - r.z) * uz) > radius(r) + radius(q) + margin) return false;
  }
  return true;
}
/** The corners of a turned rectangle (for the polygon calculations). */
export function corners(r) {
  const [[ax, az], [bx, bz]] = axes(r.a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [r.x + ax * u * r.hx + bx * v * r.hz, r.z + az * u * r.hx + bz * v * r.hz]);
}

/** The use spaces of a prop: [{ side, r }] (turned rectangles), or [] if its kind is not used or does not count. */
export function useZones(p) {
  const u = USE[p.type];
  if (!u || p.fallen || p.thrown || isBarricade(p)) return [];
  const r = rectOf(p);
  // the four sides on the prop's axes: [lx, lz] of the normal
  let sides;
  if (u.sides === "all") sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  else if (u.sides === "long_sides") sides = p.w >= p.d ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]];
  else {
    const [fx, fz] = direction(frontOf(p)), [lx, lz] = toLocal({ ...r, x: 0, z: 0 }, fx, fz);
    sides = [Math.abs(lx) > Math.abs(lz) ? [Math.sign(lx), 0] : [0, Math.sign(lz)]];
  }
  return sides.map(([nx, nz]) => {
    const [ax, az] = axes(r.a)[0], [bx, bz] = axes(r.a)[1];
    const lc = nx ? [nx * (r.hx + u.depth / 2), 0] : [0, nz * (r.hz + u.depth / 2)];
    return { side: nx ? (nx > 0 ? "+x" : "-x") : nz > 0 ? "+z" : "-z",
      r: { x: r.x + ax * lc[0] + bx * lc[1], z: r.z + az * lc[0] + bz * lc[1], hx: nx ? u.depth / 2 : r.hx, hz: nx ? r.hz : u.depth / 2, a: r.a } };
  });
}

/** For the generators (forge.mjs): does a new prop fit without stepping on those already placed in its room or their use space,
 *  leaving its own free and without being put in front of a door of its room? */
export function fitsClear(added, placed, doors = [], slack = 0.1) {
  const rn = rectOf(added), zn = useZones(added);
  if (doors.some((pu) => insideRect(rn, pu.x, pu.z, DOOR_CLEARANCE))) return false;
  for (const q of placed) {
    if (!obstructs(q) || q.room !== added.room) continue;
    const rq = rectOf(q);
    if (overlap(rn, rq, slack)) return false;
    if (useZones(q).some((z) => overlap(rn, z.r))) return false;
    if (zn.some((z) => overlap(z.r, rq))) return false;
  }
  return true;
}

// ── the check ──
const boxOfRoom = (s) => ({ x0: s.box[0], z0: s.box[1], x1: s.box[2], z1: s.box[3], y0: s.y0 ?? 0 });
const here = (text, x, y, z) => ({ text, x, y, z });

/** Width of the passage (m) that has to remain between the doors of a room (checks.mjs, "clear_passage"). */
export const CLEAR_PASSAGE = 1;
/** The pieces of a room that get in the way when walking (up to 2 m above its floor), as outlines (polygons). */
export const blockingOutlines = (pieces, s) => (pieces ?? [])
  .filter((p) => !p.opening && !p.outside && !p.walkable && !p.wall && p.room === s.id && pieceBox(p).y0 < (s.y0 ?? 0) + 2).map(pieceOutline);

/** clear_passage of a room: is there a passage of CLEAR_PASSAGE m from in front of its first door to in front of each
 *  other one, between the pieces (outlines) and the props that get in the way? Returns { blocked_by: the first door if something covers it,
 *  cut_off: the doors that are not reached } (empty if nothing is in the way). checks.mjs uses it and so do the loose
 *  props of forge.mjs (which look for a place without cutting the passage). */
export function passageBetweenDoors(s, doors, props, outlines) {
  const R = CLEAR_PASSAGE / 2, c = boxOfRoom(s), none = { blocked_by: null, cut_off: [] };
  const blocking = outlines.concat(props.filter((p) => p.room === s.id && obstructs(p) && !p.thrown && !isBarricade(p)).map((p) => corners(rectOf(p))))
    .map((q) => ({ q, x0: Math.min(...q.map((v) => v[0])) - R, x1: Math.max(...q.map((v) => v[0])) + R, z0: Math.min(...q.map((v) => v[1])) - R, z1: Math.max(...q.map((v) => v[1])) + R }));
  const ps = doors.filter((p) => passable(p) && inWall(p) && (p.a === s.id || p.b === s.id));
  if (!blocking.length || !ps.length) return none;
  const nx = Math.round((c.x1 - c.x0) / STEP), nz = Math.round((c.z1 - c.z0) / STEP);
  const free = (i, j) => {
    const x = c.x0 + (i + 0.5) * STEP, z = c.z0 + (j + 0.5) * STEP;
    return x - c.x0 >= R - 1e-6 && c.x1 - x >= R - 1e-6 && z - c.z0 >= R - 1e-6 && c.z1 - z >= R - 1e-6 && blocking.every((e) => x < e.x0 || x > e.x1 || z < e.z0 || z > e.z1 || polygonDistance([x, z], e.q) >= R);
  };
  const cell = (p) => {
    // the free cell that remains in front of the door, inside the room: its centre at least R from the wall, also on
    // the far sides of a room whose size is not a whole number of steps (a GoldSrc sheet's)
    const dx = p.axis === "x" ? (Math.abs(p.x - c.x0) < 0.01 ? 1 : -1) : 0, dz = p.axis === "z" ? (Math.abs(p.z - c.z0) < 0.01 ? 1 : -1) : 0;
    return [Math.floor((p.x + dx * (R + STEP / 2 + 0.01) - c.x0) / STEP), Math.floor((p.z + dz * (R + STEP / 2 + 0.01) - c.z0) / STEP)];
  };
  const start = cell(ps[0]);
  if (!free(...start)) return { blocked_by: ps[0], cut_off: [] };
  const seen = new Set([start.join()]), queue = [start];
  while (queue.length) {
    const [i, j] = queue.pop();
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (a < 0 || b < 0 || a >= nx || b >= nz || seen.has(`${a},${b}`) || !free(a, b)) continue;
      seen.add(`${a},${b}`); queue.push([a, b]);
    }
  }
  return { blocked_by: null, cut_off: ps.slice(1).filter((p) => !seen.has(cell(p).join())) };
}

/** The floor of a room on a grid: which cells props and pieces occupy, and which ones a person walks to from its doors.
 *  ignore: kinds that do not get in the way when walking (those the use being looked at admits). */
function floorGrid(plan, s, ignore = []) {
  const c = boxOfRoom(s), nx = Math.max(1, Math.round((c.x1 - c.x0) / STEP)), nz = Math.max(1, Math.round((c.z1 - c.z0) / STEP));
  const props = plan.props.filter((p) => p.room === s.id && obstructs(p) && !ignore.includes(p.type)).map((p) => ({ p, r: rectOf(p) }));
  const pieces = (plan.pieces ?? []).filter((q) => q.room === s.id && !q.opening && !q.outside && !q.walkable && !q.wall && pieceBox(q).y0 < c.y0 + 2).map(pieceOutline);
  const centre = (i, j) => [c.x0 + (i + 0.5) * STEP, c.z0 + (j + 0.5) * STEP];
  const inRoom = (x, z, m) => insideOutline(s, x, z, m) && x >= c.x0 + m && x <= c.x1 - m && z >= c.z0 + m && z <= c.z1 - m;
  const occupied = (x, z, m) => props.some(({ r }) => insideRect(r, x, z, m)) || pieces.some((q) => polygonDistance([x, z], q) <= m);
  const walkable = (i, j) => { const [x, z] = centre(i, j); return inRoom(x, z, RADIUS) && !occupied(x, z, RADIUS); };
  // from in front of each door (not the windows), by walkable cells
  const seen = new Set(), queue = [], doors = plan.doors.filter((q) => passable(q) && inWall(q) && (q.a === s.id || q.b === s.id));
  for (const p of doors) {
    const dx = p.axis === "x" ? (Math.abs(p.x - c.x0) < 0.01 ? 1 : -1) : 0, dz = p.axis === "z" ? (Math.abs(p.z - c.z0) < 0.01 ? 1 : -1) : 0;
    const ij = [Math.floor((p.x + dx * (RADIUS + STEP / 2 + 0.05) - c.x0) / STEP), Math.floor((p.z + dz * (RADIUS + STEP / 2 + 0.05) - c.z0) / STEP)];
    if (ij[0] >= 0 && ij[1] >= 0 && ij[0] < nx && ij[1] < nz && walkable(...ij) && !seen.has(ij.join())) { seen.add(ij.join()); queue.push(ij); }
  }
  while (queue.length) {
    const [i, j] = queue.pop();
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (a < 0 || b < 0 || a >= nx || b >= nz || seen.has(`${a},${b}`) || !walkable(a, b)) continue;
      seen.add(`${a},${b}`); queue.push([a, b]);
    }
  }
  return { c, nx, nz, centre, inRoom, props, pieces, reached: (i, j) => seen.has(`${i},${j}`), hasDoors: doors.length > 0 };
}

/** How a use space ends up: what part is free and whether a person reaches it. */
function measureZone(g, z, me, admits) {
  let total = 0, free = 0, reaches = false;
  for (let i = 0; i < g.nx; i += 1) for (let j = 0; j < g.nz; j += 1) {
    const [x, zz] = g.centre(i, j);
    if (!insideRect(z.r, x, zz)) continue;
    total += 1;
    const covered = !g.inRoom(x, zz, 0) || g.props.some(({ p, r }) => p !== me && !admits.includes(p.type) && insideRect(r, x, zz)) || g.pieces.some((q) => polygonDistance([x, zz], q) <= 0);
    if (!covered) free += 1;
    if (g.reached(i, j)) reaches = true;
  }
  return { free: total ? free / total : 0, reaches };
}

/** use: every prop that is used has its space free (inside the room, without another prop or piece on it) and one
 *  walks to it from a door of its room; each barricade turns its back on its door. room: only that one (its id). */
export function checkUse(plan, room = null) {
  const f = [];
  const byRoom = new Map();
  for (const s of plan.rooms) {
    if (room !== null && s.id !== room) continue;
    if (s.closed) continue;
    const props = plan.props.filter((p) => p.room === s.id);
    for (const p of props) {
      const zones = useZones(p);
      if (!zones.length) continue;
      const u = USE[p.type], admits = u.admits ?? [], key = `${s.id}|${admits.join()}`;
      if (!byRoom.has(key)) byRoom.set(key, floorGrid(plan, s, admits));
      const g = byRoom.get(key);
      const measures = zones.map((z) => ({ z, ...measureZone(g, z, p, admits) }));
      const good = measures.filter((m) => m.free >= COVERAGE && (m.reaches || !g.hasDoors));
      if (good.length >= u.enough) continue;
      const worst = measures.sort((a, b) => b.free - a.free)[0];
      const because = worst.free < COVERAGE ? `only ${Math.round(worst.free * 100)} % free of ${u.depth} m ${u.sides === "front" ? "in front" : "on its sides"}` : "cannot be walked to from any door";
      f.push(here(`${p.rule}: ${p.type} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}): ${because}`, worst.z.r.x, p.y + 0.5, worst.z.r.z));
    }
  }
  // barricades: back to the door they cover (the top of the overturned table towards whoever comes in)
  for (const p of plan.props) {
    if (!p.against || p.thrown || (room !== null && p.room !== room)) continue;
    const pu = plan.doors.find((q) => q.id === p.against);
    if (!pu || !inWall(pu)) continue;
    // the normal of the door towards the barricade's side (not the door-prop line: those at the end of a long row
    // are very much to the side and face right)
    const [fx, fz] = direction(frontOf(p)), nx = pu.axis === "x" ? Math.sign(p.x - pu.x) : 0, nz = pu.axis === "z" ? Math.sign(p.z - pu.z) : 0;
    const cos = fx * nx + fz * nz;
    if (cos < Math.cos(rad(BARRICADE_TURN))) f.push(here(`${p.rule}: ${p.type} of the barricade does not turn its back on door ${pu.a}–${pu.b} (it is off by ${Math.round((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI)}º)`, p.x, p.y + 0.5, p.z));
  }
  return f;
}
