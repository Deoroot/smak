// Materials of the forge: which painted texture each surface of the model carries. No Three: the viewer reads them
// (viewer/textures.js, which paints) and checks.mjs (which looks that every named `mat` exists).
//
// In the place's sheet, `mat` is optional; without it, each thing takes the default (roomMaterial, pieceMaterial):
//   room:  "mat": { "wall": "plaster", "floor": "boards", "ceiling": "boards", "courtyard": "grass", "tread": "flagstones" }
//   shape: "mat": "tile"   or, by parts,   "mat": { "curb": "brick", "*": "ashlar" }
// A sheet may add its own materials in `materials` (name: the same keys as below); they are painted alike.

/** Texels per metre in the world: with 32, a 64 px texture covers 2 m. */
export const TEXELS_PER_METRE = 32;
/** Side of each texture, in pixels (square and repeatable). */
export const SIDE = 64;
/** Tones per ink: 4 inks x 8 tones = 32 colours at most per texture. */
export const TONES = 8;
/** How much dither (ordered 4x4) before quantising to the tones: 0 = none, 1 = a whole tone. */
export const DITHER = 0.6;

// Each material: pattern (how it is painted, viewer/textures.js), its inks (up to 4 base colours; each gives 8 tones, from
// 55 % to 145 % of the colour) and the pattern's numbers in px of the texture (32 px = 1 m). noise: how much it varies inside
// a piece; tone: how much it varies from one piece to another.
export const MATERIALS = {
  ashlar: { pattern: "coursed", inks: ["#9a9180", "#5e574c", "#8a8273"], course: 16, piece: 22, variation: 0.35, joint: 1, noise: 0.12, tone: 0.1 },
  rubble: { pattern: "rubble", inks: ["#86806f", "#4d483f", "#7a7466", "#8f8775"], grid: 5, joint: 0.07, noise: 0.12, tone: 0.14 },
  brick: { pattern: "coursed", inks: ["#8e5038", "#8a8172", "#7a432f", "#9c6044"], course: 4, piece: 8, variation: 0, joint: 1, noise: 0.08, tone: 0.12 },
  tile: { pattern: "tile", inks: ["#8a4a34", "#3a2a22", "#9a5a3c"], course: 8, piece: 8, noise: 0.08, tone: 0.1 },
  plaster: { pattern: "plaster", inks: ["#b3a993", "#9a8f7c", "#a69b86"], noise: 0.08, stains: 0.3, flaking: 0.9 },
  boards: { pattern: "boards", inks: ["#6e5238", "#2e2218", "#7a5a3c"], course: 8, length: [24, 64], grain: 0.1, noise: 0.06, tone: 0.1 },
  flagstones: { pattern: "coursed", inks: ["#857f72", "#4a463f", "#787266"], course: 32, piece: 32, variation: 0.15, joint: 1, noise: 0.1, tone: 0.12 },
  earth: { pattern: "earth", inks: ["#6a5a44", "#8a7a62", "#53463a"], noise: 0.22, pebbles: 40 },
  grass: { pattern: "grass", inks: ["#56683a", "#6a5a44", "#465a30"], noise: 0.18, blades: 220, bald_patches: 0.3 },
  rock: { pattern: "rubble", inks: ["#6f6c64", "#3c3a35", "#7d796e", "#5c5a52"], grid: 3, joint: 0.03, noise: 0.2, tone: 0.16 },
  leaf_litter: { pattern: "earth", inks: ["#5a4630", "#8a6a3a", "#3e3022"], noise: 0.26, pebbles: 160 },
  moss: { pattern: "earth", inks: ["#3c4a2a", "#5c6a38", "#262e1c"], noise: 0.3, pebbles: 70 },
  water: { pattern: "water", inks: ["#2e4a56", "#8aa6ac"], waves: 4, noise: 0.15 },
  // the prop kit's (kit.mjs) and the industrial places'
  crate: { pattern: "boards", inks: ["#8a6a40", "#4a3820", "#9a7a4a"], course: 16, length: [32, 32], grain: 0.05, noise: 0.06, tone: 0.1 },
  metal: { pattern: "coursed", inks: ["#7a7e80", "#4a4e50", "#8a8e90"], course: 32, piece: 32, variation: 0, joint: 1, noise: 0.05, tone: 0.05 },
  pipe: { pattern: "plaster", inks: ["#7a5a44", "#5a3e2c", "#8a6a50"], noise: 0.1, stains: 0.4, flaking: 0.3 },
  beam: { pattern: "coursed", inks: ["#55585a", "#2e3032", "#66696a"], course: 32, piece: 64, variation: 0, joint: 1, noise: 0.05, tone: 0.05 },
  grating: { pattern: "tile", inks: ["#6a6458", "#2e2a24", "#7a7466"], course: 4, piece: 4, noise: 0.06, tone: 0.04 },
  rail: { pattern: "plaster", inks: ["#8a8c8e", "#6a6c6e", "#9a9c9e"], noise: 0.05, stains: 0.2, flaking: 0 },
  console: { pattern: "coursed", inks: ["#9a9e9a", "#5a5e5a", "#3a8a5a"], course: 16, piece: 24, variation: 0.3, joint: 1, noise: 0.06, tone: 0.1 },
  screen: { pattern: "coursed", inks: ["#2a3a44", "#4a8aa0", "#1a2228"], course: 8, piece: 16, variation: 0.4, joint: 1, noise: 0.08, tone: 0.2 },
  tank: { pattern: "plaster", inks: ["#8a5030", "#6a3a22", "#9a6040"], noise: 0.12, stains: 0.5, flaking: 0.6 },
  barrier: { pattern: "plaster", inks: ["#9a968e", "#7a766e", "#aaa69e"], noise: 0.1, stains: 0.4, flaking: 0.2 },
  lamp: { pattern: "plaster", inks: ["#f0e8c8", "#d8d0b0", "#fff8e0"], noise: 0.02, stains: 0, flaking: 0 },
};

