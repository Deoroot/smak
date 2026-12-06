// Checks of a forge plan (sheets.mjs): what the intention sheet promises, measured on the plan.
//   node checks.mjs monastery [--seed 1]      PASS or FAIL, with the why of each fault
//   with seed retry (the one that would be exported): node retry.mjs monastery [--seed 1]
// Each check returns { id, ok, faults: [text with the rule that causes it], where: [{ text, x, y, z }] } (where:
// the place of the faults that have one, for the viewer's marks). The seeded faults of each one
// are in the tests (--seed-faults).
//  declared   each room says its function, its state and what it does in the game (if not, it is not needed or not thought out)
//  overlap    no room gets into another (in plan and in height)
//  doors      each door is in a wall that both rooms share and fits in it (the trapdoor: in the floor of the one
//             above, with the two rooms one on top of the other, and fits in the outline they share)
//  reach      from the entrance every open room is reached (the barred ones only open from their side)
//  path       the sheet's main path can be walked in its order
//  loops      each loop of the sheet can be walked and closes
//  shortcut   going is long and coming back is short: there >= factor x back (the church's bar)
//  secrets    no exit or room of the path asks for a secret door: all are reached without crossing any
//  bosses     each boss of the version (versions.mjs) is placed, in an open room that is not the entrance
//  sightlines each composed view is really seen: the line does not go through walls, floors or ceilings except through openings
//  rhythm     between fights of the path, from min to max metres; after a hard fight, the next room is calm
//  inside     each prop, enemy and loot is inside its room
//  pieces     each shape piece (shapes.mjs) is inside its room, or outside where it declares it (roof, outer wall)
//             without stepping on another room; the openings and breaches are in a wall of their room and do not face another covered room
//  roofing    every covered room whose ceiling faces the sky (with no other room above) has a roof (or cone), or declares it in
//             "covering" (e.g. "roof_terrace": why it has none); underground (ceiling EARTH_COVER m below the terrain, or
//             below y = 0 without surroundings) it is covered; each chimney sticks out CHIMNEY_ABOVE m above its roof
//  clear_passage  pieces and props do not block doors: inside each room, all its doors are joined by a passage 1 m
//             wide (barricades, which block on purpose, do not count, nor what is stepped on: splinters, bars, blankets)
//  use        each prop that is used (use.mjs: bed, table, hearth, altar...) has its use space free and is reached
//             on foot from a door; each barricade has its back to the door it blocks
//  figures    each figure (enemies and the sheet's figures) fits with its pose under its room's ceiling, is not stuck
//             in a piece or a prop, and the one that sleeps does so on a bed
//  stairs     each spiral stair can be climbed: no step rises more than 0.2 m (nor the first from the floor), the last reaches
//             its landing and over each step `headroom` metres are free (2.1 by default) up to what is above it
//  walk       a body (walk.mjs, BODIES.person) that walks from the entrance reaches each open room and each exit,
//             and each door the graph lets through is crossed on foot, in each direction; if not, where it gets stuck and what stops it
//  parapet    from what was walked, no edge with a drop of 0.4 m or more is jumped just like that: a 0.15 m sill at jump_height (1.3)
//             over a drop, or the edge of a floor inside the room with nothing to stop it (dropping onto a step does not count)
//  materials  every `mat` of the sheet (rooms and shapes) is a material of materials.mjs, in a part that exists
//  lights     each light (lights.mjs) has its object within 1 m (torch, candle, lamp, brazier, hearth; the "dim" ones are
//             without object on purpose), is inside its room and no torch falls in a door's opening
//  darkness   L7: the light every 0.5 m of the main path, 1 m above the floor (like the Godot checker): dark between 15
//             and 30 % and no dark stretch longer than 20 m (the sheet can change it in "light")
//  level_exits  (exits.mjs) each level exit has a zone, of a type the game knows, inside its room or
//             on the path, without covering where the player starts; at least one goes back to the village and is reached
//  groups     (exits.mjs) a group of enemies is of one room only and, if there are two or more, has a leader and only one
// The surroundings' ones (surroundings.mjs; without "surroundings" in the sheet they look at nothing):
//  footing    each ground-floor room sits on the terrain: it neither floats nor does the terrain show through its floor
//  trail      the outside road leaves its room level, never steeper than its slope, and reaches the edge
//  trees      no tree in the rooms' clearing, on the road or outside the map
//  treeline   walking from the entrance the treeline is left only by the end of the road, and that end is reached

