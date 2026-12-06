// A forged plan as a GoldSrc map: every convex solid of the forge a brush, written by the kit's source.mjs in Valve 220.
//   const { map, facts, warnings } = planToMap(plan, { materials, wads, props, detail })
//   writeFileSync("place.map", writeMap(map))
//
// WHAT IS MADE, as the viewer draws it (viewer/scene.js), so the map is the place that was checked:
//   rooms     a floor slab under each room (down to the ceiling of a room just below), the four walls on its box's edges
//             (`wall` thick, half on each side; a wall two rooms share is made once), cut by its doors and by the
//             openings its shapes make, and a ceiling slab unless the room is open to the sky, has a real roof, or is
//             covered by the rooms above it. A cloister's ceiling is its four galleries.
//   doors     an open gap; a walled-up or fallen-in door ("walled_up", "collapsed") is filled with the wall; a window is
//             filled with CLIP (seen through, not passed); a secret door is a func_door of the wall's texture that opens
//             when used; a trapdoor is a hole in the floor above with a func_ladder under it.
//   pieces    every shape's convex solid (box, prism, profile, hull of points) as one brush; the openings ("opening")
//             are no brush, they cut the walls. In one func_detail unless `detail: false`: they seal nothing. The
//             boulders of a rock wall (shape "rocks") get CLIP over them, so they are not climbed.
//   props     their boxes, turned by their `turn`, in a func_detail (`props: false` leaves them out).
//   the sky   a hollow box of sky round everything: the map cannot leak, and an open room sees the sky. An outdoor
//             room's edges that no other room closes are walls of CLIP up to the sky, so a player stays in.
//             With `goldsrc.sky_box: false` the map is sealed by its own rooms instead: an outdoor room's edges are
//             walls of its material (rock walls round a canyon) and a room open to the sky gets a lid of sky; no
//             box round all, so the compile seals only what is played.
//   gates     a door of type "gate" is a func_door that the strike shuts and opens: Toggle (32), and Starts Open (1)
//             with `starts_open`, moving up, named by the door's `name` (its texture: the table's "*gate"). With
//             `opened_by` a game_counter of that name opens it once fired `need` times (2: a two-button door).
// ENTITIES: info_player_deathmatch (`goldsrc.starts`, 4 unless told) and one info_player_start round the player's
// figure of the sheet (or the entrance room's middle), info_ms_charselect there, info_ms_checkpoint for each of
// `goldsrc.checkpoints` (`radius`; `heading`, or `toward` a room or a door, the respawn's yaw; `when`, `target`), an info_target with msscript_monster for each enemy of the plan (the script from
// `goldsrc.monsters[fight]`, or `["*"]`), one with msscript_item for each loot spot (`goldsrc.loot`), a `light` for
// each of the plan's lights, and a light_environment when a room is open to the sky (`goldsrc.sun`: color, brightness,
// pitch, yaw).
// THE STRIKE (the msscript plugin's entities, all optional): `goldsrc.arenas` a func_ms_arena each (a trigger box of
// the room less `inset`; name, doors, exits, target, wave_gap, message), `goldsrc.waves` an info_ms_wave each (arena,
// wave, monster, count, x, z, spread, delay, heading), `goldsrc.bosses` an info_ms_boss each (room, name, monster,
// title, x, z, radius, height, doors, exits, target, health, final, heading) and with `chest` its
// info_ms_strike_chest; arenas and bosses also take `when`. The block's x and z are the sheet's (units on a units sheet).
// WIRING: `goldsrc.triggers` a trigger_once (`once: false`: trigger_multiple) each, the box of its `room` less `inset`
// or its own `box` [x0, z0, x1, z1] (`height`); `goldsrc.buttons` a func_button each on a wall (room, side, at, y,
// size); both with `name`, `target`, `master` (`locked_by` for a button), `delay`, `wait`. `goldsrc.spawns`, `placed`,
// `objectives`, `holds`, `caches`: an info_ms_spawn, info_ms_monster, info_ms_objective, info_ms_hold, info_ms_cache
// each at `x`, `z` (or its room's middle), `name` its targetname, every other key as the sheet gives it (a list joined
// with commas). A target, master, killtarget or until that names no entity of the map is a warning.
// MODELS: `goldsrc.models` a static model each (`goldsrc.model_class`, ts_model unless told; model, x, z, lift,
// heading), with `clip` [x0, z0, x1, z1, height] round its spot: CLIP over the model's box, which does not collide.
// LIMITS (goldsrc.mjs LIMITS, measured): a brush past +-8000 units or 3000 entities or more are errors, not warnings.
//
// Axes: the forge's (x east, y up, z south, metres) are the map's (x, -y... ) as x = X, y = -Z, z = Y, times the
// scale (goldsrc.mjs), rounded to whole units. Yaw: the forge's `heading` (0 north, 90 east) is the map's 90 - heading.
import { box, solid, pointEntity, brushEntity, light, playerStart, csgFaults, shapeOf } from "../../make/maps/source.mjs";
import { roomMaterial, pieceMaterial } from "./materials.mjs";
import { pieceBox } from "./shapes.mjs";
import { passable } from "./use.mjs";
import { GOLDSRC, SCALE, TS_MATERIALS, LIMITS } from "./goldsrc.mjs";
import { wallFit, floorFit, boxFit } from "./fit.mjs";
import { groundAt } from "./shapes-outdoor.mjs";

/** A ceiling or a floor counts as covered by rooms that start this close over it (m): the forge's own (viewer/scene.js). */
const SLAB = 0.31;
/** Units round the whole map to the sky box, and the sky box's thickness. */
const SKY_MARGIN = 64, SKY_THICK = 16;
/** A brush thinner than this (units) along any axis is left out, and said. */
const THINNEST = 1;
/** Light: units of `_light` brightness for each unit of the forge's `energy` (a torch, 2.4, gives 240). */
const BRIGHTNESS = 100;

/** The corners of the hull of points (map units): each point once, those inside the hull left out (a rough piece's
 *  points need not all be corners: source.mjs's solid takes corners only). */
