// The forge viewer (Babylon), the scene: from the plan (JSON) to flat coloured boxes. It is the old three scene moved to
// Babylon, thing by thing: metres, Godot's axes (X east, Y up, Z south). Each wall, floor, ceiling and piece carries its
// forge material (md.mat, from materials.mjs) and the "Textures" selector paints it (textures.js) or leaves it flat.
// Round rooms carry a disc floor and ceiling and their wall comes out in pieces. Each thing goes in a layer (layers.mjs);
// figures are mannequins (figures.js); the annotations layer is in annotations.js; the surroundings in surroundings.js;
// the masonry detail in masonry.js. What was userData in three goes in metadata (md()).
import { B, lin, mix, fromHsl, md, meshOf, group } from "./engine.js";
import { material } from "./material.js";
import { hull, prism, profile } from "./geometry.mjs";
import { mannequin } from "./figures.js";
import { annotate } from "./annotations.js";
import { buildSurroundings } from "./surroundings.js";
import { dress } from "./masonry.js";
import { placeModel } from "./models.js";
import { roomMaterial, pieceMaterial } from "../materials.mjs";
import { insideOutline } from "../shapes-round.mjs";
import { LAYERS, ANNOTATION_LAYERS } from "../layers.mjs";

export { LAYERS, ANNOTATION_LAYERS };
const LAYER_OF = { room: "structure", door: "structure", piece: "pieces", prop: "props", enemy: "figures", figure: "figures", loot: "loot", light: "lights", surroundings: "surroundings", exit: "figures" };

const THICKNESS = 0.4; // thickness of the walls
const UPPER_STOREY = 4; // y0 from which a room is drawn lighter (upper storey)
/** Two floor heights less than this (m) apart are of the same storey. Below y = -0.5 are basements. */
const BETWEEN_STOREYS = 1, BASEMENT = -0.5;
/** Over a room's ceiling, another that starts less than this (m) away covers it (like "covering" in checks.mjs). */
const SLAB = 0.3;
/** How much bigger a boss's mannequin is drawn. */
const BOSS_SCALE = 1.35;
const TYPE_COLOUR = { outdoor: "#86946c", room: "#bfae8a", cloister: "#a9b98f", corridor: "#a5adc0", stair: "#cc9e63", tower: "#b87c8c" };
/** The mock-up's edges (with "Textures: flat"): black with this alpha. */
export const EDGE = new B.Color4(0, 0, 0, 0.35);

let scene = null;
/** Puts the drawn edge on a mesh (Babylon's EdgesRenderer; textures.js turns it off when painting). */
export function edge(m) {
  m.enableEdgesRendering(0.9999, true);
  m.edgesColor = EDGE; m.edgesWidth = 2;
  md(m).edge = true;
}
/** A box of size (w,h,d) with its centre at (x,y,z) inside parent. tex: its forge material. */
function box(parent, w, h, d, x, y, z, mat, withEdge = true, tex = null) {
  const m = B.MeshBuilder.CreateBox("box", { width: w, height: h, depth: d }, scene);
  m.material = mat; m.parent = parent; m.position.set(x, y, z);
  if (tex) md(m).mat = tex;
  if (withEdge) edge(m);
  return m;
}
const hash = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
const propColour = (type) => fromHsl((hash(type) % 360) / 360, 0.5, 0.55);
/**
 * The plan's storeys, from bottom to top: [{ key, name, y }] (y: the storey's lowest floor). Keys: basement, basement2...
 * (from top to bottom), ground, upper, upper2... (like the old selector: ground and upper). They come from the rooms' y0.
 */