import { passageGraph, shortestPath, pathLegs, POSE_HEIGHT, onProp, isBed, passable, inWall } from "./forge.mjs";
import { pieceBox, pieceOutline, polygonDistance } from "./shapes.mjs";
import { insideOutline } from "./shapes-round.mjs";
import { heightBelow } from "./shapes-roof.mjs";
import { MATERIALS, namedMaterials, materialDef } from "./materials.mjs";
import { measureDarkness, DARK, LONGEST_DARK, SOURCE_DISTANCE } from "./lights.mjs";
import { SURROUNDINGS_CHECKS, heightAt } from "./surroundings.mjs";
import { walk, probeEdges, MAX_MARKS } from "./walk.mjs";
import { checkUse, passageBetweenDoors, blockingOutlines } from "./use.mjs";
import { checkLevelExits, checkGroups } from "./exits.mjs";
import { GOLDSRC_CHECKS } from "./goldsrc.mjs";

const boxOf = (s) => ({ x0: s.box[0], z0: s.box[1], x1: s.box[2], z1: s.box[3], y0: s.y0 ?? 0, y1: (s.y0 ?? 0) + s.height });
/** A fault with a place (for the viewer's marks): the text and the point, or several marks of the same fault. */
const here = (text, x, y, z) => ({ text: text, x, y, z });
/** { id, ok, faults: [text], where: [{ text, x, y, z }] }: each fault is a text or a fault with a place (here). */
function result(id, list) {
  const where = [];
  for (const t of list) {
    if (typeof t === "string") continue;
    if (t.marks) for (const m of t.marks.slice(0, MAX_MARKS)) where.push({ text: t.text, x: m.x, y: m.y, z: m.z });
    else if (Number.isFinite(t.x)) where.push({ text: t.text, x: t.x, y: t.y, z: t.z });
  }
  return { id, ok: list.length === 0, faults: list.map((t) => (typeof t === "string" ? t : t.text)), where };
}

function declared(plan) {
  const f = [];
  for (const s of plan.rooms) for (const k of ["purpose", "state", "play"]) if (!String(s[k] ?? "").trim()) f.push(`${s.rule}: «${k}» is missing`);
  return result("declared", f);
}

function overlap(plan) {
  const f = [];
  const c = plan.rooms.map((s) => [s, boxOf(s)]);
  const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
  for (let i = 0; i < c.length; i += 1) for (let j = i + 1; j < c.length; j += 1) {
    const [sa, a] = c[i], [sb, b] = c[j];
    const dx = ov(a.x0, a.x1, b.x0, b.x1), dz = ov(a.z0, a.z1, b.z0, b.z1), dy = ov(a.y0, a.y1, b.y0, b.y1);
    if (dx > 0.01 && dz > 0.01 && dy > 0.01) f.push(`${sa.rule} and ${sb.rule} get into each other (${dx.toFixed(1)} × ${dz.toFixed(1)} × ${dy.toFixed(1)} m)`);
  }
  return result("overlap", f);
}

function doors(plan) {
  const f = [];
  for (const p of plan.doors) {
    if (p.error) f.push(`${p.rule}: ${p.error}`);
    else if (!p.fits) f.push(inWall(p) ? `${p.rule}: does not fit (${p.width} m) in the wall` : `${p.rule}: the trapdoor (${p.width} × ${p.length} m) does not fit in the outline they share`);
  }
  return result("doors", f);
}