function corners(points) {
  const ps = [...new Map(points.map((p) => [p.join(), p])).values()], on = new Set();
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) for (let k = j + 1; k < ps.length; k++) {
    const [a, b, c] = [ps[i], ps[j], ps[k]], u = b.map((v, n) => v - a[n]), v = c.map((w, n) => w - a[n]);
    const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], len = Math.hypot(...nrm);
    if (len < 1e-6) continue;
    const side = ps.map((p) => (nrm[0] * (p[0] - a[0]) + nrm[1] * (p[1] - a[1]) + nrm[2] * (p[2] - a[2])) / len);
    if (Math.min(...side) < -1e-6 && Math.max(...side) > 1e-6) continue;
    ps.forEach((p, n) => { if (Math.abs(side[n]) <= 1e-6) on.add(p); });
  }
  return ps.filter((p) => on.has(p));
}
/** Wall rectangles along a side: subtract b from r ({ a0, a1, y0, y1 }). */
function subtract(r, b) {
  if (b.a1 <= r.a0 || b.a0 >= r.a1 || b.y1 <= r.y0 || b.y0 >= r.y1) return [r];
  const out = [];
  if (b.a0 > r.a0) out.push({ a0: r.a0, a1: b.a0, y0: r.y0, y1: r.y1 });
  if (b.a1 < r.a1) out.push({ a0: b.a1, a1: r.a1, y0: r.y0, y1: r.y1 });
  const a0 = Math.max(r.a0, b.a0), a1 = Math.min(r.a1, b.a1);
  if (b.y0 > r.y0) out.push({ a0, a1, y0: r.y0, y1: b.y0 });
  if (b.y1 < r.y1) out.push({ a0, a1, y0: b.y1, y1: r.y1 });
  return out;
}
const subtractAll = (rs, bs) => bs.reduce((acc, b) => acc.flatMap((r) => subtract(r, b)), rs);

/** The highest ceiling of a room under room s, within SLAB under its floor, or null. */
function ceilingBelow(s, rooms) {
  const [x0, z0, x1, z1] = s.box;
  const under = rooms.filter((o) => o.id !== s.id && o.box[0] < x1 && o.box[2] > x0 && o.box[1] < z1 && o.box[3] > z0)
    .map((o) => o.y0 + o.height).filter((t) => t <= s.y0 + 1e-6 && s.y0 - t < SLAB);
  return under.length ? Math.min(...under) : null;
}
/** Do the rooms that start on s's ceiling cover all of its plan? (Then the floor above is its ceiling.) */
function coveredAbove(s, rooms) {
  const top = s.y0 + s.height, over = rooms.filter((o) => o.id !== s.id && Math.abs((o.y0 ?? 0) - top) < SLAB);
  if (!over.length) return false;
  const [x0, z0, x1, z1] = s.box, inside = (o, x, z) => x > o.box[0] && x < o.box[2] && z > o.box[1] && z < o.box[3];
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) if (!over.some((o) => inside(o, x, z))) return false;
  return true;
}
/** The keys of o named, as the sheet gives them (a list joined with commas): what the game's entity reads verbatim. */
const pick = (o, names) => Object.fromEntries(names.filter((n) => o[n] !== undefined && o[n] !== null).map((n) => [n, Array.isArray(o[n]) ? o[n].join(",") : o[n]]));
/** An opening of a shape (a window bay, a breach) as a door, so the wall is cut alike (viewer/scene.js). */
function openingAsDoor(p) {
  const thinX = p.x1 - p.x0 < p.z1 - p.z0;
  return { axis: thinX ? "x" : "z", x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2, width: thinX ? p.z1 - p.z0 : p.x1 - p.x0, y: p.y0, height: p.y1 - p.y0, type: "open", opening: true };
}

/**
 * The plan as `{ map, facts, warnings, errors }`: `map` as source.mjs's writeMap takes it ({ worldspawn, brushes,
 * entities }); `errors` the limits it breaks (LIMITS): such a map is not to be compiled.
 *   materials  the forge's materials as `{ name, wad }` (goldsrc.mjs TS_MATERIALS unless told; the sheet's
 *              `goldsrc.materials` changes lines of it)
 *   wads       the .wad files' paths for worldspawn's wad key, by file name: `{ "specialists.wad": "C:/.../specialists.wad" }`
 *   props      false leaves the props' boxes out; detail false puts the pieces in the world
 *   sizes      the textures' sizes in texels by name, lower case ({ crete28: [256, 256] }, from the .wad files): with
 *              them every wall, floor, ceiling and block is fitted (fit.mjs); without, textures are world-aligned
 *   modelBox   (model) => { min, max } of a static model in its own units, for `clip: "auto"` (null: not known)
 */
