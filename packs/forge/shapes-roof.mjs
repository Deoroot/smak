// Roofs of the forge: roofs, gables and chimneys (the shapes that go above the room's box, marked
// outside: "roof"). Like the rest of shapes.mjs: each piece is a CONVEX solid (passes as it is to TrenchBroom).
//   { "shape": "roof", "type": "gabled" | "hipped" | "shed_roof", "gradient": 35, "axis": "x"|"z",
//     "against": "n"|"s"|"w"|"e" (shed_roof: the high side), "overhang": m, "thick": m }
//     gabled: two slopes and a gable (a triangular wall) at each end; hipped: one piece with a ridge
//     (a pyramid if the plan is square); shed_roof: one slope that falls from `against`, with its gables. In a cloister,
//     shed_roof covers each gallery with a slope that falls towards the garden (mitred at the corners).
//     overhang: the eaves. If the sheet does not give it, EAVES m only on the sides where it does not overlap another room;
//     if it does, on all of them (declared: if it overlaps another room, the "pieces" check sees it).
//   { "shape": "chimney", "side": "w", "at": 0.5, "width": 1, "depth": 0.8, "on": 1 }
//     the flue, straddling the wall `side` (at: 0..1 along it), up to `on` m above the room's roof at its position
//     (it goes after the roof in `shapes`). The "roofing" check looks that it stands out.
// Metres, Godot axes: X east, Y up, Z south; side n = z0, s = z1, w = x0, e = x1.
import { hull } from "./viewer/geometry.mjs";

/** Default eaves (m), on the free sides. */
export const EAVES = 0.4;
/** Thickness of the slopes (m). */
export const ROOF_THICKNESS = 0.25;
/** Thickness of the walls (the one in scene.js): that of the gables. */
const WALL_THICKNESS = 0.4;
/** What fraction of a buttress's height goes plumb before the batter. */
const BATTER_FOOT = 0.55;

const tan = (g) => Math.tan((g * Math.PI) / 180);
const box = (x0, y0, z0, x1, y1, z1) => ({ type: "box", x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1) });
const dims = (s) => { const [x0, z0, x1, z1] = s.box; return { x0, z0, x1, z1, y0: s.y0 ?? 0, y1: (s.y0 ?? 0) + s.height }; };
const overlaps = (a, b, e = 0.02) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > e && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > e && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > e;
const SIDES = ["n", "s", "w", "e"];
/** Outwards from each side, in x and z. */
const OUTWARD = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

/** The box of a piece (those of this file: box, profile, solid). */
function boxOf(p) {
  if (p.type === "box") return p;
  if (p.type === "solid") { const k = (i) => p.vs.map((v) => v[i]); return { x0: Math.min(...k(0)), x1: Math.max(...k(0)), y0: Math.min(...k(1)), y1: Math.max(...k(1)), z0: Math.min(...k(2)), z1: Math.max(...k(2)) }; }
  const ts = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]), [t0, t1] = [Math.min(...ts), Math.max(...ts)];
  return p.axis === "x" ? { x0: p.from, x1: p.to, z0: t0, z1: t1, y0: Math.min(...ys), y1: Math.max(...ys) } : { z0: p.from, z1: p.to, x0: t0, x1: t1, y0: Math.min(...ys), y1: Math.max(...ys) };
}
const overlapsOther = (p, s, ctx) => ctx.boxes.some((o) => o.id !== s.id && overlaps(boxOf(p), o));

/** The overhang of each side: the sheet's on all, or EAVES where the eaves strip does not overlap another room. */
function overhangs(s, f, c, tp, height, ctx) {
  if (f.overhang !== undefined) return Object.fromEntries(SIDES.map((l) => [l, f.overhang]));
  const v = EAVES, ya = c.y1 - v * tp - ROOF_THICKNESS;
  const strip = { n: box(c.x0 - v, ya, c.z0 - v, c.x1 + v, height, c.z0), s: box(c.x0 - v, ya, c.z1, c.x1 + v, height, c.z1 + v),
    w: box(c.x0 - v, ya, c.z0 - v, c.x0, height, c.z1 + v), e: box(c.x1, ya, c.z0 - v, c.x1 + v, height, c.z1 + v) };
  return Object.fromEntries(SIDES.map((l) => [l, ctx.boxes.some((o) => o.id !== s.id && overlaps(strip[l], o)) ? 0 : v]));
}

