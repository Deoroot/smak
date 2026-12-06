// Forge viewer (Babylon): the geometry that three gave with its classes (ConvexGeometry, ExtrudeGeometry,
// IcosahedronGeometry) and the world UVs, without an engine: lists of loose triangles { pos, nor } (x, y, z in a row;
// each triangle with its flat normal, facing out and counter-clockwise seen from outside, as in three).
// Babylon builds them with setVerticesData (mesh.mjs). No Babylon or Node: it can be tested in Node.
import { TEXELS_PER_METRE, SIDE } from "../materials.mjs";

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Loose triangles: adds (a, b, c) with its normal; if `towards` is given, it turns it so the normal faces that side. */
export function triangles() {
  const pos = [], nor = [];
  return {
    pos, nor,
    tri(a, b, c, towards = null) {
      let n = cross(sub(b, a), sub(c, a));
      if (towards && dot(n, towards) < 0) { [b, c] = [c, b]; n = n.map((v) => -v); }
      n = normalize(n);
      pos.push(...a, ...b, ...c); nor.push(...n, ...n, ...n);
    },
  };
}

// -- convex hull ("solid" pieces of shapes.mjs) --
/** The convex hull of some points [[x, y, z]]: { pos, nor }, or null if they are flat or fewer than 4. */
export function hull(points) {
  const EPS = 1e-7;
  const ps = [];
  for (const p of points) if (!ps.some((q) => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 1e-6)) ps.push(p);
  if (ps.length < 4) return null;
  // starting tetrahedron: the most spread out
  let i1 = 0, d = -1;
  ps.forEach((p, i) => { const e = Math.hypot(...sub(p, ps[0])); if (e > d) { d = e; i1 = i; } });
  let i2 = -1; d = -1;
  ps.forEach((p, i) => { const e = Math.hypot(...cross(sub(ps[i1], ps[0]), sub(p, ps[0]))); if (e > d) { d = e; i2 = i; } });
  const n0 = cross(sub(ps[i1], ps[0]), sub(ps[i2], ps[0]));
  let i3 = -1; d = -1;
  ps.forEach((p, i) => { const e = Math.abs(dot(n0, sub(p, ps[0]))); if (e > d) { d = e; i3 = i; } });
  if (d < 1e-9 * Math.max(1, Math.hypot(...n0))) return null;
  const centre = [0, 1, 2].map((k) => (ps[0][k] + ps[i1][k] + ps[i2][k] + ps[i3][k]) / 4);
  const face = (a, b, c) => {
    let n = cross(sub(ps[b], ps[a]), sub(ps[c], ps[a]));
    if (dot(n, sub(ps[a], centre)) < 0) { [b, c] = [c, b]; n = n.map((v) => -v); }
    n = normalize(n);
    return { v: [a, b, c], n, d: dot(n, ps[a]) };
  };
  let faces = [face(0, i1, i2), face(0, i1, i3), face(0, i2, i3), face(i1, i2, i3)];
  const used = new Set([0, i1, i2, i3]);
  ps.forEach((p, i) => {
    if (used.has(i)) return;
    const seen = faces.filter((f) => dot(f.n, p) - f.d > EPS);
    if (!seen.length) return;
    // the horizon: edges of the seen faces whose twin is not seen
    const edges = new Set();
    for (const f of seen) for (let k = 0; k < 3; k++) edges.add(`${f.v[k]},${f.v[(k + 1) % 3]}`);
    const fresh = [];
    for (const f of seen) for (let k = 0; k < 3; k++) {
      const a = f.v[k], b = f.v[(k + 1) % 3];
      if (!edges.has(`${b},${a}`)) {
        let n = normalize(cross(sub(ps[b], ps[a]), sub(p, ps[a])));
        fresh.push({ v: [a, b, i], n, d: dot(n, ps[a]) });
      }
    }
    faces = faces.filter((f) => !seen.includes(f)).concat(fresh);
  });
  const t = triangles();
  for (const f of faces) t.tri(ps[f.v[0]], ps[f.v[1]], ps[f.v[2]], f.n);
  return { pos: t.pos, nor: t.nor };
}