function reach(plan) {
  const g = passageGraph(plan);
  const seen = new Set([plan.entrance]);
  const queue = [plan.entrance];
  while (queue.length) for (const { a } of g.get(queue.shift()) ?? []) if (!seen.has(a)) { seen.add(a); queue.push(a); }
  const f = plan.rooms.filter((s) => !s.closed && !seen.has(s.id)).map((s) => `${s.rule}: not reached from ${plan.entrance}`);
  for (const id of plan.exits) if (!seen.has(id) && !plan.rooms.find((s) => s.id === id)?.closed) f.push(`exit ${id} is not reached`);
  return result("reach", f);
}

/** Can one go from a to b in one step (in that direction)? */
const step = (g, a, b) => (g.get(a) ?? []).some((v) => v.a === b);

function path(plan) {
  const g = passageGraph(plan);
  const f = [];
  for (let i = 0; i + 1 < plan.path.length; i += 1) if (!step(g, plan.path[i], plan.path[i + 1])) f.push(`path[${i}→${i + 1}]: from ${plan.path[i]} one does not pass to ${plan.path[i + 1]}`);
  return result("path", f);
}

function loops(plan) {
  const g = passageGraph(plan);
  const f = [];
  plan.loops.forEach((l, k) => {
    if (l[0] !== l[l.length - 1]) f.push(`loops[${k}]: does not close (starts at ${l[0]}, ends at ${l[l.length - 1]})`);
    for (let i = 0; i + 1 < l.length; i += 1) if (!step(g, l[i], l[i + 1])) f.push(`loops[${k}]: from ${l[i]} one does not pass to ${l[i + 1]}`);
  });
  return result("loops", f);
}

function shortcut(plan) {
  const a = plan.shortcut;
  if (!a) return result("shortcut", []);
  const there = shortestPath(plan, a.to, a.from), back = shortestPath(plan, a.from, a.to);
  const f = [];
  if (!there || !back) f.push(`shortcut: there is no path ${!there ? `${a.to}→${a.from}` : `${a.from}→${a.to}`}`);
  else if (there.metres < a.factor * back.metres) f.push(`shortcut: going from ${a.to} to ${a.from} costs ${there.metres.toFixed(0)} m and coming back ${back.metres.toFixed(0)} m (must be ×${a.factor}): ${there.rooms.join(" → ")}`);
  return result("shortcut", f);
}

/** No exit or room of the path asks for a secret door (the secret ones are a prize, not a required way). */
function secrets(plan) {
  const g = passageGraph(plan);
  const reaches = (withoutSecrets) => {
    const seen = new Set([plan.entrance]), queue = [plan.entrance];
    while (queue.length) for (const { a, door } of g.get(queue.shift()) ?? []) if (!(withoutSecrets && door.type === "secret") && !seen.has(a)) { seen.add(a); queue.push(a); }
    return seen;
  };
  const withAll = reaches(false), without = reaches(true), f = [];
  for (const id of plan.exits) if (withAll.has(id) && !without.has(id)) f.push(`exit ${id} is only reached through a secret door`);
  for (const id of new Set(plan.path)) if (withAll.has(id) && !without.has(id)) f.push(`path: ${id} is only reached through a secret door`);
  return result("secrets", f);
}

/** Each boss (a version places it, versions.mjs) is placed, in an open room that is not the entrance. */
function bosses(plan) {
  const f = [];
  for (const s of plan.rooms.filter((x) => x.boss)) {
    if (s.closed) f.push(`${s.rule}: the boss is in a closed room`);
    else if (s.id === plan.entrance) f.push(`${s.rule}: the boss is in the entrance room`);
    else if (!plan.enemies.some((e) => e.boss && e.room === s.id)) f.push(`${s.rule}: the boss does not fit in the room`);
  }
  return result("bosses", f);
}