/** A slope: section in (t, y) along `axis`, from an eave (t = a, ya) to the top (t = b, yb), with thickness. */
const slope = (axis, from, to, a, ya, b, yb, g) => ({ type: "profile", axis, from, to, pts: [[a, ya], [b, yb], [b, yb + g], [a, ya + g]], outside: "roof", part: "hip_slope" });
/** A gable: the triangular wall (pts in t, y) of an end, in the thickness of the wall of `l`. */
const gable = (axis, l, pts) => ({ type: "profile", axis, from: l - WALL_THICKNESS / 2, to: l + WALL_THICKNESS / 2, pts, outside: "roof", part: "gable" });

export const ROOF_SHAPES = {
  roof(s, f, r, ctx) {
    const c = dims(s), kind = f.type ?? "gabled", tp = tan(f.gradient ?? 35), g = f.thick ?? ROOF_THICKNESS;
    if (s.type === "cloister") return galleries(s, f, c, tp, g, ctx);
    const axis = f.axis ?? (c.x1 - c.x0 >= c.z1 - c.z0 ? "x" : "z");
    const V = overhangs(s, f, c, tp, c.y1 + Math.max(c.x1 - c.x0, c.z1 - c.z0) * tp + g, ctx);
    const out = [];
    if (kind === "gabled") {
      // the ridge along `axis`; the slopes fall to the sides (lb0, lb1) and the ends (le0, le1) carry a gable
      const [w0, w1] = axis === "x" ? [c.z0, c.z1] : [c.x0, c.x1], [l0, l1] = axis === "x" ? [c.x0, c.x1] : [c.z0, c.z1];
      const [lb0, lb1, le0, le1] = axis === "x" ? ["n", "s", "w", "e"] : ["w", "e", "n", "s"];
      const tc = (w0 + w1) / 2, ridge = c.y1 + (tc - w0) * tp, from = l0 - V[le0], to = l1 + V[le1];
      out.push(slope(axis, from, to, w0 - V[lb0], c.y1 - V[lb0] * tp, tc, ridge, g));
      out.push(slope(axis, from, to, w1 + V[lb1], c.y1 - V[lb1] * tp, tc, ridge, g));
      for (const l of [l0, l1]) out.push(gable(axis, l, [[w0, c.y1], [w1, c.y1], [tc, ridge]]));
    } else if (kind === "hipped") {
      const v = Math.min(...Object.values(V)), yb = c.y1 - v * tp;
      const X0 = c.x0 - v, X1 = c.x1 + v, Z0 = c.z0 - v, Z1 = c.z1 + v, m = Math.min(X1 - X0, Z1 - Z0) / 2, yc = yb + m * tp;
      const ridge = X1 - X0 >= Z1 - Z0 ? [[X0 + m, yc, (Z0 + Z1) / 2], [X1 - m, yc, (Z0 + Z1) / 2]] : [[(X0 + X1) / 2, yc, Z0 + m], [(X0 + X1) / 2, yc, Z1 - m]];
      out.push({ type: "solid", vs: [[X0, yb, Z0], [X1, yb, Z0], [X1, yb, Z1], [X0, yb, Z1], ...ridge], outside: "roof", part: "hip_slope" });
    } else if (kind === "shed_roof") {
      // falls from the side `against` (by default the north, or the west if the room is longer in z)
      const against = f.against ?? (c.x1 - c.x0 >= c.z1 - c.z0 ? "n" : "w");
      if (!OUTWARD[against]) throw new Error(`roof shed_roof: against "${against}" is not a side (n, s, o, e)`);
      const ej = against === "n" || against === "s" ? "x" : "z", [w0, w1] = ej === "x" ? [c.z0, c.z1] : [c.x0, c.x1], [l0, l1] = ej === "x" ? [c.x0, c.x1] : [c.z0, c.z1];
      const high = against === "n" || against === "w" ? w0 : w1, low = high === w0 ? w1 : w0, sg = Math.sign(high - low);
      const opposite = { n: "s", s: "n", w: "e", e: "w" }[against], [le0, le1] = ej === "x" ? ["w", "e"] : ["n", "s"];
      const rise = Math.abs(high - low) * tp;
      out.push(slope(ej, l0 - V[le0], l1 + V[le1], low - sg * V[opposite], c.y1 - V[opposite] * tp, high + sg * V[against], c.y1 + rise + V[against] * tp, g));
      for (const l of [l0, l1]) out.push(gable(ej, l, [[low, c.y1], [high, c.y1], [high, c.y1 + rise]]));
      // the high wall, over the wall of `against`, if there is no taller room there
      out.push({ ...(ej === "x" ? box(l0 - WALL_THICKNESS / 2, c.y1, high - WALL_THICKNESS / 2, l1 + WALL_THICKNESS / 2, c.y1 + rise, high + WALL_THICKNESS / 2)
        : box(high - WALL_THICKNESS / 2, c.y1, l0 - WALL_THICKNESS / 2, high + WALL_THICKNESS / 2, c.y1 + rise, l1 + WALL_THICKNESS / 2)), outside: "roof", part: "gable" });
    } else throw new Error(`roof: there is no type "${kind}" (gabled, hipped, shed_roof)`);
    // the gables and the high wall, only where another room does not already put them (otherwise they would overlap its box)
    return out.filter((p) => p.part !== "gable" || !overlapsOther(p, s, ctx));
  },

  chimney(s, f, r, ctx) {
    const c = dims(s), side = f.side ?? "n", an = f.width ?? 1, fo = f.depth ?? 0.8, above = f.on ?? 1;
    if (!OUTWARD[side]) throw new Error(`chimney: side "${side}" is not a side (n, s, o, e)`);
    const [l0, l1] = side === "n" || side === "s" ? [c.x0, c.x1] : [c.z0, c.z1], t = l0 + (l1 - l0) * (f.at ?? 0.5);
    const [fx, fz] = OUTWARD[side], wall = { n: c.z0, s: c.z1, w: c.x0, e: c.x1 }[side];
    // from the middle of the wall outwards to `depth` inwards
    const a = wall + (fx + fz) * (WALL_THICKNESS / 2), b = wall - (fx + fz) * (fo - WALL_THICKNESS / 2);
    const outline = side === "n" || side === "s" ? [t - an / 2, Math.min(a, b), t + an / 2, Math.max(a, b)] : [Math.min(a, b), t - an / 2, Math.max(a, b), t + an / 2];
    const roof = heightBelow(ctx.previous.filter((p) => p.shape === "roof"), outline) ?? c.y1;
    return [{ ...box(outline[0], c.y1 - 0.6, outline[1], outline[2], roof + above, outline[3]), outside: "roof", side: side }];
  },
};