export function storeysOf(plan) {
  const ys = [...new Set(plan.rooms.map((s) => s.y0 ?? 0))].sort((a, b) => a - b), groups = [];
  for (const y of ys) if (!groups.length || y - groups[groups.length - 1] >= BETWEEN_STOREYS) groups.push(y);
  const lows = groups.filter((y) => y < BASEMENT), highs = groups.filter((y) => y >= BASEMENT);
  const num = (k) => (k ? String(k + 1) : "");
  return [
    ...lows.map((y, i) => { const k = lows.length - 1 - i; return { key: `basement${num(k)}`, name: `basement${k ? ` ${k + 1}` : ""}`, y }; }),
    ...highs.map((y, i) => ({ key: i === 0 ? "ground" : `upper${num(i - 1)}`, name: i === 0 ? "ground" : `upper${i > 1 ? ` ${i}` : ""}`, y })),
  ];
}
/** Key of the storey of a height: the highest one that starts below it (half a metre of slack). */
const makeStoreyOf = (storeys) => (y) => [...storeys].reverse().find((n) => n.y <= y + 0.5)?.key ?? storeys[0]?.key ?? "ground";
export let storeyOf = (y0) => (y0 >= UPPER_STOREY ? "upper" : "ground");

/** Do the rooms that start over s's ceiling cover its whole floor plan? Then it has no ceiling of its own: the floor
 *  above is it (and goes down to it). */
function coveredFromAbove(s, rooms) {
  const top = s.y0 + s.height, above = rooms.filter((o) => o.id !== s.id && Math.abs((o.y0 ?? 0) - top) < SLAB);
  if (!above.length) return false;
  const [x0, z0, x1, z1] = s.box;
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) {
    if (insideOutline(s, x, z) && !above.some((o) => insideOutline(o, x, z))) return false;
  }
  return true;
}
/** The highest ceiling of a room under s's floor (less than SLAB away), or null: its floor goes down to it. */
function ceilingBelow(s, rooms) {
  const [x0, z0, x1, z1] = s.box;
  const below = rooms.filter((o) => o.id !== s.id && o.box[0] < x1 && o.box[2] > x0 && o.box[1] < z1 && o.box[3] > z0)
    .map((o) => o.y0 + o.height).filter((t) => t <= s.y0 + 1e-6 && s.y0 - t < SLAB);
  return below.length ? Math.min(...below) : null;
}

// ── wall rectangles (along, height) to cut doors and not repeat shared walls ──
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

/** Registry of entities: what can be clicked and highlighted. */
class Registry {
  constructor() { this.list = []; this.map = new Map(); }
  add_new(type, id, data, g, storey) {
    const e = { type, id, data, rule: data.rule ?? "", group: g, storey, layer: LAYER_OF[type] };
    md(g).entity = e;
    this.list.push(e); this.map.set(`${type}:${id}`, e);
    return e;
  }
}

