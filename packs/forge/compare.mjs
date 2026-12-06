// The sheet against what was compiled: a forged plan held against its map (.bsp, or the .map before the compile), by
// the kit's own reading of space (make/maps/space.mjs: a compiled map's clip hulls, as the game moves a player) and its
// walk test (check/maps/reach.mjs). The forge's viewer and checks see the sheet; this sees what the export and the
// compiler made of it.
//   node packs/forge/compare.mjs <sheet> <place.bsp|place.map> [--seed N] [--json] [--marks out.json] [--game <folder> ...]
// (--game: the mod's folders, for the boxes of the static models whose clip is "auto")
// It says, a line each (FAULT, NOTE), and ends with PASS or FAIL (exit code 1):
//   rooms     where the sheet has floor a GoldSrc player stands on (the forge's walk, walk.mjs) and the map has solid
//             (filled, or the room missing), floor higher or lower than the sheet's, or no floor at all
//   doors     each passable door: a standing player (hull 1) through it, and its width and height in the map
//   entities  every entity the export writes (export-map.mjs) found in the map at its place; the player's figure, the
//             enemies, the loot, the lights and the checkpoints at the sheet's places; a spot whose box is in solid
//   reach     rooms and spots the walk test does not reach on foot from the places to start; a compiled map that leaked
//   style     the sheet's `goldsrc.targets` ({ width, corridor_width, headroom, corridor_headroom, sight: [least, most]
//             in units, corridors: [least, most] % of the floor under 176 wide}) against the kit's map-measure of the
//             map: a NOTE each, a WARN out of its range, never a fault
// Faults are what a player meets. The forge's walk takes a room's walls at its box's edge; the map's wall face is half a
// wall inside it: what differs within that band of the walls is a NOTE, not a fault.
import { readFileSync, existsSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readWad } from "../../core/maps/wad.mjs";
import { sequences } from "../../core/mdl.mjs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { forge, loadSheet } from "./sheets.mjs";
import { walk, CELL } from "./walk.mjs";
import { planToMap } from "./export-map.mjs";
import { pieceBox } from "./shapes.mjs";
import { passable } from "./use.mjs";
import { SCALE, GOLDSRC } from "./goldsrc.mjs";
import { readBsp, contentsAt, CONTENTS } from "../../core/maps/bsp.mjs";
import { asObject } from "../../core/maps/entities.mjs";
import { readMap, shapeOf } from "../../make/maps/source.mjs";
import { spaceOf, restOf, BODIES } from "../../make/maps/space.mjs";
import { reachOf } from "../../check/maps/reach.mjs";
import { measure } from "../../check/maps/measure.mjs";

/** Units between the samples of a room's floor; units a height or a place may be off before it is told (rounding). */
const EVERY = 16, SLACK = 2;
/** A room is told filled, or its floor off, when this many samples and this share of them say so. */
const LEAST = 3, SHARE = 0.05;
/** An entity farther than this from its place (units) has moved; farther than FAR it is not looked for there. */
const MOVED = 4, FAR = 128;
/** Classes that are a spot something stands on or is put at. */
const SPOTS = /^(info_player_|info_ms_checkpoint|info_ms_wave|info_ms_boss|info_ms_strike_chest|info_ms_charselect)/;

/** A map's file read: a compiled one (.bsp) or brush source (.map). */
/** What the --game folders give the export: `wads` (file name -> path, the first folder's first), `sizes` (each texture's
 *  [w, h] by its name in lower case, for the fit) and `modelBox(model)` (a static model's { min, max }, for clip "auto"). */
export function gameFiles(games) {
  const wads = {}, sizes = {};
  for (const folder of games) for (const f of existsSync(folder) ? readdirSync(folder) : []) if (/\.wad$/i.test(f)) wads[f.toLowerCase()] ??= join(folder, f).replace(/\\/g, "/");
  for (const file of Object.values(wads)) { try { for (const t of readWad(readFileSync(file)).textures) sizes[t.name.toLowerCase()] ??= [t.width, t.height]; } catch { /* not a .wad of textures */ } }
  const modelBox = (model) => {
    const file = games.map((g) => join(g, model)).find((f) => existsSync(f)), s = file ? sequences(readFileSync(file))[0] : null;
    return s ? { min: s.bbmin, max: s.bbmax } : null;
  };
  return { wads, sizes, modelBox };
}
export function readPlace(file) {
  return /\.map$/i.test(file) ? readMap(readFileSync(file, "utf8")) : readBsp(readFileSync(file));
}
/** A map's entities as `{ classname, origin, keys, brush }`. */
function entitiesOf(map) {
  const list = Array.isArray(map.faces) ? map.entities.map(asObject) : map.entities.map((e) => ({ ...e, ...(e.brushes ? { model: "*" } : {}) }));
  return list.filter((e) => e.classname !== "worldspawn").map((keys) => ({ classname: keys.classname, keys, brush: Boolean(keys.model), origin: keys.origin ? String(keys.origin).trim().split(/\s+/).map(Number) : null }));
}

