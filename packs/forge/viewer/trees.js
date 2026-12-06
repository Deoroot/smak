// Forge viewer (Babylon): the surroundings' trees, like the old trees file (the same shapes, tones and turns, from the
// same seed). The conifer, tiers of star-shaped branches; the broadleaf, a core and clumps. What is inside and below
// each crown is darker (vertex colour). Each slab: one trunk and one crown per species and shape with thin instances
// (what in three was InstancedMesh), each with its own matrix and colour. Trunks collide; crowns do not (md.noCollide).
import { B, lin, hsl, fromHsl, md, group, newMesh } from "./engine.js";
import { material } from "./material.js";
import { heightAt } from "../surroundings.mjs";
import { triangles, ICOSAHEDRON } from "./geometry.mjs";

export const VARIANTS = 3, TIERS = [4, 6];
export const COLOUR = { trunk: "#4b3a2b", conifer: "#2f4a32", broadleaf: "#4d5c2c", treeline: "#263b2a" };
export const VARY = [0.03, 0.12, 0.22];
const DEEP = 0.5;

function random(s) { let a = s >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Loose triangles with their grey per vertex → { pos, nor, col } (flat normals). */
function geometry(pos, grey) {
  const t = triangles();
  for (let i = 0; i < pos.length; i += 9) t.tri(pos.slice(i, i + 3), pos.slice(i + 3, i + 6), pos.slice(i + 6, i + 9));
  return { pos: t.pos, nor: t.nor, col: grey.flatMap((v) => [v, v, v, 1]) };
}
function conifer(r) {
  const pos = [], grey = [], tiers = TIERS[0] + Math.floor(r() * (TIERS[1] - TIERS[0] + 1));
  for (let k = 0; k < tiers; k++) {
    const t = k / tiers, y0 = t * 0.82, height = 0.34 - t * 0.12, rr = 1 - t * 0.8, n = 6 + Math.floor(r() * 3), turn = r() * Math.PI * 2;
    const top = [0, y0 + height, 0], low = [0, y0 + height * 0.15, 0], ring = [];
    for (let i = 0; i < n * 2; i++) {
      const a = turn + (i / (n * 2)) * Math.PI * 2, tip = i % 2 === 0, rad = tip ? rr * (0.9 + r() * 0.2) : rr * 0.5;
      ring.push([Math.cos(a) * rad, y0 + (tip ? -0.06 * rr : 0.07 * rr), Math.sin(a) * rad, tip]);
    }
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const ga = a[3] ? 1 : 0.72, gb = b[3] ? 1 : 0.72;
      pos.push(...top, b[0], b[1], b[2], a[0], a[1], a[2]); grey.push(0.95, gb, ga);
      pos.push(...low, a[0], a[1], a[2], b[0], b[1], b[2]); grey.push(DEEP, ga * 0.7, gb * 0.7);
    }
  }
  return geometry(pos, grey);
}
function broadleaf(r) {
  const pos = [], grey = [];
  const clumps = [[0, 0.55, 0, 0.62]];
  const n = 5 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + r() * 0.6, d = 0.5 + r() * 0.15, up = r(); clumps.push([Math.cos(a) * d, 0.35 + up * 0.35, Math.sin(a) * d, 0.32 + r() * 0.12]); }
  clumps.push([r() * 0.2 - 0.1, 0.82, r() * 0.2 - 0.1, 0.3]);
  for (const [cx, cy, cz, rad] of clumps) for (const [x, y, z] of ICOSAHEDRON) {
    pos.push(cx + x * rad, cy + y * rad * 0.8, cz + z * rad);
    const outer = Math.min(1, Math.hypot(cx + x * rad, cz + z * rad) / 0.9), upper = (y + 1) / 2;
    grey.push(DEEP + (1 - DEEP) * Math.min(1, 0.35 * outer + 0.75 * upper));
  }
  return geometry(pos, grey);
}
const SHAPES = { conifer: conifer, broadleaf: broadleaf };
const cache = new Map();
function shape(species, v) {
  const k = `${species}:${v}`;
  if (!cache.has(k)) cache.set(k, (SHAPES[species] ?? conifer)(random(1000 + v * 7919 + (species === "broadleaf" ? 17 : 0))));
  return cache.get(k);
}
const CROWN = { conifer: { from: 0.22, radius: 0.24 }, broadleaf: { from: 0.4, radius: 0.32 } };

/** A mesh with thin instances: matrices (Matrix) and colours ([r, g, b] linear) per instance. */
function instances(m, matrices, colours = null) {
  const buf = new Float32Array(matrices.length * 16);
  matrices.forEach((x, i) => x.copyToArray(buf, i * 16));
  m.thinInstanceSetBuffer("matrix", buf, 16, true);
  if (colours) m.thinInstanceSetBuffer("color", new Float32Array(colours.flatMap((c) => [c.r, c.g, c.b, 1])), 4, true);
  m.thinInstanceEnablePicking = true;
  m.thinInstanceRefreshBoundingInfo(false);
  return m;
}

/** The trees of a slab: trunk (collides) and crowns per species and shape (do not collide). treeline: the treeline's. */
export function grove(trees, ent, { treeline = false, scene: scene }) {
  const g = group("grove", scene);
  const trunk = B.MeshBuilder.CreateCylinder("trunk", { diameter: 2, height: 1, tessellation: 6 }, scene);
  trunk.material = material(COLOUR.trunk); trunk.parent = g;
  const groups = new Map(), mt = [];
  trees.forEach((t, i) => {
    const y = heightAt(ent, t.x, t.z) - 0.2, ht = t.height * 0.45;
    mt.push(B.Matrix.Compose(new B.Vector3(t.r, ht + 0.2, t.r), B.Quaternion.Identity(), new B.Vector3(t.x, y + ht / 2, t.z)));
    const species = SHAPES[t.species] ? t.species : "conifer", k = `${species}:${(t.seed ?? i) % VARIANTS}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  });
  instances(trunk, mt);
  md(trunk).trunk = true;
  for (const [k, ts] of groups) {
    const [species, vv] = k.split(":"), f = shape(species, Number(vv)), C = CROWN[species];
    const crown = newMesh(`canopy_${k}`, scene), vd = new B.VertexData();
    Object.assign(vd, { positions: f.pos, normals: f.nor, colors: f.col, indices: Array.from({ length: f.pos.length / 3 }, (_, i) => i) });
    vd.applyToMesh(crown);
    crown.material = material("#ffffff"); crown.parent = g;
    const ms = [], cs = [];
    ts.forEach((t, i) => {
      const r = random(t.seed ?? i), y = heightAt(ent, t.x, t.z) - 0.2, hc = t.height * (1 - C.from), rc = Math.max(1.1, t.height * C.radius) * (0.9 + r() * 0.2);
      ms.push(B.Matrix.Compose(new B.Vector3(rc, hc, rc), B.Quaternion.RotationAxis(B.Axis.Y, r() * Math.PI * 2), new B.Vector3(t.x, y + t.height * C.from, t.z)));
      const h = hsl(lin(treeline ? COLOUR.treeline : COLOUR[species]));
      cs.push(fromHsl(h.h + (r() - 0.5) * VARY[0], h.s + (r() - 0.5) * VARY[1], h.l + (r() - 0.5) * VARY[2] * 0.4));
    });
    instances(crown, ms, cs);
    Object.assign(md(crown), { noCollide: true, canopy: true, colours: cs });
  }
  return g;
}
