// Forge viewer (Babylon): the surroundings (surroundings.mjs), like the old surroundings file. The terrain in slabs of
// SLAB m, the trail as a strip over it and the trees by species (trees.js, thin instances per slab). The terrain, the
// trail and the trunks collide; the crowns do not (md.noCollide). The terrain and the trail carry their `mat` and their
// plan UVs (md.ownUv); the terrain also has, per vertex, which ground it is (attribute `floor`: base_ground, rock,
// leaf_litter) and its vertex colour (with "flat"); with texture, material.js's plugin picks the ground per texel
// (md.mix).
import { B, lin, mix, md, group, newMesh } from "./engine.js";
import { material } from "./material.js";
import { heightAt, groundAt, terrainHoles } from "../surroundings.mjs";
import { TEXELS_PER_METRE, SIDE } from "../materials.mjs";
import { grove } from "./trees.js";

/** Side of each terrain slab (m) and the step of its mesh (m). */
export const SLAB = 16, MESH_STEP = 1;
/** How far the trail goes above the terrain (m). */
const ABOVE = 0.03;
const COLOUR = { terrain: "#6f7a52", path: "#8b7556", base_ground: "#7d6a4e", rock: "#6d6a62", leaf_litter: "#5e4c30" };
const SCALE = TEXELS_PER_METRE / SIDE;

/** A plan mesh: nx × nz cells from (x0, z0), height y(x, z); ground(x, z) gives the weights and the vertex colour.
 *  hole(x, z): the cells with their centre inside are not drawn (terrainHoles). */
function grid(name, scene, x0, z0, nx, nz, step, y, ground = null, hole = () => false) {
  const pos = [], uv = [], idx = [], weights = [], col = [];
  const base = lin(COLOUR.terrain), cs = ["base_ground", "rock", "leaf_litter"].map((k) => lin(COLOUR[k]));
  for (let j = 0; j <= nz; j += 1) for (let i = 0; i <= nx; i += 1) {
    const x = x0 + i * step, z = z0 + j * step;
    pos.push(x, y(x, z), z); uv.push(x * SCALE, -z * SCALE);
    if (ground) {
      const s = ground(x, z), w = [s.base_ground, s.rock, s.leaf_litter];
      weights.push(...w);
      let c = base;
      w.forEach((p, k) => { c = mix(c, cs[k], p * (1 - 0.3 * k)); });
      col.push(c.r, c.g, c.b, 1);
    }
  }
  for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
    if (hole(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step)) continue;
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  return mesh(name, scene, pos, uv, idx, ground ? { weights: weights, col } : null);
}
function mesh(name, scene, pos, uv, idx, extra) {
  const m = newMesh(name, scene), vd = new B.VertexData(), nor = [];
  B.VertexData.ComputeNormals(pos, idx, nor, { useRightHandedSystem: true });
  Object.assign(vd, { positions: pos, indices: idx, normals: nor, uvs: uv });
  if (extra) vd.colors = extra.col;
  vd.applyToMesh(m);
  if (extra) m.setVerticesData("floor", new Float32Array(extra.weights), false, 3);
  return m;
}

/** The trail's strip between the points [a, b] (indices), ABOVE m over its axis. */
function strip(scene, c, a, b) {
  const p = c.points, pos = [], uv = [], idx = [];
  for (let i = a; i <= b; i += 1) {
    const q = p[Math.max(0, i - 1)], s = p[Math.min(p.length - 1, i + 1)], dx = s[0] - q[0], dz = s[2] - q[2], l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * (c.width / 2), nz = (dx / l) * (c.width / 2), [x, y, z] = p[i];
    for (const k of [-1, 1]) { pos.push(x + k * nx, y + ABOVE, z + k * nz); uv.push((x + k * nx) * SCALE, -(z + k * nz) * SCALE); }
  }
  for (let i = 0; i < b - a; i += 1) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  return mesh("path", scene, pos, uv, idx, null);
}