/** The classes of the brush entities made of the trigger texture alone (a mod's trigger box, such as an arena's): they stop
 *  nothing, though the kit does not know the class. In a .bsp the compiler leaves such a brush no face: a faceless brush
 *  entity of a class that is not a wall, door, train or the like is taken as one (an invisible wall is a func_wall). */
function triggerClasses(map) {
  const TRIGGER = /^\*?(aaatrigger|trigger)$/i, SOLID_CLASS = /^(func_(wall|door|breakable|pushable|train|tracktrain|plat|rot|conveyor|guntarget|button|vehicle)|momentary_)/, classes = new Map();
  const note = (classname, names) => classes.set(classname, (classes.get(classname) ?? true) && names.length > 0 && names.every((n) => TRIGGER.test(n)));
  if (Array.isArray(map.faces)) for (const e of map.entities.map(asObject)) {
    const model = /^\*(\d+)$/.exec(String(e.model ?? ""))?.[1], m = model && map.models[Number(model)];
    if (m) note(e.classname, m.faceCount === 0 && !SOLID_CLASS.test(e.classname) ? ["aaatrigger"] : Array.from({ length: m.faceCount }, (_, i) => map.textures[map.texinfo[map.faces[m.firstFace + i].texinfo].texture]?.name ?? ""));
  }
  else for (const e of map.entities) if (e.brushes?.length) note(e.classname, e.brushes.flatMap((b) => b.faces.map((f) => f.texture)));
  return [...classes].filter(([, all]) => all).map(([c]) => c);
}

/**
 * The plan against the map: `{ ok, faults, notes, marks, samples, counts }`. `faults` and `notes` are sentences; `marks`
 * the faults' places in the forge's metres (`{ kind, x, y, z, text }`, for the viewer), `samples` each floor sample that
 * differs (`[x, y, z, kind]`, metres; kind "filled", "high", "low", "none", "unreached", "edge").
 * Options: `file` (the map's path: a leak's .pts beside it is looked for), `cell` (the walk test's grid, 8), `made` (the
 * export's options the map was written with: its `modelBox` gives the static models' clips).
 */