// ── sightlines: the line is sampled every 0.2 m; each point is in a room, in the air (above all) or in solid ──
function stateOf(boxes, p) {
  const [x, y, z] = p;
  for (const c of boxes) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && y > c.y0 && y < c.y1) return c.id;
  if (y < 0) return "solid_mass";
  const above = boxes.filter((c) => x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1);
  return above.every((c) => y >= c.y1) ? "air" : "solid_mass";
}
/** Does the line cross box c's face between p and q through an open place? */
function openCrossing(c, p, q, doors) {
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
  const inPlan = (r) => r[0] > c.x0 && r[0] < c.x1 && r[2] > c.z0 && r[2] < c.z1;
  if (inPlan(p) && inPlan(q)) {
    if (Math.max(p[1], q[1]) >= c.y1) return c.sky; // through the top
    return false; // through the floor
  }
  return doors.some((d) => (d.a === c.id || d.b === c.id) && !d.error && inWall(d)
    && (d.axis === "x" ? Math.abs(m[0] - d.x) < 0.3 && Math.abs(m[2] - d.z) <= d.width / 2 : Math.abs(m[2] - d.z) < 0.3 && Math.abs(m[0] - d.x) <= d.width / 2)
    && m[1] >= d.y && m[1] <= d.y + d.height);
}
/** Is `to` seen from `from`? If roomTo is given, reaching its box is enough (a landmark is seen if its face is seen). */
const sightBoxes = new WeakMap(); // plan → its boxes (darkness looks at thousands of lines in the same plan)
export function lineOfSight(plan, from, to, roomTo = null) {
  if (!sightBoxes.has(plan)) {
    const cs = plan.rooms.map((s) => ({ ...boxOf(s), id: s.id, sky: !!s.sky }));
    sightBoxes.set(plan, { boxes: cs, byId: new Map(cs.map((c) => [c.id, c])) });
  }
  const { boxes: boxes, byId: byId } = sightBoxes.get(plan);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const n = Math.max(2, Math.ceil(length / 0.2));
  let prev = from, e0 = stateOf(boxes, from);
  for (let i = 1; i <= n; i += 1) {
    const t = i / n;
    const p = from.map((v, k) => v + (to[k] - v) * t);
    const e1 = stateOf(boxes, p);
    if (roomTo && e1 === roomTo) return { ve: true };
    if (e1 === "solid_mass") return { ve: false, where: p, motif: "goes through solid" };
    if (e1 !== e0) {
      for (const id of [e0, e1]) {
        if (id === "air" || id === "solid_mass" || id === roomTo) continue;
        if (!openCrossing(byId.get(id), prev, p, plan.doors)) return { ve: false, where: p, motif: `hits ${id}` };
      }
    }
    prev = p;
    e0 = e1;
  }
  return { ve: true };
}
function sightlines(plan) {
  const f = [];
  for (const v of plan.views) {
    const r = lineOfSight(plan, v.from, v.toward, v.faceOn ? v.roomToward : null);
    if (!r.ve) f.push(`${v.rule}: is not seen (${r.motif} at ${r.where.map((x) => x.toFixed(1)).join(", ")})`);
  }
  return result("sightlines", f);
}

function rhythm(plan) {
  const f = [];
  const room = new Map(plan.rooms.map((s) => [s.id, s]));
  const { separation = [0, Infinity], hard_ones = [] } = plan.fights ?? {};
  const legs = pathLegs(plan);
  let accumulated = 0, last = null;
  const seenAlready = new Set();
  for (let i = 0; i < plan.path.length; i += 1) {
    const id = plan.path[i];
    if (i > 0) accumulated += legs[i - 1].metres ?? 0;
    const s = room.get(id);
    if (!s?.fight || seenAlready.has(id)) continue;
    seenAlready.add(id);
    if (last) {
      const d = accumulated - last.at;
      if (d < separation[0] || d > separation[1]) f.push(`rhythm: from the fight in ${last.id} to the one in ${id} there are ${d.toFixed(0)} m (must be between ${separation[0]} and ${separation[1]})`);
    }
    last = { id, at: accumulated };
    if (hard_ones.includes(s.fight)) {
      const next = room.get(plan.path[i + 1]);
      if (next && next.fight && !next.calm) f.push(`rhythm: after the hard fight in ${id} comes another in ${next.id} with no breather`);
    }
  }
  return result("rhythm", f);
}