/** Draws the plan's surroundings and registers them (type "surroundings": terrain, path, forest, treeline). Nothing if it has none. */
export function buildSurroundings(world, reg, plan, scene) {
  const ent = plan.surroundings;
  if (!ent) return;
  const [X0, Z0, X1, Z1] = ent.box, y = (x, z) => heightAt(ent, x, z);
  const terrain = group("terrain", scene, world), holes = terrainHoles(plan);
  const hole = (x, z) => holes.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);
  for (let z0 = Z0; z0 < Z1; z0 += SLAB) for (let x0 = X0; x0 < X1; x0 += SLAB) {
    const nx = Math.ceil(Math.min(SLAB, X1 - x0) / MESH_STEP), nz = Math.ceil(Math.min(SLAB, Z1 - z0) / MESH_STEP);
    const o = grid("slab", scene, x0, z0, nx, nz, MESH_STEP, y, (x, z) => groundAt(ent, x, z), hole);
    o.material = material("#ffffff"); o.parent = terrain;
    Object.assign(md(o), { mat: ent.floor, ownUv: true, mix: [ent.base_ground, ent.grounds?.rock?.mat ?? "rock", ent.grounds?.leaf_litter?.mat ?? "leaf_litter"] });
  }
  const heights = [];
  for (let x = X0; x <= X1; x += 4) for (let z = Z0; z <= Z1; z += 4) heights.push(y(x, z));
  reg.add_new("surroundings", "terrain", { rule: "surroundings", rows: [
    ["map", `${X1 - X0} x ${Z1 - Z0} m (margin around the rooms)`], ["flat", `y = ${ent.level} m, ${ent.apron} m around the rooms`],
    ["slope", `drops ${ent.drop} m over ${ent.slope} m; roughness ${ent.roughness} m`], ["heights", `from ${Math.min(...heights).toFixed(1)} to ${Math.max(...heights).toFixed(1)} m`],
    ["seed", `${ent.seed} (the surroundings' own: it does not change with the forge's)`], ["material", ent.floor],
    ["grounds", `${ent.base_ground} on the trail and what is walked; rock from slope ${ent.grounds?.rock?.gradient}; leaf litter in the forest`],
  ] }, terrain, "ground");
  const c = ent.path;
  if (c?.points?.length > 1) {
    const trail = group("path", scene, world);
    for (let a = 0; a < c.points.length - 1; a += 8) {
      const o = strip(scene, c, a, Math.min(c.points.length - 1, a + 8));
      o.material = material(COLOUR.path); o.parent = trail;
      Object.assign(md(o), { mat: ent.base_ground, ownUv: true });
    }
    let length = 0, drop = 0;
    for (let i = 0; i + 1 < c.points.length; i += 1) { length += Math.hypot(c.points[i + 1][0] - c.points[i][0], c.points[i + 1][2] - c.points[i][2]); drop = Math.max(drop, c.points[0][1] - c.points[i + 1][1]); }
    reg.add_new("surroundings", "path", { rule: "surroundings.path", rows: [
      ["starts at", `${c.from} (side ${c.side})`], ["leads to", c.end ?? "(not said)"], ["length", `${length.toFixed(0)} m, drops ${drop.toFixed(1)} m`],
      ["width", `${c.width} m`], ["max slope", `${(c.gradient * 100).toFixed(0)} %`], ["material", ent.base_ground],
    ] }, trail, "ground");
  }
  for (const [key, rule, list] of [["forest", "surroundings.trees", ent.trees.filter((t) => !t.treeline)], ["treeline", "surroundings.treeline", ent.trees.filter((t) => t.treeline)]]) {
    const g = group(key, scene, world), slabs = new Map();
    for (const t of list) { const k = `${Math.floor(t.x / SLAB)},${Math.floor(t.z / SLAB)}`; if (!slabs.has(k)) slabs.set(k, []); slabs.get(k).push(t); }
    for (const ts of slabs.values()) grove(ts, ent, { treeline: key === "treeline", scene: scene }).parent = g;
    reg.add_new("surroundings", key, { rule: rule, rows: key === "forest"
      ? [["trees", list.length], ["species", Object.entries(list.reduce((a, t) => ({ ...a, [t.species]: (a[t.species] ?? 0) + 1 }), {})).map(([k, n]) => `${k} ${n}`).join(", ")], ["clearing", `${ent.forest.clearing} m around the rooms`], ["density", `${ent.forest.density} per m², spaced ${ent.forest.separation} m`], ["height", `${ent.forest.height.join(" to ")} m`]]
      : [["trees", list.length], ["where", `${ent.treeline.margin} m from the edge, one every ${ent.treeline.spacing} m`], ["open", c?.end ? `only along the trail (to ${c.end})` : "nowhere"], ["what it is", "closes the level: in the game, trees and an invisible wall"]] }, g, "ground");
  }
}