export function planToMap(plan, { materials = TS_MATERIALS, wads = {}, props = true, detail = true, sizes = {}, modelBox = () => null } = {}) {
  const g = plan.goldsrc ?? {}, scale = plan.profile?.scale ?? SCALE;
  const table = { ...materials, ...(g.materials ?? {}) };
  const warnings = [], facts = [], errors = [], used = new Set(), sealed = g.sky_box === false;
  const U = (v) => Math.round(v * scale) + 0;
  const point = ([x, y, z]) => [U(x), -U(z), U(y)];
  const tex = (mat, align) => {
    const t = table[mat] ?? table.ashlar;
    if (!table[mat]) warnings.push(`material ${mat} has no texture in the table: ${t.name} is used`);
    used.add(t.wad);
    return align || t.scale ? { name: t.name, ...(align ? { align } : {}), ...(t.scale ? { scale: t.scale } : {}) } : t.name;
  };
  const W = (plan.profile?.wall ?? GOLDSRC.wall / SCALE), SLAB = GOLDSRC.slab / scale;
  const world = [], detailBrushes = [], entities = [];
  /** A box in the forge's metres as a brush (null, and said, when it is thinner than THINNEST). `texture` may be a
   *  function of the box's map corners (a fit); `bevel` in metres chamfers its edges where the box allows it. */
  const boxOf = (b, texture, what, { bevel = 0 } = {}) => {
    const min = [U(b.x0), -U(b.z1), U(b.y0)], max = [U(b.x1), -U(b.z0), U(b.y1)];
    if (max.some((v, k) => v - min[k] < THINNEST)) { if (what) facts.push(`${what}: thinner than a unit once rounded, left out`); return null; }
    const cut = Math.min(Math.round(bevel * scale), Math.floor(Math.min(...max.map((v, k) => v - min[k])) * 0.45));
    return box(min, max, typeof texture === "function" ? texture(min, max) : texture, cut >= 1 ? { bevel: cut } : {});
  };
  // ── fitted textures (fit.mjs): known when the texture's size is ──
  const lineOf = (mat) => { tex(mat); return table[mat] ?? table.ashlar; };
  const sizeOf = (t) => t.size ?? sizes[String(t.name).toLowerCase()] ?? null;
  /** A room's inner corners along a wall's axis in the map (x for a wall looking along y, y for one along x). */
  const alongOf = (R, axis) => (axis === "z" ? [U(R.box[0] + W / 2), U(R.box[2] - W / 2)] : [-U(R.box[3] - W / 2), -U(R.box[1] + W / 2)]);
  const bandsOf = (R) => [].concat(R?.trim ?? []).map((t) => ({ mat: t.mat, y0: R.y0 + (t.y ?? 0), y1: R.y0 + (t.y ?? 0) + (t.height ?? 0.6) }));
  /** What a room's wall wears from ya to yb (metres): its band there, fitted one tile high, or its wall, from its floor. */
  const wallWear = (R, axis, ya, yb) => {
    const band = bandsOf(R).find((t) => ya >= t.y0 - 1e-6 && yb <= t.y1 + 1e-6), mat = band?.mat ?? roomMaterial(R, "wall"), t = lineOf(mat), size = sizeOf(t);
    if (!size) return tex(mat);
    const along = alongOf(R, axis);
    return wallFit(t, size, { a0: along[0], a1: along[1], z0: U(band ? band.y0 : R.y0), z1: U(band ? band.y1 : R.y0 + R.height), band: Boolean(band) });
  };
  const flatWear = (R, part, ceiling = false) => {
    const t = lineOf(roomMaterial(R, part)), size = sizeOf(t), plain = tex(roomMaterial(R, part));
    if (!size) return plain;
    const [x0, x1] = alongOf(R, "z"), [y0, y1] = alongOf(R, "x"), fit = floorFit(t, size, { x0, x1, y0, y1 });
    return ceiling ? { bottom: fit, sides: plain, top: plain } : { top: fit, sides: plain, bottom: plain };
  };
  const groundWear = (R, mat) => {
    const t = lineOf(mat), size = sizeOf(t), [x0, x1] = alongOf(R, "z"), [y0, y1] = alongOf(R, "x");
    return { ...(size ? floorFit(t, size, { x0, x1, y0, y1 }) : { name: t.name, ...(t.scale ? { scale: t.scale } : {}) }), align: "world" };
  };
  const pieceWear = (mat) => (min, max) => { const t = lineOf(mat), size = sizeOf(t); return size ? boxFit(t, size, min, max, { whole: t.fit === "whole" }) : tex(mat); };
  // a rough solid's corners rounded to units can leave a face a hair thick, or an edge shorter than a unit or two, that
  // the compiler refuses ("Illegal Brush", csgFaults, though the kit's own reading takes it): it is tried again on a grid
  // of 2, 4, then 8 units, and left out, and said, only if that fails too
  const solidOf = (points, texture, what) => {
    let said = null;
    for (const grid of [1, 2, 4, 8]) {
      try {
        const b = solid(corners(points.map(point).map((p) => p.map((v) => Math.round(v / grid) * grid))), texture), refused = csgFaults(b);
        const sliver = shapeOf(b).faces.find((f) => f.polygon.some((q, i) => Math.hypot(...q.map((v, k) => v - f.polygon[(i + 1) % f.polygon.length][k])) < 2));
        if (!refused.open.length && !refused.outside.length && !sliver) return b;
        said = refused.open[0] ?? refused.outside[0] ?? "an edge under 2 units";
      } catch (e) { said = String(e.message).slice(0, 120); }
    }
    warnings.push(`${what}: not a brush once rounded to units (${said}), left out`);
    return null;
  };

  // ── rooms: walls, floors, ceilings ──
  const rooms = plan.rooms, byId = new Map(rooms.map((s) => [s.id, s]));
  const openings = (plan.pieces ?? []).filter((p) => p.opening).map(openingAsDoor);
  const gapsOf = [...plan.doors.filter((p) => !p.error && p.axis !== "y"), ...openings];
  const roofed = new Set((plan.pieces ?? []).filter((p) => p.shape === "roof" || p.shape === "cone").map((p) => p.room));
  const drawn = [], clipWalls = [];
  const order = [...rooms].sort((a, b) => (a.type === "outdoor") - (b.type === "outdoor"));
  /** The brushes of one stretch r of a room's wall: cut at the bands (`trim`) of the rooms on both its sides and, in a
   *  sealed room open to the sky with cliffs on that side and no room beyond, at the cliffs' lowest crest, sky above it
   *  (so their uneven top line shows against the sky). Each face wears its own room's fit; the face outside, the fit of
   *  the room beyond (or its own room's). */
  const INNER = { n: "south", s: "north", w: "east", e: "west" }, OUTER = { n: "north", s: "south", w: "west", e: "east" };
  const wallBrushes = (s, L, r, b) => {
    const probe = L.c + (L.name === "n" || L.name === "w" ? -1 : 1) * W, along = (r.a0 + r.a1) / 2, [px, pz] = L.axis === "z" ? [along, probe] : [probe, along];
    const across = (y) => rooms.find((o) => o.id !== s.id && px > o.box[0] && px < o.box[2] && pz > o.box[1] && pz < o.box[3] && y >= o.y0 - 1e-6 && y <= o.y0 + o.height + 1e-6) ?? null;
    const cuts = new Set([r.y0, r.y1]), beyond = across((r.y0 + r.y1) / 2);
    for (const R of [s, beyond]) for (const t of bandsOf(R)) for (const y of [t.y0, t.y1]) if (y > r.y0 && y < r.y1) cuts.add(y);
    const crests = s.sky && sealed && !beyond ? (plan.pieces ?? []).filter((p) => p.room === s.id && p.side === L.name && p.crest !== undefined).map((p) => p.crest) : [];
    // no cliffs on that side: over the roof of a covered room standing against it, sky too (a building against the sky)
    const roofs = s.sky && sealed && !beyond && !crests.length ? rooms.filter((o) => !o.sky && o.id !== s.id && Math.abs((L.axis === "z" ? (L.name === "n" ? o.box[3] : o.box[1]) : (L.name === "w" ? o.box[2] : o.box[0])) - L.c) < 0.05
      && (L.axis === "z" ? o.box[0] < r.a1 && o.box[2] > r.a0 : o.box[1] < r.a1 && o.box[3] > r.a0)).map((o) => o.y0 + o.height) : [];
    const rim = crests.length ? Math.min(...crests) - 0.1 : roofs.length && r.y0 >= Math.max(...roofs) - 1e-6 ? r.y0 : null;
    if (rim !== null && rim > r.y0 && rim < r.y1) cuts.add(rim);
    const ys = [...cuts].sort((a, c) => a - c), made = [], plain = tex(roomMaterial(s, "wall"));
    for (let i = 0; i + 1 < ys.length; i++) {
      const ya = ys[i], yb = ys[i + 1], piece = { ...b, y0: ya, y1: yb };
      if (rim !== null && ya >= rim - 1e-6) { made.push(boxOf(piece, tex("*sky"), `the sky over the cliffs of ${s.rule}`)); continue; }
      // the face outside wears the room beyond, but a covered room's face to an open one keeps its own: a building's front
      const o = across((ya + yb) / 2), inner = wallWear(s, L.axis, ya, yb), outer = o && !(o.sky && !s.sky) ? wallWear(o, L.axis, ya, yb) : inner;
      made.push(boxOf(piece, { [INNER[L.name]]: inner, [OUTER[L.name]]: outer, sides: plain, top: plain, bottom: plain }, `the wall of ${s.rule}`));
    }
    return made;
  };
  for (const s of order) {
    const [x0, z0, x1, z1] = s.box, outdoor = s.type === "outdoor", round = s.floorplan === "round";
    const sides = [{ name: "n", axis: "z", c: z0, a0: x0, a1: x1 }, { name: "s", axis: "z", c: z1, a0: x0, a1: x1 }, { name: "w", axis: "x", c: x0, a0: z0, a1: z1 }, { name: "e", axis: "x", c: x1, a0: z0, a1: z1 }];
    for (const L of sides) {
      const rect = { a0: L.a0 - W / 2, a1: L.a1 + W / 2, y0: s.y0, y1: s.y0 + s.height };
      if (round) { drawn.push({ ...rect, axis: L.axis, c: L.c }); continue; } // its wall is pieces (shapes-round.mjs)
      const gaps = gapsOf.filter((p) => p.axis === L.axis && Math.abs((L.axis === "x" ? p.x : p.z) - L.c) < 0.05 && (L.axis === "x" ? p.z : p.x) > L.a0 - 0.01 && (L.axis === "x" ? p.z : p.x) < L.a1 + 0.01)
        .map((p) => { const m = L.axis === "x" ? p.z : p.x; return { a0: m - p.width / 2, a1: m + p.width / 2, y0: p.y, y1: p.y + p.height }; });
      let rs = subtractAll([rect], gaps);
      rs = subtractAll(rs, drawn.filter((r) => r.axis === L.axis && Math.abs(r.c - L.c) < 0.05));
      for (const r of rs) {
        const b = L.axis === "z" ? { x0: r.a0, x1: r.a1, z0: L.c - W / 2, z1: L.c + W / 2, y0: r.y0, y1: r.y1 } : { x0: L.c - W / 2, x1: L.c + W / 2, z0: r.a0, z1: r.a1, y0: r.y0, y1: r.y1 };
        if (outdoor && !sealed) clipWalls.push(b); // an outdoor room's own edge: CLIP to the sky (below)
        else world.push(...wallBrushes(s, L, r, b));
      }
      drawn.push(...rs.map((r) => ({ ...r, axis: L.axis, c: L.c })));
    }
    // the floor: down to the ceiling of a room just under it, with a hole for each trapdoor up into this room
    const below = ceilingBelow(s, rooms), thick = below === null ? SLAB : Math.max(SLAB, s.y0 - below);
    const floor = [{ x0: x0 - W / 2, x1: x1 + W / 2, z0: z0 - W / 2, z1: z1 + W / 2 }];
    let pieces = floor;
    for (const t of plan.doors.filter((p) => !p.error && p.axis === "y" && p.upper === s.id)) {
      const hole = { x0: t.x - t.width / 2, x1: t.x + t.width / 2, z0: t.z - t.length / 2, z1: t.z + t.length / 2 };
      pieces = pieces.flatMap((f) => {
        if (hole.x0 >= f.x1 || hole.x1 <= f.x0 || hole.z0 >= f.z1 || hole.z1 <= f.z0) return [f];
        return [{ ...f, x1: hole.x0 }, { ...f, x0: hole.x1 }, { x0: Math.max(f.x0, hole.x0), x1: Math.min(f.x1, hole.x1), z0: f.z0, z1: hole.z0 }, { x0: Math.max(f.x0, hole.x0), x1: Math.min(f.x1, hole.x1), z0: hole.z1, z1: f.z1 }].filter((q) => q.x1 - q.x0 > 1e-3 && q.z1 - q.z0 > 1e-3);
      });
    }
    const floorTex = flatWear(s, s.type === "cloister" ? "courtyard" : "floor");
    for (const f of pieces) world.push(boxOf({ ...f, y0: s.y0 - thick, y1: s.y0 }, floorTex, `the floor of ${s.rule}`));
    // the ceiling
    const ceiling = (!s.sky || s.type === "cloister") && (!roofed.has(s.id) || s.type === "cloister" || round) && !coveredAbove(s, rooms);
    if (ceiling) {
      const top = s.y0 + s.height, q = s.gallery, ctex = flatWear(s, "ceiling", true);
      const parts = s.type === "cloister"
        ? [{ x0, x1, z0, z1: z0 + q }, { x0, x1, z0: z1 - q, z1 }, { x0, x1: x0 + q, z0: z0 + q, z1: z1 - q }, { x0: x1 - q, x1, z0: z0 + q, z1: z1 - q }]
        : [{ x0, x1, z0, z1 }]; // to the walls' middles: its ends hide in them, not on a taller neighbour's wall face
      for (const c of parts) world.push(boxOf({ ...c, y0: top, y1: top + SLAB }, ctex, `the ceiling of ${s.rule}`));
    }
    // sealed: a room open to the sky gets its lid of sky (a cloister over its court only)
    if (sealed && s.sky) {
      const top = s.y0 + s.height, q = s.type === "cloister" ? s.gallery : -W / 2;
      world.push(boxOf({ x0: x0 + q, x1: x1 - q, z0: z0 + q, z1: z1 - q, y0: top, y1: top + SLAB }, tex("*sky"), `the sky over ${s.rule}`));
    }
  }

  // ── doors that are not a plain gap ──
  for (const p of plan.doors.filter((d) => !d.error)) {
    const sideRoom = byId.get(p.a)?.type === "outdoor" ? byId.get(p.b) : byId.get(p.a);
    const across = p.axis === "x" ? { x0: p.x - W / 2, x1: p.x + W / 2, z0: p.z - p.width / 2, z1: p.z + p.width / 2 } : { x0: p.x - p.width / 2, x1: p.x + p.width / 2, z0: p.z - W / 2, z1: p.z + W / 2 };
    const gap = { ...across, y0: p.y, y1: p.y + p.height };
    if (p.axis === "y") {
      // a trapdoor: a ladder up the side of the hole, from the floor below to the floor above
      const lo = byId.get(p.lower);
      const lad = { x0: p.x - p.width / 2 + 0.05, x1: p.x + p.width / 2 - 0.05, z0: p.z + p.length / 2 - 0.1, z1: p.z + p.length / 2, y0: lo.y0, y1: p.y };
      const b = boxOf(lad, tex("boards"), `the ladder of ${p.rule}`);
      if (b) entities.push(brushEntity("func_ladder", [b], {}));
      continue;
    }
    if (p.type === "window") { world.push(boxOf(gap, tex("*clip"), `the window ${p.rule}`)); continue; }
    if (!passable(p)) { world.push(boxOf(gap, tex(roomMaterial(sideRoom, "wall")), `the closed door ${p.rule}`)); continue; }
    if (p.type === "gate") {
      // Toggle (32): the strike's trigger shuts and opens it; Starts Open (1): it spawns raised
      const b = boxOf(gap, tex(table["*gate"] ? "*gate" : roomMaterial(sideRoom, "wall")), `the gate ${p.rule}`);
      if (!p.name) warnings.push(`the gate ${p.rule} has no name: the strike cannot shut or open it`);
      if (b) entities.push(brushEntity("func_door", [b], { targetname: p.name ?? p.id, angle: -1, speed: g.gate_speed ?? 160, wait: -1, lip: 8, spawnflags: 32 + (p.starts_open ? 1 : 0) }));
      // opened by a name fired `need` times (buttons, an arena's or an objective's target): a counter that fires once
      if (p.opened_by) entities.push(pointEntity("game_counter", point([p.x, p.y + p.height / 2, p.z]), { targetname: p.opened_by, target: p.name ?? p.id, health: p.need, spawnflags: 1 }));
      continue;
    }
    if (p.type === "secret") {
      const b = boxOf(gap, tex(roomMaterial(sideRoom, "wall")), `the secret door ${p.rule}`);
      // opens when used (spawnflags 256), upwards, and stays open
      if (b) entities.push(brushEntity("func_door", [b], { angle: -1, speed: 60, wait: -1, lip: 4, spawnflags: 256, targetname: p.id }));
    }
  }

  // ── pieces and props ──
  const into = detail ? detailBrushes : world, rockClips = [];
  (plan.pieces ?? []).forEach((p, i) => {
    if (p.opening) return;
    const what = `piece ${i} (${p.rule})`, mat = pieceMaterial(p, byId.get(p.room));
    // the ground wears its room's floor, tiled as the floor is (world-aligned: no seam from one triangle to the next)
    const texture = p.part === "ground" ? groundWear(byId.get(p.room), mat) : tex(mat, "auto");
    let b = null;
    if (p.type === "box") b = boxOf(p, pieceWear(mat), what, { bevel: p.bevel ?? 0 });
    else if (p.type === "prism") b = solidOf(p.pts.flatMap(([x, z]) => [[x, p.y0, z], [x, p.y1, z]]), texture, what);
    else if (p.type === "profile") b = solidOf(p.pts.flatMap(([t, y]) => (p.axis === "x" ? [[p.from, y, t], [p.to, y, t]] : [[t, y, p.from], [t, y, p.to]])), texture, what);
    else if (p.type === "solid") b = solidOf(p.vs, texture, what);
    else warnings.push(`${what}: a piece of kind ${p.type} is not known`);
    if (b) into.push(b);
    // a boulder of a rock wall: CLIP over it, from a step and a half up to its room's top, so a player cannot climb
    // the boulders and drop into a pocket between them that has no way back
    if (p.part === "rock") {
      const q = pieceBox(p), s = byId.get(p.room), from = q.y0 + Math.max(36 / scale, (q.y1 - q.y0) * 0.4);
      if (s && s.y0 + s.height > from) rockClips.push(boxOf({ ...q, y0: from, y1: s.y0 + s.height }, tex("*clip"), null));
    }
  });
  const propBrushes = [];
  if (props) for (const p of plan.props) {
    if (p.h < 0.05) continue; // a trail on the floor, a plank flat on it: nothing to stand on or hit
    const a = (p.turn * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    const corners = [];
    for (const [lx, lz] of [[-p.w / 2, -p.d / 2], [p.w / 2, -p.d / 2], [p.w / 2, p.d / 2], [-p.w / 2, p.d / 2]])
      for (const y of [p.y, p.y + p.h]) corners.push([p.x + lx * c + lz * sn, y, p.z - lx * sn + lz * c]);
    const b = solidOf(corners, tex("boards", "auto"), `prop ${p.type} (${p.rule})`);
    if (b) propBrushes.push(b);
  }

  // ── the sky round everything ──
  const all = [...world, ...detailBrushes, ...propBrushes].filter(Boolean);
  const pts = all.flatMap((b) => b.faces.flatMap((f) => f.points));
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k])) - SKY_MARGIN), hi = [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k])) + SKY_MARGIN);
  const sky = tex("*sky");
  const T = SKY_THICK;
  if (!sealed) world.push(box([lo[0] - T, lo[1] - T, lo[2] - T], [hi[0] + T, hi[1] + T, lo[2]], sky), box([lo[0] - T, lo[1] - T, hi[2]], [hi[0] + T, hi[1] + T, hi[2] + T], sky),
    box([lo[0] - T, lo[1] - T, lo[2]], [lo[0], hi[1] + T, hi[2]], sky), box([hi[0], lo[1] - T, lo[2]], [hi[0] + T, hi[1] + T, hi[2]], sky),
    box([lo[0], lo[1] - T, lo[2]], [hi[0], lo[1], hi[2]], sky), box([lo[0], hi[1], lo[2]], [hi[0], hi[1] + T, hi[2]], sky));
  for (const b of clipWalls) world.push(boxOf({ ...b, y1: hi[2] / scale }, tex("*clip"), null));
  // the clips over the boulders seal nothing: in a func_detail with the pieces
  detailBrushes.push(...rockClips.filter(Boolean));

  // ── entities ──
  const yaw = (heading) => Math.round(90 - (heading ?? 0)) + 0;
  /** A heading (0 north, 90 east) from (x, z) in map units: the block's `heading`, or `toward` a room's middle or a door. */
  const aim = (o, x, z, what) => {
    if (o.heading !== undefined || !o.toward) return o.heading;
    const s = byId.get(o.toward), d = plan.doors.find((p) => p.name === o.toward || p.id === o.toward), t = s ? [(s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2] : d ? [d.x, d.z] : null;
    if (!t) { warnings.push(`${what}: toward ${o.toward} is no room or door`); return 0; }
    return (Math.atan2(U(t[0]) - x, z - U(t[1])) * 180) / Math.PI;
  };
  // a spot in the map ([x, y, z] units) lifted onto the ground (shapes-outdoor.mjs) where a room's floor is raised: the
  // highest ground under a player's box (32 wide) there, so the box stands clear of the slope
  const lifted = ([x, y, z], over = 0) => {
    const half = GOLDSRC.player.width / 2 + 1, gys = [[0, 0], [half, half], [half, -half], [-half, half], [-half, -half]].map(([dx, dy]) => groundAt(plan.pieces ?? [], null, (x + dx) / scale, -(y + dy) / scale)).filter((v) => v !== null);
    return [x, y, gys.length ? Math.max(z, Math.ceil(Math.max(...gys) * scale) + over) : z];
  };
  const start = (plan.figures ?? []).find((f) => f.faction === "player") ?? (() => { const s = byId.get(plan.entrance) ?? rooms[0]; return { x: (s.box[0] + s.box[2]) / 2, y: s.y0, z: (s.box[1] + s.box[3]) / 2, heading: 90 }; })();
  const at = point([start.x, start.y ?? 0, start.z]);
  const ring = [[0, 0], [48, 0], [-48, 0], [0, 48], [0, -48], [48, 48], [-48, -48], [48, -48], [-48, 48]];
  for (let i = 0; i < (g.starts ?? 4); i++) { const [dx, dy] = ring[i % ring.length]; entities.push(playerStart(lifted([at[0] + dx, at[1] + dy, at[2]], 1), yaw(start.heading), "info_player_deathmatch")); }
  const atLifted = lifted(at, 1);
  entities.push(playerStart(atLifted, yaw(start.heading)));
  entities.push(pointEntity("info_ms_charselect", [atLifted[0], atLifted[1], atLifted[2] + 64], { angles: [0, yaw(start.heading), 0] }));
  (g.checkpoints ?? []).forEach((cp, i) => {
    const s = byId.get(cp.room);
    if (!s) { warnings.push(`goldsrc.checkpoints[${i}]: there is no room ${cp.room}`); return; }
    // the sheet's GoldSrc block is in units (a units sheet) or metres (a metric one): x and z as the sheet's
    const k = plan.profile ? 1 : scale, x = cp.x !== undefined ? Math.round(cp.x * k) : U((s.box[0] + s.box[2]) / 2), z = cp.z !== undefined ? Math.round(cp.z * k) : U((s.box[1] + s.box[3]) / 2);
    entities.push(pointEntity("info_ms_checkpoint", lifted([x, -z, U(s.y0) + 36], 36), { angles: [0, yaw(aim(cp, x, z, `goldsrc.checkpoints[${i}]`)), 0], radius: cp.radius ?? 96, targetname: cp.id ?? `cp_${cp.room}`, ...pick(cp, ["when", "target"]) }));
  });
  const monsters = g.monsters ?? {};
  for (const e of plan.enemies) {
    const script = monsters[e.fight] ?? monsters["*"];
    if (!script) { warnings.push(`the enemy in ${e.room} (${e.fight}) has no monster script: give goldsrc.monsters["${e.fight}"] or ["*"]`); continue; }
    const o = lifted(point([e.x, e.y ?? 0, e.z]));
    entities.push(pointEntity("info_target", [o[0], o[1], o[2] + 8], { msscript_monster: script, angles: [0, yaw(e.heading), 0], ...(g.respawn ? { msscript_respawn: g.respawn } : {}) }));
  }
  const loot = typeof g.loot === "string" ? { item: g.loot } : g.loot ?? null;
  for (const b of plan.loot) {
    if (!loot?.item) { warnings.push(`the loot spot in ${b.room} has no item: give goldsrc.loot`); continue; }
    const o = lifted(point([b.x, b.y ?? 0, b.z]));
    entities.push(pointEntity("info_target", [o[0], o[1], o[2] + 4], { msscript_item: loot.item, msscript_count: loot.count ?? 1, ...(loot.respawn ? { msscript_respawn: loot.respawn } : {}) }));
  }
  for (const l of plan.lights ?? []) {
    const colour = (l.color ?? [1, 1, 1]).map((c) => Math.round(Math.min(1, c) * 255));
    entities.push(light(point([l.x, l.y, l.z]), { color: colour, brightness: Math.max(20, Math.round((l.energy ?? 1) * BRIGHTNESS)) }));
    // a fixture of the lighting pass (lighting.mjs): its lamp, and a rod up to the ceiling when it hangs
    const o = l.fixture ? l.object : null;
    if (o) detailBrushes.push(boxOf({ x0: o.x - o.w / 2, x1: o.x + o.w / 2, y0: o.y - o.h / 2, y1: o.y + o.h / 2, z0: o.z - o.d / 2, z1: o.z + o.d / 2 }, pieceWear("lamp"), null));
    if (o?.chain > o?.y + o?.h / 2 + 0.05) detailBrushes.push(boxOf({ x0: o.x - 0.03, x1: o.x + 0.03, y0: o.y + o.h / 2, y1: o.chain, z0: o.z - 0.03, z1: o.z + 0.03 }, tex("metal"), null));
  }
  // water (a room's `water`: { depth, box }): a func_water of the table's "*water", a texture whose name starts with "!"
  for (const s of rooms.filter((q) => q.water)) {
    const w = s.water, t = table["*water"], [x0, z0, x1, z1] = w.box ?? [s.box[0] + W / 2, s.box[1] + W / 2, s.box[2] - W / 2, s.box[3] - W / 2];
    if (!t) { warnings.push(`${s.rule}.water: no texture for water: give goldsrc.materials["*water"] = { name: "!...", wad } (a name that starts with "!")`); continue; }
    if (!String(t.name).startsWith("!")) warnings.push(`${s.rule}.water: its texture ${t.name} does not start with "!": the engine draws it as a wall's face, not water`);
    const b = boxOf({ x0, x1, z0, z1, y0: s.y0 + (w.y ?? 0), y1: s.y0 + (w.y ?? 0) + (w.depth ?? 0.6) }, tex("*water"), `${s.rule}.water`);
    if (b) entities.push(brushEntity("func_water", [b], { skin: -3, WaveHeight: w.waves ?? 0, rendermode: 2, renderamt: w.alpha ?? 160 }));
  }
  if (rooms.some((s) => s.sky)) {
    // sealed, the void outside is no place for an entity: by the start
    const sun = g.sun ?? {}, pitch = sun.pitch ?? -60;
    entities.push(pointEntity("light_environment", sealed ? [at[0], at[1], at[2] + 64] : [at[0], at[1], hi[2] - 32], { _light: [...(sun.color ?? [255, 240, 215]), sun.brightness ?? Math.round(200 * (plan.light?.sky ?? 0.1) / 0.1)], angles: [pitch, sun.yaw ?? 30, 0], pitch }));
  }
  strike(plan, g, { entities, warnings, byId, U, scale, yaw, aim, boxOf, tex, table, detailBrushes, lifted, modelBox, W });
  // every name an entity fires or waits on is some entity's targetname
  const names = new Set(entities.map((e) => e.targetname).filter(Boolean));
  for (const e of entities) for (const key of ["target", "master", "killtarget", "until"]) for (const n of String(e[key] ?? "").split(",").filter(Boolean))
    if (!names.has(n)) warnings.push(`${e.classname}${e.targetname ? ` ${e.targetname}` : ""}: its ${key} ${n} names nothing in the map`);
  if (detailBrushes.length) entities.push(brushEntity("func_detail", detailBrushes, { zhlt_detaillevel: 1 }));
  if (propBrushes.length) entities.push(brushEntity("func_detail", propBrushes, { zhlt_detaillevel: 1 }));

  const wadNames = [...used].filter(Boolean).sort();
  const worldspawn = { message: plan.name ?? plan.place, wad: wadNames.map((n) => wads[n] ?? n), skyname: g.sky ?? "desert", MaxRange: Math.max(4096, Math.ceil(Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 512) * 512) };
  const brushes = world.filter(Boolean);
  // the limits measured in the engine (goldsrc.mjs LIMITS): errors, so the map is not compiled
  const far = Math.max(...lo.map((v) => Math.abs(v + SKY_MARGIN)), ...hi.map((v) => Math.abs(v - SKY_MARGIN)));
  if (far > LIMITS.extent) errors.push(`the map reaches ${far} units from the origin: the play must stay within +-${LIMITS.extent} (past it Xash3D loses collision; move the rooms nearer the origin)`);
  if (entities.length + 1 >= LIMITS.entities) errors.push(`${entities.length + 1} entities: a map must have fewer than ${LIMITS.entities} (the server crashed at load with 3800; fewer monsters, loot spots or lights)`);
  facts.push(`${brushes.length} world brushes, ${detailBrushes.length} detail brushes (pieces), ${propBrushes.length} props, ${entities.length} entities; the map spans ${lo.map((v, k) => `${v}..${hi[k]}`).join(", ")} (x, y, z)`);
  return { map: { worldspawn, brushes, entities }, facts, warnings: [...new Set(warnings)], errors, extent: { lo, hi }, wads: wadNames };
}