function inside(plan) {
  const f = [];
  const room = new Map(plan.rooms.map((s) => [s.id, s]));
  for (const [list, name] of [[plan.props, "prop"], [plan.enemies, "enemy"], [plan.figures ?? [], "figure"], [plan.loot, "loot"]]) for (const o of list) {
    const s = room.get(o.room);
    if (!s || !insideOutline(s, o.x, o.z, -0.05)) f.push(here(`${o.rule}: ${name} ${o.type ?? ""} outside ${o.room} (${o.x.toFixed(1)}, ${o.z.toFixed(1)})`, o.x, o.y ?? s?.y0 ?? 0, o.z));
  }
  return result("inside", f);
}

const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
const overlapping = (a, b, e = 0.02) => ov(a.x0, a.x1, b.x0, b.x1) > e && ov(a.z0, a.z1, b.z0, b.z1) > e && ov(a.y0, a.y1, b.y0, b.y1) > e;

function pieces(plan) {
  const f = [];
  const boxes = new Map(plan.rooms.map((s) => [s.id, { id: s.id, sky: !!s.sky, ...boxOf(s) }]));
  const t = 0.05;
  for (const p of plan.pieces ?? []) {
    const b = pieceBox(p), c = boxes.get(p.room);
    const within = (k, g = 0) => b.x0 >= k.x0 - t - g && b.x1 <= k.x1 + t + g && b.z0 >= k.z0 - t - g && b.z1 <= k.z1 + t + g && b.y0 >= k.y0 - t && b.y1 <= k.y1 + t;
    if (!c) { f.push(`${p.rule}: room ${p.room} does not exist`); continue; }
    const inWallBox = within(c, 0.3) && (Math.abs(b.x0 + b.x1 - 2 * c.x0) < 0.2 || Math.abs(b.x0 + b.x1 - 2 * c.x1) < 0.2 || Math.abs(b.z0 + b.z1 - 2 * c.z0) < 0.2 || Math.abs(b.z0 + b.z1 - 2 * c.z1) < 0.2);
    if (p.wall) {
      // arch crown: in the thickness of a wall of its room
      if (!inWallBox) f.push(`${p.rule}: the crown is not in a wall of ${p.room}`);
    } else if (p.opening) {
      // in a wall of its room (inside the box widened by half a wall) and not facing another covered room
      if (!inWallBox) f.push(`${p.rule}: the opening is not in a wall of ${p.room}`);
      const other = [...boxes.values()].find((o) => o.id !== p.room && !o.sky && overlapping(b, o));
      if (other) f.push(`${p.rule}: the opening faces ${other.id}, a covered room (not declared)`);
    } else if (p.outside) {
      const other = [...boxes.values()].find((o) => o.id !== p.room && overlapping(b, o));
      if (other) f.push(`${p.rule}: ${p.outside} steps on room ${other.id}`);
    } else if (!within(c)) f.push(`${p.rule}: piece outside ${p.room} without declaring it`);
  }
  return result("pieces", f);
}

/** Shapes that cover a room from outside (the dome and the vault are from inside). */
const COVERS = ["roof", "cone"];
/** What part of a room's ceiling may face the sky without a roof (edges of rooms above that do not match fully). */
export const ROOF_CLEARANCE = 0.1;
/** How far a chimney has to stick out above its roof (m). */
export const CHIMNEY_ABOVE = 0.5;
/** Earth that covers an underground room: its ceiling, at least this far below the terrain (m). */
export const EARTH_COVER = 0.2;
function roofing(plan) {
  const f = [];
  const of = (id) => (plan.pieces ?? []).filter((p) => p.room === id);
  for (const s of plan.rooms) {
    if (s.sky || s.type === "outdoor") continue;
    const c = boxOf(s), its = of(s.id);
    if (!s.covering && !its.some((p) => COVERS.includes(p.shape))) {
      // what part of its ceiling is left in the open: what a room that starts at its height does not cover
      const above = plan.rooms.filter((o) => o.id !== s.id && Math.abs((o.y0 ?? 0) - c.y1) < 0.3);
      const earth = (x, z) => c.y1 + EARTH_COVER <= (plan.surroundings ? heightAt(plan.surroundings, x, z) : 0) + 1e-6;
      let n = 0, free = 0;
      for (let x = c.x0 + 0.25; x < c.x1; x += 0.5) for (let z = c.z0 + 0.25; z < c.z1; z += 0.5) {
        if (!insideOutline(s, x, z)) continue;
        n += 1;
        if (!above.some((o) => insideOutline(o, x, z)) && !earth(x, z)) free += 1;
      }
      if (n && free / n > ROOF_CLEARANCE) f.push(`rooms.${s.id}: ${((100 * free) / n).toFixed(0)} % of its ceiling faces the sky and it has no roof (nor a "covering" saying why)`);
    }
    const roof = its.filter((p) => p.shape === "roof");
    for (const p of its.filter((q) => q.shape === "chimney")) {
      const y = heightBelow(roof, [p.x0, p.z0, p.x1, p.z1]) ?? c.y1;
      if (p.y1 < y + CHIMNEY_ABOVE - 1e-6) f.push(`${p.rule}: the chimney does not stick out: it ends at ${p.y1.toFixed(2)} m and its roof reaches ${y.toFixed(2)} (it has to pass it by ${CHIMNEY_ABOVE} m)`);
    }
  }
  return result("roofing", f);
}