/** The slope of each gallery of a cloister: from the top, on the outer wall, it falls towards the garden and overhangs it;
 *  mitred at the corners. A gallery that has another room above it (the upper gallery) carries none. */
function galleries(s, f, c, tp, g, ctx) {
  const q = s.gallery ?? 3, v = f.overhang ?? EAVES, out = [];
  if (f.type && f.type !== "shed_roof") throw new Error(`roof of a cloister: only shed_roof (covers the galleries), not "${f.type}"`);
  const yA = c.y1 + q * tp, yB = c.y1 - v * tp;
  for (const side of SIDES) {
    // along the side: from u0 to u1 on the outside; on the inside, going in q + v (mitre)
    const along = side === "n" || side === "s";
    const w = { n: c.z0, s: c.z1, w: c.x0, e: c.x1 }[side], d = side === "n" || side === "w" ? 1 : -1, wi = w + d * (q + v);
    const P = (u, y, k) => (along ? [u, y, k] : [k, y, u]);
    const piece = (u0, u1, i0, i1) => {
      const vs = [P(u0, yA, w), P(u1, yA, w), P(i1, yB, wi), P(i0, yB, wi)];
      return { type: "solid", vs: [...vs, ...vs.map(([x, y, z]) => [x, y + g, z])], outside: "roof", part: "hip_slope", side: side };
    };
    // mitred at the corners; if at an end there is another room (the upper gallery over another gallery), it is cut square
    // at its edge; if it overlaps it in the middle, that gallery carries none
    let [u0, u1] = along ? [c.x0, c.x1] : [c.z0, c.z1], [i0, i1] = [u0 + q + v, u1 - q - v];
    for (const o of ctx.boxes.filter((k) => k.id !== s.id && overlaps(boxOf(piece(u0, u1, i0, i1)), k))) {
      const [o0, o1] = along ? [o.x0, o.x1] : [o.z0, o.z1];
      if (o0 <= u0 + 1e-6) { u0 = i0 = Math.max(u0, o1); } else if (o1 >= u1 - 1e-6) { u1 = i1 = Math.min(u1, o0); }
    }
    const p = piece(u0, u1, i0, i1);
    if (u1 - u0 > q && !overlapsOther(p, s, ctx)) out.push(p);
  }
  return out;
}