/** A material by name: the sheet's own (`materials` of the sheet, painted alike) before the forge's; undefined if none. */
export const materialDef = (name, own) => (own && Object.hasOwn(own, name) ? own[name] : Object.hasOwn(MATERIALS, name) ? MATERIALS[name] : undefined);

/** What a room can carry in its `mat`. */
export const ROOM_PARTS = ["wall", "floor", "ceiling", "courtyard", "tread"];

// defaults, by the shape or the part of a piece (otherwise, the wall of its room)
const BY_SHAPE = { roof: "tile", cone: "tile", well: "rubble", spiral_stair: "flagstones", chimney: "brick" };
const BY_PART = { foot: "boards", crossbar: "boards", water: "water", landing: "flagstones",
  // the prop kit's parts (kit.mjs)
  crate: "crate", pipe: "pipe", bracket: "metal", tray: "metal", beam: "beam", post: "beam", deck: "grating", rail: "rail", console: "console",
  screen: "screen", tank: "tank", band: "metal", barrier: "barrier", lamp: "lamp" };

/** Material of a part of the room (wall, floor, ceiling, courtyard, tread): its `mat` or the default. */
export function roomMaterial(s, part) {
  const own = s?.mat?.[part];
  if (own) return own;
  const outdoor = s?.type === "outdoor";
  switch (part) {
    case "wall": return outdoor ? "rubble" : "ashlar";
    case "floor": return outdoor ? "earth" : "flagstones";
    case "ceiling": return "boards";
    case "courtyard": return "grass";
    case "tread": return "flagstones";
    default: return "ashlar";
  }
}

/** Material of a shape piece: its `mat` (a string, or by parts with "*" for the rest), that of its shape or part, or the
 *  wall of its room. */
export function pieceMaterial(p, room) {
  // the gables of a roof are wall: its own ("mat": { "gable": ... }) or the room's, not the roof's tile
  if (p.part === "gable") return (p.mat && typeof p.mat === "object" && p.mat.gable) || roomMaterial(room, "wall");
  if (p.shape === "straight_stair") return typeof p.mat === "string" ? p.mat : roomMaterial(room, "tread");
  if (p.part === "ground") return typeof p.mat === "string" ? p.mat : roomMaterial(room, "floor");
  if (typeof p.mat === "string") return p.mat;
  if (p.mat && typeof p.mat === "object") { const m = p.mat[p.part] ?? p.mat["*"]; if (m) return m; }
  return BY_PART[p.part] ?? BY_SHAPE[p.shape] ?? roomMaterial(room, "wall");
}

/** All the `mat` a plan names, with where: [{ where, mat }] (for the "materials" check). Whatever is not a valid string
 *  comes out with mat = null and a note. */
export function namedMaterials(plan) {
  const out = [];
  for (const s of plan.rooms) {
    if (s.mat === undefined) continue;
    if (!s.mat || typeof s.mat !== "object" || Array.isArray(s.mat)) { out.push({ where: `rooms.${s.id}.mat`, mat: null, note: "must be { wall, floor, ceiling, courtyard, tread }" }); continue; }
    for (const [k, v] of Object.entries(s.mat)) {
      if (!ROOM_PARTS.includes(k)) out.push({ where: `rooms.${s.id}.mat.${k}`, mat: null, note: `a room has no "${k}" (it has ${ROOM_PARTS.join(", ")})` });
      else out.push({ where: `rooms.${s.id}.mat.${k}`, mat: v });
    }
  }
  const seen = new Set();
  for (const p of plan.pieces ?? []) {
    const key = `${p.rule}|${JSON.stringify(p.mat)}`;
    if (p.mat === undefined || seen.has(key)) continue;
    seen.add(key);
    const rule = p.rule.split(" ")[0];
    if (typeof p.mat === "string") out.push({ where: `${rule}.mat`, mat: p.mat });
    else if (p.mat && typeof p.mat === "object") for (const [k, v] of Object.entries(p.mat)) out.push({ where: `${rule}.mat.${k}`, mat: v });
    else out.push({ where: `${rule}.mat`, mat: null, note: "must be a name or { part: name }" });
  }
  return out;
}