// ── rooms ──
function buildRoom(world, reg, s, doors, drawn, roofs, withRoof, all) {
  const [x0, z0, x1, z1] = s.box;
  const g = group(`room_${s.id}`, scene, world);
  const outdoor = s.type === "outdoor";
  let base = lin(s.closed ? "#8a8a8a" : TYPE_COLOUR[s.type] ?? "#bbbbbb");
  if (s.y0 >= UPPER_STOREY && !s.closed) base = mix(base, lin("#ffffff"), 0.28);
  const wall = mix(base, lin("#2e2a26"), 0.6);
  const wallMaterial = () => (outdoor ? material(wall, { alpha: 0.4 }) : material(wall, { isMasonry: true }));
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  const storey = storeyOf(s.y0);
  const sink = outdoor ? 0.06 : 0;
  const round = s.floorplan === "round";
  /** Elliptical disc inscribed in the box (floor and ceiling of round rooms). */
  const disc = (h, y, mat, tex) => {
    const m = B.MeshBuilder.CreateCylinder("disc", { diameter: 1, height: h, tessellation: 32 }, scene);
    m.material = mat; m.parent = g; m.scaling.set(w, 1, d); m.position.set(cx, y, cz); md(m).mat = tex;
    return m;
  };
  const mat = (part) => roomMaterial(s, part);
  if (round) disc(0.1, s.y0 - 0.05 - sink, material(base), mat("floor"));
  else {
    // with a room below, the floor goes down to its ceiling (the slab between the two)
    const below = ceilingBelow(s, all), thick = below === null ? 0.1 : Math.max(0.1, s.y0 - below);
    box(g, w, thick, d, cx, s.y0 - thick / 2 - sink, cz, material(base), true, mat("floor"));
  }
  if (s.type === "cloister") {
    const q = s.gallery;
    box(g, w - 2 * q, 0.1, d - 2 * q, cx, s.y0 - 0.03, cz, material("#6f8a52"), true, mat("courtyard"));
    const parapet = material("#8d8a80"), mp = mat("wall");
    box(g, w - 2 * q, 0.5, 0.25, cx, s.y0 + 0.25, z0 + q, parapet, true, mp); box(g, w - 2 * q, 0.5, 0.25, cx, s.y0 + 0.25, z1 - q, parapet, true, mp);
    box(g, 0.25, 0.5, d - 2 * q, x0 + q, s.y0 + 0.25, cz, parapet, true, mp); box(g, 0.25, 0.5, d - 2 * q, x1 - q, s.y0 + 0.25, cz, parapet, true, mp);
  }
  const sides = [
    { axis: "z", c: z0, a0: x0, a1: x1 }, { axis: "z", c: z1, a0: x0, a1: x1 },
    { axis: "x", c: x0, a0: z0, a1: z1 }, { axis: "x", c: x1, a0: z0, a1: z1 },
  ];
  for (const L of sides) {
    if (round) { drawn.push({ a0: L.a0 - THICKNESS / 2, a1: L.a1 + THICKNESS / 2, y0: s.y0, y1: s.y0 + s.height, axis: L.axis, c: L.c }); continue; }
    const doorAxis = L.axis === "z" ? "z" : "x";
    const gaps = doors.filter((p) => p.axis === doorAxis && Math.abs((doorAxis === "x" ? p.x : p.z) - L.c) < 0.05
      && (doorAxis === "x" ? p.z : p.x) > L.a0 - 0.01 && (doorAxis === "x" ? p.z : p.x) < L.a1 + 0.01)
      .map((p) => { const m = doorAxis === "x" ? p.z : p.x; return { a0: m - p.width / 2, a1: m + p.width / 2, y0: p.y, y1: p.y + p.height }; });
    let rs = subtractAll([{ a0: L.a0 - THICKNESS / 2, a1: L.a1 + THICKNESS / 2, y0: s.y0, y1: s.y0 + s.height }], gaps);
    rs = subtractAll(rs, drawn.filter((r) => r.axis === L.axis && Math.abs(r.c - L.c) < 0.05));
    for (const r of rs) {
      if (r.a1 - r.a0 < 0.05 || r.y1 - r.y0 < 0.05) continue;
      const l = r.a1 - r.a0, h = r.y1 - r.y0, m = (r.a0 + r.a1) / 2;
      const mm = L.axis === "z" ? box(g, l, h, THICKNESS, m, r.y0 + h / 2, L.c, wallMaterial(), true, mat("wall")) : box(g, THICKNESS, h, l, L.c, r.y0 + h / 2, m, wallMaterial(), true, mat("wall"));
      if (!outdoor) md(mm).wall = { ...r, axis: L.axis, c: L.c, begin: L.a0 - THICKNESS / 2, end: L.a1 + THICKNESS / 2, floor: s.y0, ceiling: s.y0 + s.height, height: s.height, room: s.id, flatRoof: (!s.sky || s.type === "cloister") && !withRoof.has(s.id) };
    }
    drawn.push(...rs.map((r) => ({ ...r, axis: L.axis, c: L.c })));
  }
  // the flat ceiling (and its masonry eave), unless the room carries a real roof (shapes-roof.mjs): then the roof is seen
  // from inside. The cloister leaves it: its pitches do not cover the galleries that have another room above
  if ((!s.sky || s.type === "cloister") && (!withRoof.has(s.id) || s.type === "cloister" || round) && !coveredFromAbove(s, all)) {
    const mt = material(mix(base, lin("#ffffff"), 0.45), { alpha: 0.92 }), yt = s.y0 + s.height + 0.1;
    const parts = s.type === "cloister"
      ? [[w, s.gallery, cx, z0 + s.gallery / 2], [w, s.gallery, cx, z1 - s.gallery / 2],
        [s.gallery, d - 2 * s.gallery, x0 + s.gallery / 2, cz], [s.gallery, d - 2 * s.gallery, x1 - s.gallery / 2, cz]]
      : [[w + THICKNESS, d + THICKNESS, cx, cz]];
    if (round) { const t = disc(0.2, yt, mt, mat("ceiling")); md(t).ceiling = true; roofs.push(t); }
    else for (const [tw, td, tx, tz] of parts) { const t = box(g, tw, 0.2, td, tx, yt, tz, mt, true, mat("ceiling")); md(t).ceiling = true; roofs.push(t); }
  }
  const e = reg.add_new("room", s.id, s, g, storey);
  e.centre = [cx, s.y0 + (s.type === "stair" && s.climb ? s.climb.rise / 2 : 0) + 1, cz];
  return e;
}

