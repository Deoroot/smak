// The forge's GoldSrc profile: a sheet written in GoldSrc units (`"profile": "goldsrc"`), the numbers of a GoldSrc
// player that the walk, the stairs and the doors are held to, the checks that only a GoldSrc map needs, and the table
// that gives each of the forge's materials a texture of the game's .wad files. No Node here: the viewer forges in the
// browser with the same code.
//
// UNITS. The forge works in metres (x east, y up, z south). A sheet with `"profile": "goldsrc"` gives every length in
// GoldSrc units instead (a player is 72 tall); `toMetres` turns them into metres at SCALE units a metre before the
// forge reads the sheet, and the .map export (export-map.mjs) turns them back, so a sheet's whole numbers come back
// as whole numbers. Which keys are lengths: LENGTH_KEYS (by name, wherever they are in the sheet; a key not named
// there is not a length: fractions such as `at`, angles such as `heading`, `turn` and `gradient`, counts).
//
// THE PLAYER (the engine's own numbers; check/maps/reach.mjs and make/maps/source.mjs of the kit hold the same):
// 72 tall standing and 36 crouched, 32 wide, a step of 18 walked up (sv_stepsize), a jump of 45 and 63 with the
// legs drawn up. What the forge's walk takes from them is in `profileOf`.

/** Units a metre: the kit's importer's figure (core/import-shape.mjs) and packs/gltf's. */
export const SCALE = 39.37;
/** The GoldSrc player and the rules a map is made to (units). */
export const GOLDSRC = {
  player: { height: 72, crouched: 36, width: 32, step: 18, jump: 45, crouchJump: 63 },
  // a doorway: the player's width with 8 to spare on each side, and its height with 8 over the head
  door: { width: 48, height: 80 },
  // a room or a corridor narrower than this (between its walls' faces) is a squeeze: two players cannot pass
  corridor: 64,
  // a straight stair's riser (made) and the most any step may rise (checked: the engine's step), and the clear
  // height over each step
  stair: { riser: 16, most: 18, headroom: 80 },
  // a wall's thickness (the forge's walls stand on the rooms' edges, half each side) and a floor's or a ceiling's
  wall: 16,
  slab: 16,
  // a drop the walk takes as needing a parapet (half a player), the gap a player cannot fall through (its width),
  // the height under which a ledge at the body's edge is stepped over (a step)
  parapetDrop: 36,
  crack: 32,
  foot: 18,
};

/** The engine's limits measured (Xash3D FWGS with a The Specialists build, 2026-12-06; docs/FORGE.md): the play within
 *  +-extent units of the origin and fewer than `entities` entities. The export (export-map.mjs) fails a map past them. */
export const LIMITS = { extent: 8000, entities: 3000 };

/** The keys of a sheet whose numbers are lengths (`toMetres` divides them by the scale). */
export const LENGTH_KEYS = new Set([
  "box", "y0", "y1", "height", "width", "length", "x", "y", "z", "from", "toward", "size", "gallery", "rise",
  "from_wall", "arch_rise", "depth", "impost", "spacing", "pillar", "to", "eye", "wall_margin", "separation", "on",
  "overhang", "distance", "thick", "radius", "drop", "slope", "margin", "apron", "level", "curve", "batter", "clearing",
  "verge", "roughness", "riser", "headroom", "most",
  // the outdoor shapes and the prop kit (shapes-outdoor.mjs, kit.mjs)
  "cell", "relief", "least", "wavelength", "lane", "clear", "gap", "tread", "stair_width",
]);
/** Blocks of a sheet that are not the place's own and are left as they are (the GoldSrc block is in units). */
const NOT_CONVERTED = new Set(["goldsrc", "light", "materials"]);

/** A number or a list of numbers divided by k; anything else as it is. */
const divided = (v, k) => (typeof v === "number" ? v / k : Array.isArray(v) ? v.map((x) => divided(x, k)) : v);
function convert(value, k) {
  if (Array.isArray(value)) return value.map((x) => convert(x, k));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => {
    if (NOT_CONVERTED.has(key)) return [key, v];
    if (LENGTH_KEYS.has(key) && (typeof v === "number" || (Array.isArray(v) && v.every((x) => typeof x === "number" || Array.isArray(x))))) return [key, divided(v, k)];
    return [key, convert(v, k)];
  }));
}

/** The numbers a forged plan carries for its checks (metres), from a profile in units. */
export function profileOf(p = GOLDSRC, scale = SCALE) {
  const m = (u) => u / scale;
  return {
    name: "goldsrc", scale: scale,
    body: { radius: m(p.player.width / 2), height: m(p.player.height), step: m(p.player.step), drop: m(p.player.step) },
    foot: m(p.foot),
    parapet: { min: m(4), max: m(p.player.crouchJump), drop: m(p.parapetDrop), every: m(32) },
    crack: m(p.crack),
    door: { width: m(p.door.width), height: m(p.door.height) },
    corridor: m(p.corridor), wall: m(p.wall),
    stair: { riser: m(p.stair.riser), most: m(p.stair.most), headroom: m(p.stair.headroom) },
  };
}