export function compare(plan, map, { file = null, cell = 8, made = {} } = {}) {
  const k = plan.profile?.scale ?? SCALE, U = (m) => m * k, M = (u) => u / k;
  const toMap = (x, y, z) => [U(x), -U(z), U(y)], toForge = ([x, y, z]) => ({ x: M(x), y: M(z), z: -M(y) });
  const W = M(GOLDSRC.wall), compiled = Array.isArray(map.faces);
  const off = triggerClasses(map), space = spaceOf(map, { off }), reach = reachOf(map, { cell, off });
  const faults = [], notes = [], marks = [], samples = [];
  const fault = (kind, text, at) => { faults.push(text); if (at) marks.push({ kind, ...at, text }); };
  const fitsAt = (x, y, z, body = BODIES.standing) => {
    const r = restOf(space, [x, y, z + 1], body);
    if (r.fits || r.stretch[1] - z > GOLDSRC.player.step) return r;
    return restOf(space, [x, y, r.stretch[1] + 1], body); // a step up: it stands on it
  };
  const solidAt = (x, y, z) => space.blocked(x, y, BODIES.point).some((s) => z > s[0] && z < s[1]);
  const fmt = (n) => Math.round(n);

  // ── rooms: the sheet's floor, sampled where the forge's walk stands a player ──
  // the export's own CLIP (a model's box, a window, a boulder's column, an open room's edge): solid to a player on purpose
  const exported = planToMap(plan, made).map, R = GOLDSRC.player.width / 2 + SLACK;
  const clips = [...exported.brushes, ...exported.entities.flatMap((e) => e.brushes ?? [])].filter((b) => b.faces.every((f) => /clip/i.test(f.texture))).map(shapeOf);
  const inClip = (X, Y, Z) => clips.some((b) => X > b.min[0] - R && X < b.max[0] + R && Y > b.min[1] - R && Y < b.max[1] + R && Z + GOLDSRC.player.height > b.min[2] && Z < b.max[2]);
  const w = walk(plan), stride = Math.max(1, Math.round(M(EVERY) / CELL));
  const counts = {};
  for (const s of plan.rooms) {
    const g = w.grids.get(s.id);
    if (!g) continue;
    const solids = [...(plan.pieces ?? []).filter((p) => p.room === s.id && !p.opening && !p.walkable && p.part !== "tread" && p.part !== "landing").map(pieceBox), ...plan.props.filter((p) => p.room === s.id).map((p) => { const r = Math.hypot(p.w, p.d) / 2; return { x0: p.x - r, x1: p.x + r, z0: p.z - r, z1: p.z + r }; })];
    const treads = (plan.pieces ?? []).filter((p) => p.room === s.id && (p.walkable || p.part === "tread" || p.part === "landing")).map(pieceBox);
    const band = W / 2 + (plan.profile?.body.radius ?? w.body.radius) + M(SLACK);
    const c = { all: 0, ok: 0, stands: 0, filled: 0, high: 0, low: 0, none: 0, edge: 0, clip: 0, walked: 0, diffs: [] };
    for (let j = Math.floor(stride / 2); j < g.nz; j += stride) for (let i = Math.floor(stride / 2); i < g.nx; i += stride) {
      const x = g.cx(i), z = g.cz(j);
      const nearWall = Math.min(x - s.box[0], s.box[2] - x, z - s.box[1], s.box[3] - z) < band;
      const nearPiece = solids.some((b) => x > b.x0 - band && x < b.x1 + band && z > b.z0 - band && z < b.z1 + band);
      const heights = g.sup[j * g.nx + i];
      for (const h of heights) {
        c.all++;
        const [X, Y, Z] = toMap(x, h, z);
        let r = fitsAt(X, Y, Z);
        // in solid up to a player's height over the sheet's floor, and room to stand on that: the floor is higher
        if (!r.fits && r.stretch[1] - Z <= GOLDSRC.player.height) { const up = restOf(space, [X, Y, r.stretch[1] + 1], BODIES.standing); if (up.fits) r = { ...up, floor: r.stretch[1] }; }
        let kind = null;
        if (!r.fits) kind = "filled";
        else if (r.floor === null || Z - r.floor > GOLDSRC.player.jump) kind = "none";
        else if (r.floor - Z > SLACK) kind = "high";
        else if (Z - r.floor > SLACK) kind = "low";
        // the forge stands a player at a step's foot and on its top alike: the map's floor at another of the sheet's heights there
        if ((kind === "high" || kind === "low") && heights.some((h2) => Math.abs(U(h2) - r.floor) <= SLACK)) kind = null;
        // a box body over a riser's edge stands on the higher tread, the forge's round foot on the lower: a step apart
        const riser = (kind === "high" || kind === "low") && Math.abs(r.floor - Z) <= GOLDSRC.player.step && treads.some((b) => x > b.x0 - band && x < b.x1 + band && z > b.z0 - band && z < b.z1 + band);
        const stands = r.fits && kind !== "none" && !(kind && (nearWall || nearPiece || riser)), walked = stands && reach.on(X, Y, r.floor + SLACK).walked;
        if (stands) { c.stands++; if (walked) c.walked++; }
        if (kind && inClip(X, Y, Z)) { c.clip++; c.all--; samples.push([x, h, z, "clip"]); continue; }
        if (kind && (nearWall || nearPiece || riser)) { c.edge++; samples.push([x, h, z, "edge"]); continue; }
        if (kind) { c[kind]++; if (kind === "high" || kind === "low") c.diffs.push(fmt(r.floor - Z)); samples.push([x, h, z, kind]); continue; }
        c.ok++;
        if (!walked) samples.push([x, h, z, "unreached"]);
      }
    }
    counts[s.id] = c;
    const inner = c.all - c.edge, at = { x: (s.box[0] + s.box[2]) / 2, y: s.y0 + 1, z: (s.box[1] + s.box[3]) / 2 }, pc = (n) => Math.round((100 * n) / Math.max(1, inner));
    if (!c.all) { notes.push(`${s.rule}: the forge's walk stands no player in it: nothing to compare`); continue; }
    if (inner && c.filled >= inner * 0.9) fault("room", `${s.rule}: missing from the map: solid where its floor is (${c.filled} of ${inner} samples)`, at);
    else if (c.filled >= LEAST && c.filled >= inner * SHARE) fault("room", `${s.rule}: ${pc(c.filled)} % of its floor is solid in the map, where the sheet has room to stand (${c.filled} samples)`, at);
    if (c.none >= LEAST && c.none >= inner * SHARE) fault("floor", `${s.rule}: ${pc(c.none)} % of its floor has no floor under it in the map (${c.none} samples)`, at);
    for (const [kind, said] of [["high", "higher"], ["low", "lower"]]) if (c[kind] >= LEAST && c[kind] >= inner * SHARE) {
      const often = mode(c.diffs.filter((d) => (kind === "high" ? d > 0 : d < 0)));
      fault("floor", `${s.rule}: its floor is ${Math.abs(often)} units ${said} in the map than the sheet's (${U(s.y0).toFixed(0)}) on ${pc(c[kind])} % of it`, at);
    }
    if (c.stands && !c.walked) fault("reach", `${s.rule}: not reached: the walk test on the map does not get a standing player there on foot from the places to start`, at);
    if (c.clip) notes.push(`${s.rule}: ${c.clip} samples are under the export's own CLIP (a model's box, a window, a boulder): not compared`);
    if (c.edge) notes.push(`${s.rule}: ${c.edge} samples within ${fmt(U(band))} units of a wall or a piece differ (the forge stands a player at the box's edge, the map's wall face is ${fmt(GOLDSRC.wall / 2)} units in; and a box body stands on a riser's top where the forge's foot is at its foot)`);
  }

  // ── doors: a standing player through each, and its size in the map ──
  for (const p of plan.doors) {
    if (!passable(p) || p.axis === "y") { if (p.axis === "y" && !p.error) notes.push(`${p.rule}: a trapdoor: not compared (its ladder is a func_ladder)`); continue; }
    const across = p.axis === "x" ? [1, 0] : [0, -1], along = p.axis === "x" ? [0, -1] : [1, 0];
    const [X, Y, Z] = toMap(p.x, p.y, p.z), at = { x: p.x, y: p.y + 1, z: p.z }, off = GOLDSRC.wall / 2 + GOLDSRC.player.width / 2 + 4;
    // walked across in steps of 4 units, from before the wall to past it, stepping up and dropping as a player does
    let floor = Z, stuck = null;
    for (let d = -off; d <= off && stuck === null; d += 4) {
      const r = fitsAt(X + across[0] * d, Y + across[1] * d, floor);
      if (!r.fits) stuck = d; else if (r.floor !== null) floor = r.floor;
    }
    if (stuck !== null) fault("door", `${p.rule} (${p.a} to ${p.b}): a standing player does not pass: its box meets solid ${stuck ? `${Math.abs(stuck)} units ${stuck < 0 ? "before" : "past"} the wall's middle` : "in the doorway"}`, at);
    // its height: the solid over and under the doorway's middle; its width: along the wall at half a player's height
    const lift = Z + Math.min(U(p.height), GOLDSRC.player.height) / 2, stretches = space.blocked(X, Y, BODIES.point);
    const sill = Math.max(-Infinity, ...stretches.filter((s) => s[1] <= Z + GOLDSRC.player.step && s[1] >= Z - GOLDSRC.player.height).map((s) => s[1])), head = Math.min(Infinity, ...stretches.filter((s) => s[0] > sill + 1).map((s) => s[0]));
    const side = (dir) => { let d = 0; while (d < U(p.width) / 2 + 64 && !solidAt(X + along[0] * dir * (d + 1), Y + along[1] * dir * (d + 1), lift)) d++; return d; };
    const width = solidAt(X, Y, lift) ? 0 : side(1) + side(-1) + 1, height = Number.isFinite(head) && Number.isFinite(sill) ? head - sill : Infinity;
    if (Math.abs(width - U(p.width)) > SLACK * 2) (width < GOLDSRC.door.width ? fault : (_, t) => notes.push(t))("door", `${p.rule}: ${fmt(width)} units wide in the map, ${fmt(U(p.width))} in the sheet`, at);
    if (Number.isFinite(height) && Math.abs(height - U(p.height)) > SLACK * 2) (height < GOLDSRC.door.height ? fault : (_, t) => notes.push(t))("door", `${p.rule}: ${fmt(height)} units high in the map, ${fmt(U(p.height))} in the sheet`, at);
    if (Number.isFinite(sill) && Math.abs(sill - Z) > SLACK) (Math.abs(sill - Z) > GOLDSRC.player.step ? fault : (_, t) => notes.push(t))("door", `${p.rule}: its sill is at ${fmt(sill)} in the map, ${fmt(Z)} in the sheet (something stands in the doorway: a tread, a slab)`, at);
  }

  // ── entities: those the export writes, and the sheet's own things at their places ──
  const found = entitiesOf(map), taken = new Set();
  const nearest = (classname, point, keys = {}) => {
    let best = null, d = Infinity;
    for (const e of found) {
      if (taken.has(e) || e.classname !== classname || Object.entries(keys).some(([key, v]) => String(e.keys[key] ?? "") !== String(v))) continue;
      const dd = point && e.origin ? Math.hypot(...point.map((v, i) => v - e.origin[i])) : 0;
      if (dd < d) { d = dd; best = e; }
    }
    return best ? { e: best, d } : null;
  };
  const wanted = exported.entities;
  for (const e of wanted) {
    const origin = e.origin ? String(e.origin).split(/\s+/).map(Number) : null, keys = e.targetname ? { targetname: e.targetname } : {};
    const hit = nearest(e.classname, origin, keys), name = `${e.classname}${e.targetname ? ` ${e.targetname}` : ""}${origin ? ` at ${origin.join(" ")}` : ""}`;
    const at = origin ? toForge(origin) : null;
    if (!hit || (origin && hit.d > FAR)) { if (e.classname !== "func_detail") fault("entity", `${name}: missing from the map`, at); continue; }
    taken.add(hit.e);
    if (origin && hit.d > MOVED) fault("entity", `${name}: moved ${fmt(hit.d)} units in the map (to ${hit.e.origin.join(" ")})`, at);
  }
  // the sheet's things at the sheet's places (the export could move them all alike): across, not up (each is lifted)
  const things = [
    ...(plan.figures ?? []).filter((f) => f.faction === "player").map((f) => ["the player's figure", f, (e) => e.classname === "info_player_start"]),
    ...plan.enemies.map((e, i) => [`enemies[${i}] (${e.room})`, e, (x) => "msscript_monster" in x.keys || /^monster_/.test(x.classname)]),
    ...plan.loot.map((b, i) => [`loot[${i}] (${b.room})`, b, (x) => "msscript_item" in x.keys]),
    ...(plan.lights ?? []).map((l, i) => [`lights[${i}] (${l.rule ?? l.room ?? ""})`, l, (x) => x.classname === "light"]),
  ];
  for (const [what, t, is] of things) {
    const [X, Y] = toMap(t.x, t.y ?? 0, t.z), d = Math.min(Infinity, ...found.filter((e) => e.origin && is(e)).map((e) => Math.hypot(e.origin[0] - X, e.origin[1] - Y)));
    if (d > MOVED) fault("entity", `${what}: ${Number.isFinite(d) ? `the nearest in the map is ${fmt(d)} units from the sheet's place` : "not in the map"} (${fmt(X)} ${fmt(Y)})`, { x: t.x, y: (t.y ?? 0) + 1, z: t.z });
  }
  // spots: the point in solid, or a standing body that does not fit on the floor under it, or not reached
  for (const e of found) {
    if (!e.origin || !(SPOTS.test(e.classname) || "msscript_monster" in e.keys || "msscript_item" in e.keys)) continue;
    const [x, y, z] = e.origin, name = `${e.classname}${e.keys.targetname ? ` ${e.keys.targetname}` : ""} at ${e.origin.join(" ")}`, at = toForge(e.origin);
    if (solidAt(x, y, z)) { fault("entity", `${name}: stands in solid`, at); continue; }
    const under = restOf(space, [x, y, z - (/^info_player_/.test(e.classname) ? 36 : 0)], BODIES.point);
    if (under.floor === null) { fault("entity", `${name}: nothing under it`, at); continue; }
    const body = "msscript_item" in e.keys || /checkpoint|chest|charselect/.test(e.classname) ? null : BODIES.standing;
    // a player's box stands where its origin puts it (36 under it), so on a slope it may stand over the floor under its middle
    const feet = /^info_player_/.test(e.classname) ? Math.max(z - 36, under.floor + 1) : under.floor + 1;
    if (body && !restOf(space, [x, y, feet], body).fits) fault("entity", `${name}: a standing body does not fit on the floor under it (${fmt(under.floor)})`, at);
    else if (!reach.on(x, y, under.floor + SLACK).walked && !/^info_player_|charselect/.test(e.classname)) fault("reach", `${name}: not reached on foot from the places to start`, at);
  }
  for (const s of reach.stuck ?? []) if (!faults.some((f) => f.includes(` at ${s.origin.join(" ")}`))) fault("entity", `${s.classname} at ${s.origin.join(" ")}: the walk test finds it in solid`, toForge(s.origin));

  // ── a leak: the void outside the world is open, not solid (a compiled map), or the compiler left its .pts ──
  if (compiled) {
    const { mins, maxs } = map.models[0], out = [mins.map((v) => v - 32), maxs.map((v) => v + 32)];
    const open = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [out[n & 1][0], out[(n >> 1) & 1][1], out[(n >> 2) & 1][2]]).filter((p) => contentsAt(map, p) !== CONTENTS.SOLID);
    const pts = file ? file.replace(/\.bsp$/i, ".pts") : null;
    if (open.length || (pts && existsSync(pts) && statSync(pts).mtimeMs >= statSync(file).mtimeMs - 60000)) fault("leak", `the map leaked: ${open.length ? `the void outside it is open (${open.length} of its 8 corners)` : `the compiler left ${pts}`}`, null);
  } else notes.push("a .map: not compiled, no leak looked for (compare the .bsp for that)");
  notes.push(`the walk test: ${reach.facts?.[0] ?? `${reach.starts.length} places to start`}`);
  const warnings = [], want = plan.goldsrc?.targets;
  if (want) {
    const m = measure(map, { reach, off, places: true }), narrow = (m.cells ?? []).map((c) => c.width).filter((v) => v < m.width.bands[0].to).sort((a, b) => a - b);
    const got = { width: m.width.median, corridor_width: narrow[narrow.length >> 1] ?? null, headroom: m.headroom.median, corridor_headroom: m.headroom.corridors.median, sight: m.sight.median, corridors: Math.round(m.width.bands[0].share * 100) };
    for (const [key, [lo, hi]] of Object.entries(want)) {
      if (!(key in got)) { warnings.push(`goldsrc.targets.${key}: not a measure (${Object.keys(got).join(", ")})`); continue; }
      notes.push(`style: ${key} ${got[key] ?? "none"} (target ${lo} to ${hi})`);
      if (got[key] === null || got[key] < lo || got[key] > hi) warnings.push(`style: ${key} is ${got[key] ?? "not measured"}, outside the target ${lo} to ${hi}`);
    }
  }
  return { ok: faults.length === 0, faults, notes, warnings, marks, samples, counts };
}

/** The value most often in a list. */
function mode(list) {
  const n = new Map();
  for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const option = (key, d) => { const i = argv.indexOf(key); return i >= 0 ? argv.splice(i, 2)[1] : d; };
  const games = [];
  for (let i = argv.indexOf("--game"); i >= 0; i = argv.indexOf("--game")) games.push(argv.splice(i, 2)[1]);
  const seed = Number(option("--seed", 1)), marksOut = option("--marks", null), json = argv.includes("--json");
  const [sheet, file] = argv.filter((a) => !a.startsWith("--"));
  if (!sheet || !file) { console.error("node packs/forge/compare.mjs <sheet> <place.bsp|place.map> [--seed N] [--json] [--marks out.json]"); process.exit(2); }
  const r = compare(forge(loadSheet(sheet), seed), readPlace(file), { file, made: games.length ? { modelBox: gameFiles(games).modelBox } : {} });
  if (marksOut) writeFileSync(marksOut, JSON.stringify({ marks: r.marks, samples: r.samples }));
  if (json) console.log(JSON.stringify(r, null, 1));
  else { for (const f of r.faults) console.log(`FAULT ${f}`); for (const n of r.notes) console.log(`NOTE  ${n}`); for (const w of r.warnings) console.log(`WARN  ${w}`); }
  if (!json) console.log(r.ok ? `PASS: ${file} is the sheet's place: rooms, doors, entities and the walk agree` : `FAIL: ${file}: ${r.faults.length} faults against the sheet`);
  process.exit(r.ok ? 0 : 1);
}