// -- extrusions ("prism" and "profile" pieces of shapes.mjs) --
/** Signed area of a 2D polygon [[u, v]]. */
const area = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
/** Triangulates a simple 2D polygon (ear clipping): [[i, j, k]] indices. */
export function triangulate(p) {
  const n = p.length;
  if (n < 3) return [];
  const idx = [...Array(n).keys()];
  if (area(p) < 0) idx.reverse();
  const out = [];
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (q, a, b, c) => cr(a, b, q) >= -1e-12 && cr(b, c, q) >= -1e-12 && cr(c, a, q) >= -1e-12;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let done = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = p[ia], b = p[ib], c = p[ic];
      if (cr(a, b, c) <= 1e-12) continue; // reflex (or in line)
      if (idx.some((j) => j !== ia && j !== ib && j !== ic && inside(p[j], a, b, c))) continue;
      out.push([ia, ib, ic]); idx.splice(i, 1); done = true; break;
    }
    if (!done) { // odd polygon: a fan with what is left
      for (let i = 1; i + 1 < idx.length; i++) out.push([idx[0], idx[i], idx[i + 1]]);
      return out;
    }
  }
  out.push([idx[0], idx[1], idx[2]]);
  return out;
}

/** Extrudes a 2D polygon pts [[u, v]] from w0 to w1; toWorld(u, v, w) -> [x, y, z]; normal2(nu, nv) -> the direction in
 *  the world of a normal of the plane; axis: the direction of the world in which w grows. */
function extrude(pts, w0, w1, toWorld, normal2, axis) {
  const t = triangles(), A = area(pts), n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], du = b[0] - a[0], dv = b[1] - a[1];
    if (Math.hypot(du, dv) < 1e-9) continue;
    const outward = normal2(...(A > 0 ? [dv, -du] : [-dv, du]));
    const p00 = toWorld(a[0], a[1], w0), p10 = toWorld(b[0], b[1], w0), p01 = toWorld(a[0], a[1], w1), p11 = toWorld(b[0], b[1], w1);
    t.tri(p00, p10, p11, outward); t.tri(p00, p11, p01, outward);
  }
  const minus = axis.map((v) => -v);
  for (const [i, j, k] of triangulate(pts)) {
    t.tri(toWorld(...pts[i], w1), toWorld(...pts[j], w1), toWorld(...pts[k], w1), axis);
    t.tri(toWorld(...pts[i], w0), toWorld(...pts[j], w0), toWorld(...pts[k], w0), minus);
  }
  return { pos: t.pos, nor: t.nor };
}

/** Prism: plan pts [[x, z]] from y0 to y1. */
export const prism = (pts, y0, y1) => extrude(pts, y0, y1, (u, v, w) => [u, w, v], (nu, nv) => [nu, 0, nv], [0, 1, 0]);
/** Profile: section pts [[t, y]] extruded from from to to along x (t = z) or z (t = x). */
export function profile(pts, axis, from, to) {
  return axis === "x"
    ? extrude(pts, from, to, (u, v, w) => [w, v, u], (nu, nv) => [0, nv, nu], [1, 0, 0])
    : extrude(pts, from, to, (u, v, w) => [u, v, w], (nu, nv) => [nu, nv, 0], [0, 0, 1]);
}

// -- icosahedron (the leafy tree's clumps, viewer/trees.js) --
const T = (1 + Math.sqrt(5)) / 2;
const ICO_V = [[-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0], [0, -1, T], [0, 1, T], [0, -1, -T], [0, 1, -T], [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1]].map(normalize);
const ICO_F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
/** The 60 vertices (20 loose triangles) of an icosahedron of radius 1, like those of three. */
export const ICOSAHEDRON = ICO_F.map((i) => ICO_V[i]);

// -- world UVs --
/** UVs of some loose triangles in world coordinates (pos: x, y, z in a row): each triangle is projected on its plane, u
 *  horizontal and v going up the face (floors and ceilings: x and -z), in TEXELS_PER_METRE. Like worldUv of
 *  viewer/textures.js. */
export function worldUv(pos) {
  const n = pos.length / 3, uv = new Float32Array(n * 2), scale = TEXELS_PER_METRE / SIDE;
  for (let c = 0; c < n; c += 3) {
    const v = [0, 1, 2].map((k) => [pos[(c + k) * 3], pos[(c + k) * 3 + 1], pos[(c + k) * 3 + 2]]);
    const nn = normalize(cross(sub(v[1], v[0]), sub(v[2], v[0])));
    const flat = Math.abs(nn[1]) > 0.98;
    let t = null, b = null;
    if (!flat) { t = normalize(cross([0, 1, 0], nn)); b = cross(nn, t); }
    for (let k = 0; k < 3; k++) {
      const i = (c + k) * 2;
      if (flat) { uv[i] = v[k][0] * scale; uv[i + 1] = -v[k][2] * scale; } else { uv[i] = dot(v[k], t) * scale; uv[i + 1] = dot(v[k], b) * scale; }
    }
  }
  return uv;
}