// ── doors ──
function buildDoor(world, reg, p, rooms) {
  const g = group(`door_${p.id}`, scene, world);
  g.position.set(p.x, p.y, p.z);
  g.rotation.y = p.axis === "x" ? Math.PI / 2 : 0;
  const w = p.width, h = p.height, chance = hash(p.id);
  const marker = (c, alpha = 1) => material(c, { alpha: alpha });
  const sb = rooms.get(p.b), jamb = roomMaterial(sb?.type === "outdoor" ? rooms.get(p.a) : sb, "wall");
  if (p.type === "window") box(g, w, h, 0.08, 0, h / 2, 0, marker("#5aa0e8", 0.45), false);
  else if (p.type === "grille") {
    const m = marker("#222");
    for (let x = -w / 2 + 0.15; x < w / 2; x += 0.25) box(g, 0.06, h, 0.06, x, h / 2, 0, m, false);
    box(g, w, 0.07, 0.07, 0, h * 0.3, 0, m, false); box(g, w, 0.07, 0.07, 0, h * 0.7, 0, m, false);
  } else if (p.type === "barred") {
    box(g, w, h, 0.12, 0, h / 2, 0, marker("#4a3320"), true, "boards");
    box(g, w + 0.6, 0.22, 0.3, 0, Math.min(1.2, h * 0.5), 0, marker("#ff8c1a"));
  } else if (p.type === "gate") {
    // a shutter the strike shuts and opens (the export's func_door, rising its height less a lip of 8 units): a steel frame,
    // the shutter of slats with a hazard edge, and on the floor of the doorway a hazard strip, so a plan shows it too.
    // Starting open it is drawn raised, with a ghost where it shuts. In the viewer you walk through it (md.noCollide), as
    // the strike opens it
    const lip = 8 / 39.37, up = p.starts_open ? h - lip : 0, steel = marker("#46505a"), slat = [marker("#6e7882"), marker("#5f6872")];
    const hazard = [marker("#d8a818"), marker("#1c1c1c")], parts = [];
    for (const x of [-w / 2 - 0.08, w / 2 + 0.08]) parts.push(box(g, 0.16, h + 0.16, 0.5, x, (h + 0.16) / 2, 0, steel, true));
    parts.push(box(g, w + 0.32, 0.16, 0.5, 0, h + 0.08, 0, steel, true));
    const n = Math.max(3, Math.round(h / 0.22)), sh = h / n, edge = Math.min(0.25, sh * 1.2);
    for (let i = 0; i < n; i++) parts.push(box(g, w, sh * 0.86, 0.1, 0, up + edge + sh * (i + 0.5) - (edge * (i + 0.5)) / n, 0, slat[i % 2], false));
    const blocks = Math.max(2, Math.round(w / 0.3));
    for (let i = 0; i < blocks; i++) {
      parts.push(box(g, w / blocks, edge, 0.12, -w / 2 + (w / blocks) * (i + 0.5), up + edge / 2, 0, hazard[i % 2], false));
      parts.push(box(g, w / blocks, 0.02, 0.36, -w / 2 + (w / blocks) * (i + 0.5), 0.01, 0, hazard[i % 2], false));
    }
    if (p.starts_open) parts.push(box(g, w, h, 0.1, 0, h / 2, 0, marker("#c8a020", 0.18), false));
    for (const o of parts) md(o).noCollide = true;
  } else if (p.type === "walled_up") {
    // the opening filled with masonry (a version of the place closes it, versions.mjs): of the wall's material, a bit darker
    box(g, w, h, 0.4, 0, h / 2, 0, marker("#8f8576"), true, jamb);
  } else if (p.type === "collapsed") {
    // the opening filled with rubble: a core that covers it and blocks that spill to both sides, lower farther away
    box(g, w, h, 0.35, 0, h / 2, 0, marker("#77705f"), true, jamb);
    for (let i = 0; i < 14; i++) {
      const a = ((chance >> (i % 24)) & 15) / 15, b = ((chance >> ((i * 5) % 24)) & 15) / 15, side = i % 2 ? 1 : -1;
      const far = 0.3 + 1.2 * b, height = Math.max(0.15, h * (1 - far / 1.6) * (0.5 + 0.5 * a)), t = 0.3 + 0.5 * a;
      const k = box(g, t, height, t, (a - 0.5) * w, height / 2, side * far, marker("#6e675a"), false, jamb);
      k.rotation.y = a * 2 + b;
    }
  } else if (p.type === "secret") {
    // a piece of wall that opens: of the wall's material and flush with it. In the viewer you walk through it (md.noCollide);
    // in the game it collides until opened. The purple mark is only the viewer's.
    md(box(g, w, h, THICKNESS, 0, h / 2, 0, marker("#8f8576"), true, jamb)).noCollide = true;
    for (const side of [-1, 1]) Object.assign(md(box(g, 0.5, 0.5, 0.02, 0, h * 0.55, side * (THICKNESS / 2 + 0.02), material("#b04ad8", { unlit: true }), false)), { annotation: true, noCollide: true });
  } else if (p.type === "trapdoor") {
    // the lid in the upper floor, its underside in the ceiling of the lower one and the ladder (markers: they do not collide;
    // the floor stays whole, the lid is walked on)
    const lo = rooms.get(p.lower), ceiling = lo.y0 + lo.height - p.y, wood = marker("#6b4a2a"), ladder = marker("#8a5a30");
    md(box(g, w, 0.05, p.length, 0, 0.025, 0, wood, true, "boards")).noCollide = true;
    md(box(g, w, 0.04, p.length, 0, ceiling - 0.03, 0, wood, true, "boards")).noCollide = true;
    const zl = p.length / 2 - 0.12, height = -(p.y - p.fromY);
    for (const x of [-0.22, 0.22]) md(box(g, 0.06, -height, 0.06, x, height / 2, zl, ladder, false)).noCollide = true;
    for (let y = height + 0.3; y < -0.1; y += 0.3) md(box(g, 0.5, 0.04, 0.04, 0, y, zl, ladder, false)).noCollide = true;
  } else if (p.type === "broken") {
    for (let i = 0; i < 9; i++) {
      const a = ((chance >> i) & 7) / 7, b = ((chance >> (i + 3)) & 7) / 7;
      const t = box(g, 0.1, 0.07, 0.5 + 0.8 * a, (a - 0.5) * w * 0.9, 0.05, (b - 0.5) * 1.2, marker("#c28a50"), false);
      t.rotation.y = a * 3;
    }
    box(g, w * 0.5, 0.08, 0.5, -w * 0.25, 0.9, 0.2, marker("#8a5a30"), false).rotation.z = 0.7;
  } else {
    const m = marker(p.type === "arch" ? "#e8ddb8" : "#d9c9a0");
    box(g, 0.14, h, 0.5, -w / 2, h / 2, 0, m, false, jamb); box(g, 0.14, h, 0.5, w / 2, h / 2, 0, m, false, jamb);
    if (p.type === "arch" && !p.crown) box(g, w + 0.14, 0.14, 0.5, 0, h, 0, m, false, jamb);
  }
  const room = rooms.get(p.a);
  return reg.add_new("door", p.id, p, g, storeyOf(p.axis === "y" || p.y >= (room?.y0 ?? 0) + 1 ? p.y : room?.y0 ?? 0));
}