function clearPassage(plan) {
  const f = [];
  for (const s of plan.rooms) {
    if (s.type === "stair" || s.closed) continue;
    const { blocked_by, cut_off } = passageBetweenDoors(s, plan.doors, plan.props, blockingOutlines(plan.pieces, s));
    if (blocked_by) f.push(here(`${s.rule}: a piece or a prop blocks door ${blocked_by.a}–${blocked_by.b}`, blocked_by.x, blocked_by.y, blocked_by.z));
    for (const p of cut_off) f.push(here(`${s.rule}: the pieces or props cut the 1 m passage to door ${p.a}–${p.b}`, p.x, p.y, p.z));
  }
  return result("clear_passage", f);
}

function use(plan) {
  return result("use", checkUse(plan));
}

function figures(plan) {
  const f = [];
  const rooms = new Map(plan.rooms.map((s) => [s.id, s]));
  const all = [...plan.enemies.map((e, i) => [`enemies[${i}] (${e.rule})`, e]), ...(plan.figures ?? []).map((e, i) => [`figures[${i}] (${e.rule})`, e])];
  for (const [who, e] of all) {
    const s = rooms.get(e.room), pose = e.pose ?? "standing", height = POSE_HEIGHT[pose];
    if (!s) { f.push(`${who}: room ${e.room} does not exist`); continue; }
    if (height === undefined) { f.push(`${who}: unknown pose «${pose}»`); continue; }
    const c = boxOf(s);
    const at = (text) => here(text, e.x, e.y, e.z);
    if (!s.sky && e.y + height > c.y1 - 0.05) f.push(at(`${who}: ${pose} (${height} m) does not fit under the ceiling of ${s.id}`));
    const stuck = (plan.pieces ?? []).find((p) => {
      if (p.opening || p.room !== s.id) return false;
      const b = pieceBox(p), top = p.top ? p.top[0] * e.x + p.top[1] * e.z + p.top[2] : b.y1; // the ground: its plane there
      return b.y0 < e.y + height - 0.05 && top > e.y + 0.05 && polygonDistance([e.x, e.z], pieceOutline(p)) < 0.25;
    });
    if (stuck) f.push(at(`${who}: stuck in a piece (${stuck.rule})`));
    const props = plan.props.filter((p) => p.room === s.id);
    if (pose === "asleep") {
      if (!props.some((p) => isBed(p) && onProp(p, e.x, e.z) && Math.abs(p.y + p.h - e.y) < 0.05)) f.push(at(`${who}: sleeps without a bed`));
    } else {
      const prop = props.find((p) => onProp(p, e.x, e.z, 0.1) && p.y + p.h > e.y + 0.3);
      if (prop) f.push(at(`${who}: stuck in a prop (${prop.rule})`));
    }
  }
  return result("figures", f);
}