/**
 * A GoldSrc sheet in metres, ready for the forge: its lengths divided by the scale, the default door at the
 * profile's size unless the sheet gives one, and each stair room's riser, most and headroom the profile's. A sheet
 * without `"profile": "goldsrc"` comes back as it is.
 */
export function toMetres(sheet) {
  if (sheet?.profile !== "goldsrc" || sheet.__metres) return sheet;
  const scale = sheet.goldsrc?.scale ?? SCALE, profile = profileOf(GOLDSRC, scale);
  const out = convert(sheet, scale);
  out.door ??= { width: 64 / scale, height: 96 / scale };
  // a stair's treads between the walls' faces (shapes.mjs straightStair): the map's walls are there, half a wall in
  for (const s of out.rooms ?? []) if (s.climb) s.climb = { riser: profile.stair.riser, most: profile.stair.most, headroom: profile.stair.headroom, inset: profile.wall / 2, ...s.climb };
  Object.defineProperty(out, "__metres", { value: true });
  out.__profile = profile;
  return out;
}

// ── the checks a GoldSrc map needs (results as checks.mjs gives them: { id, ok, faults, where }) ──
const result = (id, list) => ({ id, ok: list.length === 0, faults: list.map((f) => f.text), where: list.filter((f) => f.x !== undefined) });
const u = (plan, metres) => Math.round(metres * plan.profile.scale);

/** The rooms each monster script is put in (a fight's room, a wave spot's room, a boss's room): Map script -> Set of
 *  room ids. The GoldSrc block's x and z are in units on a units sheet. */
function monsterRooms(plan) {
  const g = plan.goldsrc ?? {}, k = plan.profile ? plan.profile.scale : 1, out = new Map();
  const put = (script, room) => { if (script && room) (out.get(script) ?? out.set(script, new Set()).get(script)).add(room); };
  const roomAt = (x, z) => plan.rooms.find((s) => x / k >= s.box[0] && x / k <= s.box[2] && z / k >= s.box[1] && z / k <= s.box[3])?.id;
  for (const s of plan.rooms) if (s.fight) put(g.monsters?.[s.fight] ?? g.monsters?.["*"], s.id);
  const arenaRoom = new Map((g.arenas ?? []).map((a) => [a.name, a.room]));
  for (const w of g.waves ?? []) { put(w.monster, arenaRoom.get(w.arena)); put(w.monster, roomAt(w.x, w.z)); }
  for (const b of g.bosses ?? []) put(b.monster, b.room);
  return out;
}

/** door_size: every door a player passes is at least the profile's width and height; and every door of a room a
 *  monster is put in is at least its body (`goldsrc.bodies`: { script: [width, height] } in units), so it can follow. */
function doorSize(plan) {
  if (!plan.profile) return result("door_size", []);
  const f = [], { width, height } = plan.profile.door;
  const bodies = plan.goldsrc?.bodies ?? {}, k = plan.profile.scale;
  for (const [script, rooms] of monsterRooms(plan)) {
    const body = bodies[script];
    if (!body) continue;
    const [bw, bh] = body;
    for (const p of plan.doors) {
      if (p.error || !(rooms.has(p.a) || rooms.has(p.b)) || !["open", "arch", "gate", "broken"].includes(p.type) || p.axis === "y") continue;
      if (p.width * k < bw - 1e-6 || p.height * k < bh - 1e-6) f.push({ text: `door_size: ${p.rule} is ${u(plan, p.width)} x ${u(plan, p.height)} units; ${script} (${bw} x ${bh}) is in ${[p.a, p.b].filter((q) => rooms.has(q)).join(" and ")} and cannot pass`, x: p.x, y: p.y + 1, z: p.z });
    }
  }
  for (const p of plan.doors) {
    if (p.error || p.type === "window" || p.type === "walled_up" || p.type === "collapsed") continue;
    const w = p.type === "trapdoor" ? Math.min(p.width, p.length) : p.width;
    if (w < width - 1e-6) f.push({ text: `door_size: ${p.rule} is ${u(plan, w)} units wide; a player (${u(plan, plan.profile.body.radius * 2)}) needs ${u(plan, width)}`, x: p.x, y: p.y + 1, z: p.z });
    if (p.type !== "trapdoor" && p.height < height - 1e-6) f.push({ text: `door_size: ${p.rule} is ${u(plan, p.height)} units high; a player (${u(plan, plan.profile.body.height)}) needs ${u(plan, height)}`, x: p.x, y: p.y + 1, z: p.z });
  }
  return result("door_size", f);
}