// ── props (their model if there is one, otherwise a coloured box), enemies, loot ──
function buildProp(world, reg, p, i, rooms) {
  const g = group(`prop_${i}`, scene, world);
  g.position.set(p.x, p.y, p.z);
  g.rotation.y = (p.turn * Math.PI) / 180;
  const propBox = box(g, p.w, p.h, p.d, 0, p.h / 2, 0, material(propColour(p.type)));
  md(propBox).propBox = true;
  // with a model (models.js), the box stays invisible: to pick the prop and to collide when walking
  if (placeModel(g, p, rooms.get(p.room), scene, edge)) { propBox.isVisible = false; md(propBox).withModel = true; }
  return reg.add_new("prop", i, p, g, storeyOf(rooms.get(p.room)?.y0 ?? p.y));
}
function buildFigure(world, reg, type, f, i, rooms) {
  const g = mannequin(f, f.boss ? "boss" : type === "enemy" ? "enemy" : f.faction, scene);
  if (f.boss) g.scaling.setAll(BOSS_SCALE); // the boss's marker (versions.mjs): bigger and of another colour, no art
  if (f.leader) box(g, 0.3, 0.12, 0.3, 0, 2.05, 0, material("#f2c81c", { emissive: 0x403000 })); // the group's leader (exits.mjs): a crown
  g.parent = world;
  return reg.add_new(type, i, f, g, storeyOf(rooms.get(f.room)?.y0 ?? f.y));
}
function buildLoot(world, reg, b, i, rooms) {
  const g = group(`loot_${i}`, scene, world);
  g.position.set(b.x, b.y, b.z);
  box(g, 0.4, 0.3, 0.4, 0, 0.15, 0, material("#f2c81c", { emissive: 0x403000 }));
  return reg.add_new("loot", i, b, g, storeyOf(rooms.get(b.room)?.y0 ?? b.y));
}

