// Forge viewer (Babylon), the "Textures" selector: like the old textures file. The painted ones come from paint.mjs (no
// engine) into a NEAREST RawTexture with NEAREST mipmaps, repeated; the UVs come from the world (worldUv: geometry.mjs).
// The materials are shared (material.js): one per texture and way of painting (with grime, with moss, with grounds).
import { B, md } from "./engine.js";
import { texturedMaterial } from "./material.js";
import { paint } from "../paint.mjs";
import { worldUv as worldUvOf } from "./geometry.mjs";

let scene = null;
export function useScene(e) { scene = e; }

const cache = new Map();
let own = null;
/** The sheet's own materials (plan.materials): set on each plan; the textures of a name it changes are painted again. */
export function useMaterials(m) {
  const before = own;
  own = m ?? null;
  for (const name of new Set([...Object.keys(before ?? {}), ...Object.keys(own ?? {})])) {
    if (JSON.stringify(before?.[name]) === JSON.stringify(own?.[name])) continue;
    cache.get(name)?.dispose(); cache.delete(name);
  }
}
/** The painted texture of a forge material (one per name, shared). */
export function texture(name) {
  if (!cache.has(name)) {
    const { side, data } = paint(name, own);
    const t = B.RawTexture.CreateRGBATexture(new Uint8Array(data.buffer), side, side, scene, true, false, B.Texture.NEAREST_NEAREST_MIPNEAREST);
    t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE; t.name = name;
    cache.set(name, t);
  }
  return cache.get(name);
}

/** World UVs on a mesh: turns it into loose triangles (all its vertex data) and sets the UVs of geometry.mjs. */
export function worldUv(m) {
  m.computeWorldMatrix(true);
  const idx = m.getIndices(), n = idx?.length ?? m.getTotalVertices();
  for (const k of m.getVerticesDataKinds()) {
    // the data as it was set (getVerticesData fails with 1-component attributes such as `tint`)
    const vb = m.getVertexBuffer(k), raw = vb.getData(), s = vb.getSize(), out = new Float32Array(n * s);
    const d = Array.isArray(raw) || raw instanceof Float32Array ? raw : m.getVerticesData(k);
    for (let i = 0; i < n; i++) { const j = idx ? idx[i] : i; for (let c = 0; c < s; c++) out[i * s + c] = d[j * s + c]; }
    m.setVerticesData(k, out, false, s);
  }
  m.setIndices(Array.from({ length: n }, (_, i) => i));
  const p = m.getVerticesData(B.VertexBuffer.PositionKind), w = new Float32Array(p.length), v = new B.Vector3(), mw = m.getWorldMatrix();
  for (let i = 0; i < p.length; i += 3) { B.Vector3.TransformCoordinatesFromFloatsToRef(p[i], p[i + 1], p[i + 2], mw, v); w[i] = v.x; w[i + 1] = v.y; w[i + 2] = v.z; }
  m.setVerticesData(B.VertexBuffer.UVKind, worldUvOf(w), false, 2);
}

/** Modes of the "Textures" selector. */
export const TEXTURE_MODES = ["flat", "painted"];
/** Gives each mesh with md.mat its material according to the mode; keeps the flat one to go back to it. The edges only
 *  with the flat ones. */
export function applyTextures(world, mode) {
  const painted = mode !== "flat";
  const of = (k) => texture(k);
  for (const o of world.getChildMeshes(false)) {
    const d = md(o);
    if (!d.mat) continue;
    d.plain ??= o.material;
    const p = d.plain, isMasonry = !!p.metadata?.op?.isMasonry;
    o.useVertexColors = !painted; // the terrain's vertex colour is its mock-up colour
    if (o.edgesRenderer) o.edgesRenderer.isEnabled = !painted;
    if (!painted) { o.material = p; continue; }
    if (d.mix) { o.material = texturedMaterial(of(d.mat), { mix: d.mix.map(of) }); continue; }
    if (!d.uvDone) { if (!d.ownUv) worldUv(o); d.uvDone = true; }
    o.material = texturedMaterial(of(d.mat), { alpha: p.alpha, isMasonry, moss: isMasonry ? of("moss") : null });
  }
}