/** Centre of a piece's outline (the mean of its vertices). */
const outlineCentre = (p) => { const q = pieceOutline(p); return [q.reduce((a, v) => a + v[0], 0) / q.length, q.reduce((a, v) => a + v[1], 0) / q.length]; };

/** The centre of the top of a step: [x, y, z]. */
const onStep = (p) => { const [x, z] = outlineCentre(p); return [x, p.y1, z]; };
function stairs(plan) {
  const f = [];
  const runs = new Map();
  for (const p of plan.pieces ?? []) if (p.part === "tread") { if (!runs.has(p.rule)) runs.set(p.rule, []); runs.get(p.rule).push(p); }
  for (const [rule, ps] of runs) {
    ps.sort((a, b) => a.tread - b.tread);
    const { from, to, headroom } = ps[0].climb, MAX = (ps[0].climb.most ?? 0.2) + 1e-3, most = (ps[0].climb.most ?? 0.2).toFixed(2);
    let before = from;
    for (const p of ps) {
      if (p.y1 - before > MAX) f.push(here(`${rule}: step ${p.tread} rises ${(p.y1 - before).toFixed(2)} m (${most} at most)`, ...onStep(p)));
      before = p.y1;
    }
    if (Math.abs(before - to) > MAX) f.push(here(`${rule}: the last step is at ${before.toFixed(2)} m and the landing is at ${to.toFixed(2)}`, ...onStep(ps[ps.length - 1])));
    // what is free above each step: no piece of the room over its centre closer than `headroom`
    const others = (plan.pieces ?? []).filter((q) => q.room === ps[0].room && !q.opening && !q.outside && q.part !== "pier");
    for (const p of ps) {
      const ct = outlineCentre(p);
      const above = others.find((q) => q !== p && pieceBox(q).y0 > p.y1 - 0.01 && pieceBox(q).y0 - p.y1 < headroom && polygonDistance(ct, pieceOutline(q)) === 0);
      if (above) f.push(here(`${rule}: over step ${p.tread} only ${(pieceBox(above).y0 - p.y1).toFixed(2)} m are left up to ${above.part ?? above.shape} (${above.rule})`, ...onStep(p)));
    }
  }
  return result("stairs", f);
}

/** Every `mat` the sheet names (rooms and shapes) exists in materials.mjs (if not, the viewer would not know how to paint it). */
function materials(plan) {
  const f = [];
  for (const { where, mat, note } of namedMaterials(plan)) {
    if (mat === null) f.push(`${where}: ${note}`);
    else if (!materialDef(mat, plan.materials)) f.push(`${where}: there is no material «${mat}» (there are ${[...Object.keys(MATERIALS), ...Object.keys(plan.materials ?? {})].join(", ")})`);
  }
  return result("materials", f);
}
/** Each light has its object close, is in its room and the torches do not fall in a door. */
function lights(plan) {
  const f = [];
  const room = new Map(plan.rooms.map((s) => [s.id, s]));
  for (const l of plan.lights ?? []) {
    if (l.error) { const s = room.get(l.room); f.push(s ? here(`${l.rule}: ${l.error}`, (s.box[0] + s.box[2]) / 2, (s.y0 ?? 0) + 1, (s.box[1] + s.box[3]) / 2) : `${l.rule}: ${l.error}`); continue; }
    const s = room.get(l.room), [x0, z0, x1, z1] = s.box, y0 = s.y0 ?? 0;
    if (l.source !== "dim") {
      const o = l.object;
      const d = !o ? Infinity : Math.hypot(Math.max(Math.abs(l.x - o.x) - o.w / 2, 0), Math.max(Math.abs(l.y - o.y) - o.h / 2, 0), Math.max(Math.abs(l.z - o.z) - o.d / 2, 0));
      if (d > SOURCE_DISTANCE) f.push(here(`${l.rule}: light without an object (its ${l.source} at ${d === Infinity ? "nowhere" : `${d.toFixed(1)} m`}; max. ${SOURCE_DISTANCE})`, l.x, l.y, l.z));
    }
    if (!(l.x > x0 && l.x < x1 && l.z > z0 && l.z < z1 && l.y > y0 && (s.sky || l.y < y0 + s.height))) f.push(here(`${l.rule}: the light (${l.x.toFixed(1)}, ${l.y.toFixed(1)}, ${l.z.toFixed(1)}) is outside its room`, l.x, l.y, l.z));
    if (l.wall) {
      for (const p of plan.doors) {
        if (p.error || !inWall(p) || (p.a !== l.room && p.b !== l.room)) continue;
        const inPlane = p.axis === "x" ? Math.abs(p.x - l.wall.x) < 0.05 && Math.abs(p.z - l.wall.z) < p.width / 2 + 0.3 : Math.abs(p.z - l.wall.z) < 0.05 && Math.abs(p.x - l.wall.x) < p.width / 2 + 0.3;
        if (inPlane && l.y - 0.5 < p.y + p.height) f.push(here(`${l.rule}: the torch falls in the opening of ${p.rule}`, l.x, l.y, l.z));
      }
    }
  }
  return result("lights", f);
}