// ── level exits (exits.mjs): the zone the game steps on to leave, translucent green ──
const EXIT_COLOUR = { village: "#3fbf6a", descent: "#3f8fbf" };
function buildExit(world, reg, sx, i, rooms) {
  const g = group(`exit_${i}`, scene, world);
  if (!sx.box) return reg.add_new("exit", sx.id, sx, g, "ground");
  const [x0, z0, x1, z1, y0, y1] = sx.box;
  const m = box(g, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, material(EXIT_COLOUR[sx.type] ?? "#bf3f3f", { alpha: 0.3 }), false);
  md(m).noShadow = true;
  return reg.add_new("exit", sx.id, sx, g, storeyOf(rooms.get(sx.room)?.y0 ?? y0));
}

// ── lights (lights.mjs): their object and a glowing flame; they cast no shadow ──
function buildLight(world, reg, l, i, rooms) {
  const g = group(`light_${i}`, scene, world);
  if (l.error) return reg.add_new("light", i, l, g, "ground");
  if (l.object) {
    const o = l.object;
    box(g, o.w, o.h, o.d, o.x, o.y, o.z, material("#3d3530"));
    if (o.chain !== undefined) box(g, 0.03, o.chain - (o.y + o.h / 2), 0.03, o.x, (o.chain + o.y + o.h / 2) / 2, o.z, material("#2a2522"), false);
  }
  const flame = B.MeshBuilder.CreateBox("flame", { width: 0.12, height: 0.18, depth: 0.12 }, scene);
  flame.material = material(new B.Color3(...l.color), { unlit: true });
  flame.parent = g; flame.position.set(l.x, l.y, l.z); md(flame).flame = true;
  for (const m of g.getChildMeshes()) md(m).noShadow = true;
  return reg.add_new("light", i, l, g, storeyOf(rooms.get(l.room)?.y0 ?? l.y));
}