/** corridor: every room is wide enough between its walls' faces for two players to pass (outdoor rooms aside). */
function corridor(plan) {
  if (!plan.profile) return result("corridor", []);
  const f = [], least = plan.profile.corridor, wall = plan.profile.wall;
  for (const s of plan.rooms) {
    if (s.type === "outdoor") continue;
    const [x0, z0, x1, z1] = s.box, narrow = Math.min(x1 - x0, z1 - z0) - wall;
    if (narrow < least - 1e-6) f.push({ text: `corridor: ${s.rule} is ${u(plan, narrow)} units between its walls; ${u(plan, least)} is the least (two players)`, x: (x0 + x1) / 2, y: (s.y0 ?? 0) + 1, z: (z0 + z1) / 2 });
  }
  return result("corridor", f);
}

/** headroom: every room is taller than a standing player under its ceiling (with the profile's ceiling slab). */
function headroom(plan) {
  if (!plan.profile) return result("headroom", []);
  const f = [];
  for (const s of plan.rooms) if (s.type !== "outdoor" && s.height < plan.profile.door.height - 1e-6) f.push({ text: `headroom: ${s.rule} is ${u(plan, s.height)} units high; a player needs ${u(plan, plan.profile.door.height)}`, x: (s.box[0] + s.box[2]) / 2, y: s.y0 + 0.5, z: (s.box[1] + s.box[3]) / 2 });
  return result("headroom", f);
}

/** slope: no ground a player walks (a piece with a `top` plane: shapes-outdoor.mjs's ground) is steeper than the engine
 *  lets a player stand on: a face whose normal's z is under 0.7 (45.6 degrees) is slid down, not walked up. */
function slope(plan) {
  if (!plan.profile) return result("slope", []);
  const f = [], most = Math.acos(0.7);
  for (const p of plan.pieces ?? []) {
    if (!p.top) continue;
    const angle = Math.atan(Math.hypot(p.top[0], p.top[1]));
    if (angle > most) f.push({ text: `slope: ${p.rule}: the ground rises ${Math.round((angle * 180) / Math.PI)} degrees; a player slides down anything over 45`, x: p.vs[0][0], y: p.vs[0][1] + 0.5, z: p.vs[0][2] });
  }
  return result("slope", f.slice(0, 12));
}

export const GOLDSRC_CHECKS = { door_size: doorSize, corridor, headroom, slope };

// ── the forge's materials as textures of the game's .wad files ──
/**
 * Each material of materials.mjs as a texture: `{ name, wad, scale }` (scale: units a texel, 1 if not given), the .wad
 * named by its file name (found in the
 * folders given with --game). The table for The Specialists' own .wad files (specialists.wad, meridian.wad of the
 * mod's folder and halflife.wad of valve's): chosen by looking at them (2026-12-06). A sheet may change any line in
 * `goldsrc.materials`; a mod with other .wad files passes its own table.
 */
export const TS_MATERIALS = {
  ashlar: { name: "mr_ashlar", wad: "meridian.wad" },
  rubble: { name: "stonewall1", wad: "specialists.wad" },
  brick: { name: "bricks", wad: "specialists.wad" },
  tile: { name: "wall4", wad: "specialists.wad" },
  plaster: { name: "mr_plaster", wad: "meridian.wad" },
  boards: { name: "wood4a", wad: "specialists.wad" },
  flagstones: { name: "mr_stone", wad: "meridian.wad" },
  earth: { name: "dusty1", wad: "specialists.wad" },
  grass: { name: "cs_grass", wad: "specialists.wad" },
  rock: { name: "rocks", wad: "specialists.wad" },
  leaf_litter: { name: "grass1_mossy", wad: "specialists.wad" },
  moss: { name: "cs_greengrass", wad: "specialists.wad" },
  water: { name: "mr_green", wad: "meridian.wad" },
  // the prop kit's (kit.mjs): `fit` "whole" puts one picture on each face (a crate's side), the others tile
  crate: { name: "xcrate5b", wad: "halflife.wad", fit: "whole" },
  metal: { name: "metal2", wad: "specialists.wad", scale: 0.5 },
  pipe: { name: "metal_rusty5eee", wad: "specialists.wad", scale: 0.25 },
  beam: { name: "beam1c", wad: "specialists.wad", scale: 0.5 },
  grating: { name: "boiler1b", wad: "specialists.wad" },
  rail: { name: "metal2", wad: "specialists.wad", scale: 0.25 },
  console: { name: "comp3c", wad: "specialists.wad", scale: 0.5 },
  screen: { name: "panel3", wad: "specialists.wad", fit: "whole" },
  tank: { name: "metal_rusty5ccc", wad: "specialists.wad", scale: 0.75 },
  barrier: { name: "crete28", wad: "specialists.wad", scale: 0.5 },
  lamp: { name: "~trn_lt1", wad: "halflife.wad", fit: "whole" },
  // what is not a material of the forge: the sky, the player's clip, a trigger's box (the strike's arenas); a sheet
  // adds "*gate" for its gates (otherwise they take their wall's)
  "*sky": { name: "sky", wad: "halflife.wad" },
  "*clip": { name: "clip", wad: "halflife.wad" },
  "*trigger": { name: "aaatrigger", wad: "halflife.wad" },
};