/** The strike's entities (the msscript plugin's strike.cpp reads them from the .bsp): arenas, waves, bosses, chests. */
function strike(plan, g, { entities, warnings, byId, U, scale, yaw, aim, boxOf, tex, table, detailBrushes, lifted, modelBox, W }) {
  const k = plan.profile ? 1 : scale, list = (v) => [].concat(v ?? []).join(","), m = (v) => (v * k) / scale;
  const named = new Set(plan.doors.filter((p) => p.name).map((p) => p.name));
  // a spot of the block (x, z) on the floor of the room it is in, `lift` units over it
  const spot = (x, z, lift, what, room = null) => {
    const xm = (x * k) / scale, zm = (z * k) / scale, s = room ?? plan.rooms.find((q) => xm >= q.box[0] && xm <= q.box[2] && zm >= q.box[1] && zm <= q.box[3]);
    if (!s) warnings.push(`${what}: ${x}, ${z} is in no room`);
    const p = lifted([Math.round(x * k), -Math.round(z * k), U(s?.y0 ?? 0)]);
    return [p[0], p[1], p[2] + lift];
  };
  const doorsOf = (what, o) => { for (const d of [...[].concat(o.doors ?? []), ...[].concat(o.exits ?? [])]) if (!named.has(d)) warnings.push(`${what}: no door of the sheet is named ${d}`); };
  const arenas = new Set();
  (g.arenas ?? []).forEach((a, i) => {
    const s = byId.get(a.room), what = `goldsrc.arenas[${i}]`;
    if (!s) { warnings.push(`${what}: there is no room ${a.room}`); return; }
    if (!a.name) { warnings.push(`${what}: an arena needs a name, its waves name it`); return; }
    doorsOf(what, a);
    arenas.add(a.name);
    const d = ((a.inset ?? 32) * k) / scale, [x0, z0, x1, z1] = s.box;
    const b = boxOf({ x0: x0 + d, x1: x1 - d, z0: z0 + d, z1: z1 - d, y0: s.y0, y1: s.y0 + s.height }, tex("*trigger"), `${what} (its box)`);
    if (b) entities.push(brushEntity("func_ms_arena", [b], { targetname: a.name, ...pick(a, ["when"]), ...(a.doors ? { doors: list(a.doors) } : {}), ...(a.exits ? { exits: list(a.exits) } : {}), ...(a.target ? { target: a.target } : {}), ...(a.wave_gap !== undefined ? { wavegap: a.wave_gap } : {}), ...(a.message ? { message: a.message } : {}) }));
  });
  (g.waves ?? []).forEach((w, i) => {
    const what = `goldsrc.waves[${i}]`;
    if (!arenas.has(w.arena)) warnings.push(`${what}: there is no arena ${w.arena}`);
    if (!w.monster) { warnings.push(`${what}: a wave spot needs its monster`); return; }
    entities.push(pointEntity("info_ms_wave", spot(w.x, w.z, 16, what), { arena: w.arena, monster: w.monster, wave: w.wave ?? 1, count: w.count ?? 1, ...(w.delay ? { delay: w.delay } : {}), ...(w.spread !== undefined ? { spread: w.spread } : {}), angles: [0, yaw(w.heading), 0] }));
  });
  (g.bosses ?? []).forEach((b, i) => {
    const s = byId.get(b.room), what = `goldsrc.bosses[${i}]`;
    if (!s) { warnings.push(`${what}: there is no room ${b.room}`); return; }
    if (!b.monster) { warnings.push(`${what}: a boss needs its monster`); return; }
    doorsOf(what, b);
    const mid = (j) => ((s.box[j] + s.box[j + 2]) / 2) * scale / k, x = b.x ?? mid(0), z = b.z ?? mid(1);
    entities.push(pointEntity("info_ms_boss", spot(x, z, 16, what), { ...(b.name ? { targetname: b.name } : {}), monster: b.monster, ...(b.title ? { name: b.title } : {}),
      ...(b.radius ? { radius: b.radius } : {}), ...(b.height ? { height: b.height } : {}), ...(b.doors ? { doors: list(b.doors) } : {}), ...(b.exits ? { exits: list(b.exits) } : {}),
      ...pick(b, ["target", "when"]), ...(b.health ? { health: b.health } : {}), final: b.final === undefined || b.final ? 1 : 0, angles: [0, yaw(b.heading), 0] }));
    if (b.chest) {
      if (!b.name) warnings.push(`${what}: its chest names the boss, which has no name`);
      entities.push(pointEntity("info_ms_strike_chest", spot(b.chest.x ?? x, b.chest.z ?? z, 8, `${what}.chest`), { ...(b.name ? { boss: b.name } : {}), angles: [0, yaw(b.chest.heading), 0] }));
    }
  });
  // ── wiring: trigger boxes, buttons, the msscript entities of the co-op study ──
  const wired = (o, more = {}) => ({ ...(o.name ? { targetname: o.name } : {}), ...pick(o, ["target", "master", "delay", "wait", "killtarget"]), ...more });
  (g.triggers ?? []).forEach((t, i) => {
    const what = `goldsrc.triggers[${i}]`, c = t.box?.map(m), s = byId.get(t.room) ?? (c && plan.rooms.find((q) => (c[0] + c[2]) / 2 >= q.box[0] && (c[0] + c[2]) / 2 <= q.box[2] && (c[1] + c[3]) / 2 >= q.box[1] && (c[1] + c[3]) / 2 <= q.box[3]));
    if (!s) { warnings.push(`${what}: give a room or a box inside one`); return; }
    const d = m(t.inset ?? 16), [x0, z0, x1, z1] = c ?? [s.box[0] + d, s.box[1] + d, s.box[2] - d, s.box[3] - d];
    const b = boxOf({ x0, z0, x1, z1, y0: s.y0, y1: s.y0 + (t.height !== undefined ? m(t.height) : s.height) }, tex("*trigger"), what);
    if (b) entities.push(brushEntity(t.once === false ? "trigger_multiple" : "trigger_once", [b], wired(t)));
  });
  (g.buttons ?? []).forEach((o, i) => {
    const what = `goldsrc.buttons[${i}]`, s = byId.get(o.room), alongX = o.side === "n" || o.side === "s";
    if (!s || !["n", "s", "w", "e"].includes(o.side)) { warnings.push(`${what}: a button needs its room and side (n, s, w, e)`); return; }
    const [x0, z0, x1, z1] = s.box, a = alongX ? x0 + (x1 - x0) * (o.at ?? 0.5) : z0 + (z1 - z0) * (o.at ?? 0.5), h = m(o.size ?? 24) / 2, y = s.y0 + m(o.y ?? 48);
    const f = { n: z0 + W / 2, s: z1 - W / 2, w: x0 + W / 2, e: x1 - W / 2 }[o.side], out = [f, f + (o.side === "n" || o.side === "w" ? 1 : -1) * m(8)].sort((p, q) => p - q);
    const b = boxOf({ ...(alongX ? { x0: a - h, x1: a + h, z0: out[0], z1: out[1] } : { x0: out[0], x1: out[1], z0: a - h, z1: a + h }), y0: y - h, y1: y + h }, tex(table["*button"] ? "*button" : "console"), what);
    // it moves into its wall (map yaw: north 90), stays in unless `wait` is given, and is locked while its master is off
    if (b) entities.push(brushEntity("func_button", [b], wired(o, { angle: { n: 90, s: 270, w: 180, e: 0 }[o.side], speed: 40, lip: 4, wait: o.wait ?? -1, ...(o.locked_by ? { master: o.locked_by } : {}) })));
  });
  const MS = { spawns: "info_ms_spawn", placed: "info_ms_monster", objectives: "info_ms_objective", holds: "info_ms_hold", caches: "info_ms_cache" };
  const PLACE = new Set(["room", "x", "z", "lift", "heading", "toward", "name"]);
  for (const [block, classname] of Object.entries(MS)) (g[block] ?? []).forEach((o, i) => {
    const what = `goldsrc.${block}[${i}]`, s = byId.get(o.room);
    if (!s && (o.room || o.x === undefined || o.z === undefined)) { warnings.push(`${what}: ${o.room ? `there is no room ${o.room}` : "give x and z, or a room"}`); return; }
    const x = o.x ?? ((s.box[0] + s.box[2]) / 2) * scale / k, z = o.z ?? ((s.box[1] + s.box[3]) / 2) * scale / k;
    entities.push(pointEntity(classname, spot(x, z, o.lift ?? 16, what, s), { ...(o.name ? { targetname: o.name } : {}), ...pick(o, Object.keys(o).filter((n) => !PLACE.has(n))), angles: [0, yaw(aim(o, x * k, z * k, what)), 0] }));
  });
  (g.models ?? []).forEach((m0, i) => {
    const what = `goldsrc.models[${i}]`;
    if (!m0.model) { warnings.push(`${what}: a model needs its file`); return; }
    // placed by a wall: `room`, `side`, `at` (0 to 1 along it), `from_wall` (units off its face); facing into the room
    let m = m0;
    if (m0.room && m0.side) {
      const s = byId.get(m0.room);
      if (!s) { warnings.push(`${what}: there is no room ${m0.room}`); return; }
      const [x0, z0, x1, z1] = s.box.map((v) => (v * scale) / k), off = (W / 2) * scale / k + (m0.from_wall ?? 32), t = m0.at ?? 0.5;
      const [x, z, heading] = { n: [x0 + (x1 - x0) * t, z0 + off, 180], s: [x0 + (x1 - x0) * t, z1 - off, 0], w: [x0 + off, z0 + (z1 - z0) * t, 90], e: [x1 - off, z0 + (z1 - z0) * t, 270] }[m0.side] ?? [];
      if (x === undefined) { warnings.push(`${what}: side ${m0.side} is n, s, w or e`); return; }
      m = { ...m0, x, z, heading: m0.heading ?? heading };
    }
    // clip "auto": the model's own box (from its .mdl), turned as the model is, as wide as it is on the floor
    if (m.clip === "auto") {
      const mb = modelBox(m.model);
      if (!mb) { warnings.push(`${what}: clip "auto" but ${m.model} was not found in the --game folders: no clip`); m = { ...m, clip: undefined }; }
      else {
        const a = (yaw(m.heading) * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a), xs = [], ys = [];
        for (const cx of [mb.min[0], mb.max[0]]) for (const cy of [mb.min[1], mb.max[1]]) { xs.push(cx * cs - cy * sn); ys.push(cx * sn + cy * cs); }
        m = { ...m, clip: [Math.floor(Math.min(...xs)), -Math.ceil(Math.max(...ys)), Math.ceil(Math.max(...xs)), -Math.floor(Math.min(...ys)), Math.ceil(mb.max[2])] };
      }
    }
    const o = spot(m.x, m.z, m.lift ?? 0, what), c = (v) => (v * k) / scale;
    entities.push(pointEntity(g.model_class ?? "ts_model", o, { model: m.model, angles: [0, yaw(m.heading), 0] }));
    if (m.clip) {
      const [a0, b0, a1, b1, h] = m.clip, y0 = o[2] / scale;
      const b = boxOf({ x0: c(m.x + a0), z0: c(m.z + b0), x1: c(m.x + a1), z1: c(m.z + b1), y0, y1: y0 + h / scale }, tex("*clip"), `${what} (its clip)`);
      if (b) detailBrushes.push(b);
    }
  });
}