// -- heights of a roof (for the chimneys and the "roofing" check) --
const solidCache = new WeakMap();
/** The highest point of a piece on the vertical of (x, z), or -Infinity if it does not pass there. */
export function pieceHeightAt(p, x, z) {
  if (p.type === "box") return x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 ? p.y1 : -Infinity;
  if (p.type === "prism") return insideConvex(p.pts, x, z) ? p.y1 : -Infinity;
  if (p.type === "profile") {
    const [l, t] = p.axis === "x" ? [x, z] : [z, x];
    if (l < p.from || l > p.to) return -Infinity;
    let y = -Infinity;
    for (let i = 0; i < p.pts.length; i++) {
      const [a, b] = [p.pts[i], p.pts[(i + 1) % p.pts.length]];
      if ((t - a[0]) * (t - b[0]) > 0 || a[0] === b[0]) continue;
      y = Math.max(y, a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]));
    }
    return y;
  }
  if (p.type === "solid") {
    if (!solidCache.has(p)) solidCache.set(p, hull(p.vs)?.pos ?? []);
    const pos = solidCache.get(p);
    let y = -Infinity;
    for (let k = 0; k < pos.length; k += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = pos.slice(k, k + 9), det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-12) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      if (u >= -1e-9 && v >= -1e-9 && 1 - u - v >= -1e-9) y = Math.max(y, u * ay + v * by + (1 - u - v) * cy);
    }
    return y;
  }
  return -Infinity;
}
function insideConvex(pts, x, z) {
  let pos = true, neg = true;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], cr = (bx - ax) * (z - az) - (bz - az) * (x - ax);
    if (cr < -1e-9) pos = false;
    if (cr > 1e-9) neg = false;
  }
  return pos || neg;
}
/** The highest point of some pieces over an outline [x0, z0, x1, z1] (the centre and the four corners), or null if there is none. */
export function heightBelow(pieces, [x0, z0, x1, z1]) {
  let y = -Infinity;
  for (const [x, z] of [[(x0 + x1) / 2, (z0 + z1) / 2], [x0, z0], [x1, z0], [x1, z1], [x0, z1]]) for (const p of pieces) y = Math.max(y, pieceHeightAt(p, x, z));
  return y === -Infinity ? null : y;
}

/** Buttress with batter: facing the wall `side`, section (t, y) along its axis; b: its box (shapes.mjs). */
export function batteredButtress(b, side, c, fo, height) {
  const so = side === "n" || side === "w" ? -1 : 1, pw = { n: c.z0, s: c.z1, w: c.x0, e: c.x1 }[side], y0 = c.y0;
  const axis = side === "n" || side === "s" ? "x" : "z", [from, to] = axis === "x" ? [b.x0, b.x1] : [b.z0, b.z1];
  return { type: "profile", axis: axis, from, to, pts: [[pw, y0], [pw + so * fo, y0], [pw + so * fo, y0 + height * BATTER_FOOT], [pw + so * fo * 0.3, y0 + height], [pw, y0 + height]] };
}