/** L7: how much of the path is dark and how long the longest dark stretch is. */
function darkness(plan) {
  if (!plan.light) return result("darkness", ['the sheet does not say its light: "light": { "ambient": ... } is missing (the visual profile\'s)']);
  const sees = (a, b) => lineOfSight(plan, a, b).ve;
  const { percent, stretches, metres } = measureDarkness(plan, sees);
  const [min, max] = plan.light.dark ?? DARK, limit = plan.light.longest_stretch ?? LONGEST_DARK;
  const f = [];
  const longest = [...stretches].sort((a, b) => b.metres - a.metres)[0];
  if (percent < min || percent > max) f.push(`darkness: ${percent.toFixed(0)} % of the ${metres.toFixed(0)} m of the path is dark (must be ${min} to ${max} %)${percent > max && longest ? `; the longest, ${longest.metres.toFixed(0)} m through ${longest.rooms.join(", ")}` : ""}`);
  for (const t of stretches) if (t.metres > limit) f.push(`darkness: ${t.metres.toFixed(0)} m in a row in the dark (max. ${limit}), from metre ${t.from.toFixed(0)} to ${t.to.toFixed(0)}, through ${t.rooms.join(", ")}`);
  return result("darkness", f);
}
// ── walk and parapet (walk.mjs): a body that walks; one walk per plan, for both ──
const walks = new WeakMap();
const walkOf = (plan) => { if (!walks.has(plan)) walks.set(plan, walk(plan)); return walks.get(plan); };
function walkCheck(plan) {
  return result("walk", walkOf(plan).faults);
}
function parapet(plan) {
  return result("parapet", probeEdges(plan, walkOf(plan)));
}
export const CHECKS = { declared, overlap, doors, reach, path, loops, shortcut, secrets, bosses, sightlines, rhythm, inside, pieces, roofing, clear_passage: clearPassage, use, figures, stairs, walk: walkCheck, parapet, materials, lights, darkness, level_exits: checkLevelExits, groups: checkGroups, ...SURROUNDINGS_CHECKS, ...GOLDSRC_CHECKS };
export function check(plan) {
  return Object.values(CHECKS).map((c) => c(plan));
}

// command line: only in Node (in the browser there is no process and this loads nothing from Node)
const ARGV = globalThis.process?.argv;
if (ARGV?.[1] && (await import("node:url")).fileURLToPath(import.meta.url) === ARGV[1]) {
  const { forge, loadSheet } = await import("./sheets.mjs");
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--seed");
  const seed = i >= 0 ? Number(argv.splice(i, 2)[1]) : 1;
  const plan = forge(loadSheet(argv[0] ?? "monastery"), seed);
  const r = check(plan);
  for (const c of r) {
    console.log(`  ${c.ok ? "ok" : "FAULT"}: ${c.id}`);
    for (const t of c.faults) console.log(`      ${t}`);
  }
  const bad = r.filter((c) => !c.ok);
  console.log(bad.length ? `FAIL: ${bad.map((c) => c.id).join(", ")}` : "PASS");
  process.exit(bad.length ? 1 : 0);
}