// ── shape pieces (shapes.mjs): convex solids; openings and breaches are not drawn, they are cut in the wall ──
const SHAPE_COLOUR = {
  arcade: "#d8ccae", pillars: "#cfc3a3", vault: "#c9bea4", apse: "#c4b896", roof: "#9a5a44", buttresses: "#8f8574", breach: "#7d7466",
  dome: "#cbbfa2", cone: "#8e4f3c", well: "#9c9384", spiral_stair: "#d9a866", straight_stair: "#e0b070", round_floorplan: "#8f8574", crown: "#e8ddb8",
  chimney: "#8a5a46",
};
/** Colour of a part that is not its shape's (gables are wall even if they go with the roof). */
const PART_COLOUR = { gable: "#a39883", sill: "#cfc3a3" };
/** An opening (gap or breach) as if it were a door: so the wall cuts it the same way. */
export function openingAsDoor(p) {
  const thinX = p.x1 - p.x0 < p.z1 - p.z0;
  return { axis: thinX ? "x" : "z", x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2, width: thinX ? p.z1 - p.z0 : p.x1 - p.x0, y: p.y0, height: p.y1 - p.y0 };
}
function pieceMesh(p) {
  if (p.type === "box") {
    const m = B.MeshBuilder.CreateBox("piece", { width: p.x1 - p.x0, height: p.y1 - p.y0, depth: p.z1 - p.z0 }, scene);
    m.position.set((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, (p.z0 + p.z1) / 2);
    return m;
  }
  const t = p.type === "solid" ? hull(p.vs) : p.type === "prism" ? prism(p.pts, p.y0, p.y1) : profile(p.pts, p.axis, p.from, p.to);
  return t ? meshOf("piece", t, scene) : null;
}
function buildPiece(world, reg, p, i, rooms, roofs) {
  if (p.opening) return null;
  const m = pieceMesh(p);
  const g = group(`piece_${i}`, scene, world);
  if (m) {
    m.material = material(PART_COLOUR[p.part] ?? SHAPE_COLOUR[p.shape] ?? "#bfb59a");
    m.parent = g; md(m).mat = pieceMaterial(p, rooms.get(p.room));
    edge(m);
    // they go with "Roofs": what covers the room from above (roof with its gables, chimney, cone) and the vaults
    if (p.shape === "roof" || p.shape === "chimney" || p.shape === "vault" || p.shape === "cone" || p.ceiling) { md(m).ceiling = true; roofs.push(m); }
  }
  return reg.add_new("piece", i, p, g, storeyOf(rooms.get(p.room)?.y0 ?? 0));
}

/** From the plan to everything that has to be drawn: { world, reg, ceilings, annot, masonry, levels }. */
export function build(plan, sc) {
  scene = sc;
  const world = group("world", scene), reg = new Registry(), roofs = [], drawn = [];
  const rooms = new Map(plan.rooms.map((s) => [s.id, s]));
  const order = [...plan.rooms].sort((a, b) => (a.type === "outdoor") - (b.type === "outdoor"));
  const openings = (plan.pieces ?? []).filter((p) => p.opening).map(openingAsDoor);
  const withRoof = new Set((plan.pieces ?? []).filter((p) => p.shape === "roof" || p.shape === "cone").map((p) => p.room));
  const storeys = storeysOf(plan);
  storeyOf = makeStoreyOf(storeys);
  for (const s of order) buildRoom(world, reg, s, [...plan.doors, ...openings], drawn, roofs, withRoof, plan.rooms);
  plan.doors.forEach((p) => buildDoor(world, reg, p, rooms));
  plan.props.forEach((p, i) => buildProp(world, reg, p, i, rooms));
  plan.enemies.forEach((e, i) => buildFigure(world, reg, "enemy", e, i, rooms));
  (plan.figures ?? []).forEach((f, i) => buildFigure(world, reg, "figure", f, i, rooms));
  plan.loot.forEach((b, i) => buildLoot(world, reg, b, i, rooms));
  (plan.level_exits ?? []).forEach((sx, i) => buildExit(world, reg, sx, i, rooms));
  (plan.pieces ?? []).forEach((p, i) => buildPiece(world, reg, p, i, rooms, roofs));
  (plan.lights ?? []).forEach((l, i) => buildLight(world, reg, l, i, rooms));
  buildSurroundings(world, reg, plan, scene);
  const masonry = dress(world, reg, plan, roofs, { storeyOf: storeyOf, scene: scene });
  const annot = annotate(plan, reg, scene, { storeyOf: storeyOf, levels: storeys });
  return { world: world, reg, ceilings: roofs, annot, masonry, levels: storeys };
}
