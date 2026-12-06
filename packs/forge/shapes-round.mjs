// Round shapes of the forge: columns, round plans (towers, rotundas), domes and half domes, conical roofs,
// wells, spiral stairs and arch crowns (round, pointed, segmental) in doors and window openings.
// Everything comes out in CONVEX solids, like the rest of the pieces (shapes.mjs), so they pass as they are to TrenchBroom:
//   prism (polygon in plan), profile (polygon in section) and solid: { type: "solid", vs: [[x, y, z]...] } = the
//   convex hull of those points (dome segments, cones).
// The angles of the sheet go as headings (degrees): 0 = north (-Z), 90 = east (+X), like the heading of the figures.
// Metres, Godot axes: X east, Y up, Z south.

/** Segments per turn of the corner fill of a spiral stair in a square room. */
export const CORNER_SEGMENTS = 48;
/** What is left between the circle of radius R (centre x, z) and the box c, from y0 to y1, in convex prisms (segments). */
function cornerFill(c, x, z, R, y0, y1) {
  const ray = (t) => {
    const dx = Math.sin(t), dz = -Math.cos(t);
    const d = Math.min(dx > 1e-9 ? (c.x1 - x) / dx : dx < -1e-9 ? (c.x0 - x) / dx : Infinity, dz > 1e-9 ? (c.z1 - z) / dz : dz < -1e-9 ? (c.z0 - z) / dz : Infinity);
    return [x + d * dx, z + d * dz, d];
  };
  const corners = [[c.x0, c.z0], [c.x1, c.z0], [c.x1, c.z1], [c.x0, c.z1]].map(([ex, ez]) => ({ p: [ex, ez], t: (Math.atan2(ex - x, z - ez) + 2 * Math.PI) % (2 * Math.PI) }));
  const out = [], dt = (2 * Math.PI) / CORNER_SEGMENTS;
  for (let i = 0; i < CORNER_SEGMENTS; i++) {
    const ta = i * dt, tb = ta + dt, a = ray(ta), b = ray(tb), inside = corners.filter((e) => e.t > ta && e.t < tb);
    if (a[2] < R + 0.02 && b[2] < R + 0.02 && !inside.length) continue; // the wall touches the circle: no gap is left
    const pts = [onEllipse(x, z, R, R, ta), [a[0], a[1]], ...inside.map((e) => e.p), [b[0], b[1]], onEllipse(x, z, R, R, tb)];
    out.push({ type: "prism", pts, y0, y1, part: "nook", walkable: true });
  }
  return out;
}
/** Thickness of the wall of a round-plan room (inside its box). */
export const ROUND_WALL = 0.4;
const dimensions = (s) => { const [x0, z0, x1, z1] = s.box; return { x0, z0, x1, z1, y0: s.y0 ?? 0, y1: (s.y0 ?? 0) + s.height }; };
const rad = (g) => (g * Math.PI) / 180;
/** Point of the ellipse with centre (cx, cz) and semi-axes (a in x, b in z) at heading t (radians). */
const onEllipse = (cx, cz, a, b, t) => [cx + a * Math.sin(t), cz - b * Math.cos(t)];
const centreOf = (c) => [(c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2];

/** Regular polygon (plan) with centre (x, z) and radius r. */
export const circle = (x, z, r, sides = 12) => Array.from({ length: sides }, (_, i) => onEllipse(x, z, r, r, (2 * Math.PI * i) / sides));
/** Round shaft (a prism of `sides` faces). */
export const column = (x, z, r, y0, y1, sides = 12) => ({ type: "prism", pts: circle(x, z, r, sides), y0, y1 });

/** Is (x, z) inside the room's outline, `margin` from its wall? The round ones, inside their inner ellipse. */
export function insideOutline(s, x, z, margin = 0) {
  const c = dimensions(s);
  if (s.floorplan !== "round") return x >= c.x0 + margin && x <= c.x1 - margin && z >= c.z0 + margin && z <= c.z1 - margin;
  const [cx, cz] = centreOf(c), a = (c.x1 - c.x0) / 2 - ROUND_WALL - margin, b = (c.z1 - c.z0) / 2 - ROUND_WALL - margin;
  return a > 0 && b > 0 && ((x - cx) / a) ** 2 + ((z - cz) / b) ** 2 <= 1;
}
/** Semi-axes of the room's free space (the inner ellipse of a round one; otherwise, half the box). */
function interior(s, c) {
  const g = s.floorplan === "round" ? ROUND_WALL : 0;
  return [(c.x1 - c.x0) / 2 - g, (c.z1 - c.z0) / 2 - g];
}

/**
 * Segments of a dome (or of a part): the solid between the intrados (an ellipsoid with centre (cx, ys, cz), semi-axes a, b
 * in plan and height h) and the plane `ceiling`, from heading t0 to t1 (radians) in k segments and m courses. Each segment is
 * convex: its bottom face is flat (a trapezium of the sphere, taken to the ellipsoid by an affinity) and rises straight to the ceiling.
 */
function segments(cx, cz, ys, a, b, h, ceiling, t0, t1, k, m) {
  const P = (t, f) => { const [x, z] = onEllipse(cx, cz, a * Math.cos(f), b * Math.cos(f), t); return [x, ys + h * Math.sin(f), z]; };
  const out = [];
  for (let i = 0; i < k; i += 1) for (let j = 0; j < m; j += 1) {
    const ta = t0 + ((t1 - t0) * i) / k, tb = t0 + ((t1 - t0) * (i + 1)) / k, fa = (Math.PI / 2) * (j / m), fb = (Math.PI / 2) * ((j + 1) / m);
    const bottom = [P(ta, fa), P(tb, fa), P(tb, fb), P(ta, fb)];
    if (bottom.every((q) => ceiling - q[1] < 0.02)) continue;
    out.push({ type: "solid", vs: [...bottom, ...bottom.map(([x, , z]) => [x, ceiling, z])], ceiling: true });
  }
  return out;
}
/** Fans of triangles that fill the four corners of the box outside its inscribed ellipse, from y0 to y1. */
function cornerFans(c, y0, y1, k) {
  const [cx, cz] = centreOf(c), a = (c.x1 - c.x0) / 2, b = (c.z1 - c.z0) / 2;
  const out = [];
  [[c.x1, c.z0], [c.x1, c.z1], [c.x0, c.z1], [c.x0, c.z0]].forEach((corner, q) => {
    for (let i = 0; i < k; i += 1) {
      const ta = (Math.PI / 2) * (q + i / k), tb = (Math.PI / 2) * (q + (i + 1) / k);
      out.push({ type: "prism", pts: [corner, onEllipse(cx, cz, a, b, ta), onEllipse(cx, cz, a, b, tb)], y0, y1 });
    }
  });
  return out;
}

/**
 * Crown of an opening (door or window opening): the solid between the arch and the lintel, in convex profile pieces.
 * The opening goes from t0 to t1 along the wall, from y to y + height; the wall is the plane `fixed` (axis: that of its normal) with
 * thickness g. shape: round_arch | pointed | segmental. The springing does not go below min(1.8 m, 3/4 of the height): if the arch
 * does not fit, it is made segmental.
 */
export function crown(shape, axis, fixed, t0, t1, y, height, { g = 0.4, k = 8 } = {}) {
  const w = t1 - t0, a = w / 2, tm = (t0 + t1) / 2, top = y + height;
  const hmax = height - Math.min(1.8, height * 0.75);
  if (hmax < 0.05 || w < 0.2) return [];
  const piece = (pts) => ({ type: "profile", axis: axis, from: fixed - g / 2, to: fixed + g / 2, pts, wall: true, part: "crown" });
  const runs = (pts) => {
    const out = [];
    for (let q = 0; q + 1 < pts.length; q += 1) {
      const [[ta, ya], [tb, yb]] = [pts[q], pts[q + 1]];
      if (top - ya < 0.02 && top - yb < 0.02) continue;
      out.push(piece([[ta, ya], [tb, yb], [tb, top], [ta, top]]));
    }
    return out;
  };
  const arcPoints = (tc, yc, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const t = a0 + ((a1 - a0) * i) / n; return [tc + r * Math.cos(t), yc + r * Math.sin(t)]; });
  let h = shape === "pointed" ? Math.min(0.866 * w, hmax) : shape === "segmental" ? Math.min(a * 0.5, hmax) : Math.min(a, hmax);
  if (shape === "pointed" && h > a + 0.01) {
    // two arcs of radius R that cross at the keystone: R^2 = (R - a)^2 + h^2
    const R = (a * a + h * h) / (2 * a), ys = top - h, al = Math.acos((a - R) / R);
    const left = arcPoints(t0 + R, ys, R, Math.PI, al, k / 2), right = arcPoints(t1 - R, ys, R, Math.PI - al, 0, k / 2);
    return [...runs(left), ...runs(right)];
  }
  // round (h = a) or segmental (h < a): an arc of chord w and rise h
  const R = (a * a + h * h) / (2 * h), yc = top - R, fi = Math.asin(Math.min(1, a / R));
  return runs(arcPoints(tm, yc, R, Math.PI / 2 + fi, Math.PI / 2 - fi, k));
}
/** The crown of a plan's door (if it carries one), with the thickness of the viewer's wall. */
export function doorCrown(p) {
  if (!p.crown || p.error || p.type === "window") return [];
  const t = p.axis === "x" ? p.z : p.x, fixed = p.axis === "x" ? p.x : p.z;
  return crown(p.crown, p.axis === "x" ? "x" : "z", fixed, t - p.width / 2, t + p.width / 2, p.y, p.height);
}
/** The crown of an opening (window opening or breach box) cut in a wall. */
export function openingCrown(b, shape) {
  const thinX = b.x1 - b.x0 < b.z1 - b.z0;
  return thinX ? crown(shape, "x", (b.x0 + b.x1) / 2, b.z0, b.z1, b.y0, b.y1 - b.y0, { g: b.x1 - b.x0 })
    : crown(shape, "z", (b.z0 + b.z1) / 2, b.x0, b.x1, b.y0, b.y1 - b.y0, { g: b.z1 - b.z0 });
}

/**
 * Wall of a round-plan room: a ring of `sides` voussoirs inside its box (the inscribed ellipse), cut
 * where there is a door or an opening of the room (below the opening there is no wall; above it, there is).
 */
export function roundWall(s, doors, openings, sides = 32) {
  const c = dimensions(s), [cx, cz] = centreOf(c), a = (c.x1 - c.x0) / 2, b = (c.z1 - c.z0) / 2, g = ROUND_WALL;
  // the room's openings as heading and height intervals
  const hs = [];
  for (const p of doors) if (!p.error && (p.a === s.id || p.b === s.id)) {
    const [ex, ez] = p.axis === "x" ? [[p.x, p.x], [p.z - p.width / 2, p.z + p.width / 2]] : [[p.x - p.width / 2, p.x + p.width / 2], [p.z, p.z]];
    hs.push({ ts: [Math.atan2(ex[0] - cx, cz - ez[0]), Math.atan2(ex[1] - cx, cz - ez[1])], y0: p.y, y1: p.y + p.height });
  }
  for (const h of openings) hs.push({ ts: [Math.atan2(h.x0 - cx, cz - h.z0), Math.atan2(h.x1 - cx, cz - h.z1), Math.atan2(h.x0 - cx, cz - h.z1), Math.atan2(h.x1 - cx, cz - h.z0)], y0: h.y0, y1: h.y1 });
  const inside = (t, ts) => {
    // does the heading t fall between the headings of the opening's edges (by the short arc)?
    const base = ts[0], rel = (u) => Math.atan2(Math.sin(u - base), Math.cos(u - base));
    const rs = ts.map(rel), lo = Math.min(...rs), hi = Math.max(...rs);
    return rel(t) >= lo - 1e-6 && rel(t) <= hi + 1e-6;
  };
  const out = [];
  for (let i = 0; i < sides; i += 1) {
    const ta = (2 * Math.PI * i) / sides, tb = (2 * Math.PI * (i + 1)) / sides, tm = (ta + tb) / 2;
    const pts = [onEllipse(cx, cz, a, b, ta), onEllipse(cx, cz, a, b, tb), onEllipse(cx, cz, a - g, b - g, tb), onEllipse(cx, cz, a - g, b - g, ta)];
    let runs = [[c.y0, c.y1]];
    for (const h of hs) if (inside(tm, h.ts) || inside(ta + 0.02, h.ts) && inside(tb - 0.02, h.ts)) {
      runs = runs.flatMap(([y0, y1]) => [[y0, Math.min(y1, h.y0)], [Math.max(y0, h.y1), y1]]).filter(([y0, y1]) => y1 - y0 > 0.02);
    }
    for (const [y0, y1] of runs) out.push({ type: "prism", pts, y0, y1, part: "wall" });
  }
  return out;
}

export const ROUND_SHAPES = {
  /** Dome over the room: the intrados is an ellipsoid inscribed in the plan (in the round ones, inside the wall). arch_rise:
   *  how far it rises from the springings to the keystone (by default, the smaller semi-axis: half a sphere). Square rooms
   *  carry pendentives (the solid corners from the springings up). k segments, m courses. */
  dome(s, f) {
    const c = dimensions(s), [cx, cz] = centreOf(c), [a, b] = interior(s, c), k = f.segments ?? 16, m = f.courses ?? 4;
    const h = Math.min(f.arch_rise ?? Math.min(a, b), c.y1 - c.y0 - 1), ys = c.y1 - h;
    const out = segments(cx, cz, ys, a, b, h, c.y1, 0, 2 * Math.PI, k, m);
    if (s.floorplan !== "round" && f.pendentives !== false) out.push(...cornerFans(c, ys, c.y1, Math.max(2, k / 4)).map((p) => ({ ...p, ceiling: true, part: "pendentive" })));
    return out;
  },
  /** Conical roof over the room (above its box: outside "roof"): elliptical base with overhang, slope in degrees. */
  cone(s, f) {
    const c = dimensions(s), [cx, cz] = centreOf(c), v = f.overhang ?? 0.3, k = f.segments ?? 16;
    const a = (c.x1 - c.x0) / 2 + v, b = (c.z1 - c.z0) / 2 + v, h = Math.min(a, b) * Math.tan(rad(f.gradient ?? 55));
    const base = Array.from({ length: k }, (_, i) => { const [x, z] = onEllipse(cx, cz, a, b, (2 * Math.PI * i) / k); return [x, c.y1, z]; });
    return [{ type: "solid", vs: [...base, [cx, c.y1 + h, cz]], outside: "roof" }];
  },
  /** Well: round curb (a ring of `sides` voussoirs) at (x, z) (the room's centre if not given), with two posts and a crossbar
   *  (feet: false, without them) and water inside (water: false, without it). */
  well(s, f) {
    const c = dimensions(s), [mx, mz] = centreOf(c), x = f.x ?? mx, z = f.z ?? mz, r = f.radius ?? 0.8, g = f.thick ?? 0.25;
    const height = f.height ?? 0.8, sides = f.sides ?? 12, out = [];
    for (let i = 0; i < sides; i += 1) {
      const ta = (2 * Math.PI * i) / sides, tb = (2 * Math.PI * (i + 1)) / sides;
      out.push({ type: "prism", pts: [onEllipse(x, z, r, r, ta), onEllipse(x, z, r, r, tb), onEllipse(x, z, r - g, r - g, tb), onEllipse(x, z, r - g, r - g, ta)], y0: c.y0, y1: c.y0 + height, part: "curb" });
    }
    // the water, flush with the floor inside the curb (walkable: does not block passage, the curb already closes it)
    if (f.water !== false) out.push({ ...column(x, z, r - g - 0.02, c.y0, c.y0 + 0.05, sides), part: "water", walkable: true });
    if (f.feet !== false) {
      const p = 0.12, hp = c.y0 + 2.2;
      for (const sx of [-1, 1]) out.push({ type: "box", x0: x + sx * (r - g / 2) - p, x1: x + sx * (r - g / 2) + p, z0: z - p, z1: z + p, y0: c.y0 + height, y1: hp, part: "foot" });
      out.push({ type: "box", x0: x - r, x1: x + r, z0: z - 0.08, z1: z + 0.08, y0: hp - 0.16, y1: hp, part: "crossbar" });
    }
    return out;
  },
  /**
   * Spiral stair: wedge steps around a newel, from `from` to `to` (metres above the room's floor). x, z: centre (the
   * room's if not given); radius: the outer one (the room's free space if not given); pier: radius of the axis.
   * riser: how much each step rises at most; footprint: how much is advanced on the walking line (at mid width).
   * start: heading of the first step (by default, towards the room's first door); direction 1 = clockwise.
   * landing: a landing at the top that closes the turn, except the well over the last steps (headroom: how much has
   * to be left free above each one). The steps are walked on: they do not block passage (checks.mjs, stairs).
   * In a room that is not round, what is left between the stair's circle and the walls (the corners) is filled
   * with masonry up to the landing (`nooks`, in segments of CORNER_SEGMENTS per turn); otherwise they would be open
   * wells all the way down (the walk sees them: parapet). nooks: false leaves them hollow.
   */
  spiral_stair(s, f, r, ctx) {
    const c = dimensions(s), [mx, mz] = centreOf(c), [ia, ib] = interior(s, c);
    const x = f.x ?? mx, z = f.z ?? mz, R = f.radius ?? Math.min(ia, ib) - 0.05, r0 = f.pier ?? 0.3;
    const from = c.y0 + (f.from ?? 0), to = c.y0 + (f.to ?? s.height - 2.5), rise = to - from;
    const n = Math.max(2, Math.ceil(rise / (f.riser ?? 0.18) - 1e-9)), ch = rise / n;
    const dt = (f.footprint ?? 0.28) / ((R + r0) / 2), sg = f.direction === -1 ? -1 : 1, thickness = f.thickness ?? 0.3, headroom = f.headroom ?? 2.1;
    let t0 = f.start !== undefined ? rad(f.start) : null;
    if (t0 === null) {
      const p = ctx.doors.find((q) => !q.error && (q.a === s.id || q.b === s.id));
      t0 = p ? Math.atan2(p.x - x, z - p.z) : 0;
    }
    const wedge = (ta, tb, ra, rb) => [onEllipse(x, z, rb, rb, ta), onEllipse(x, z, rb, rb, tb), onEllipse(x, z, ra, ra, tb), onEllipse(x, z, ra, ra, ta)];
    const out = [{ ...column(x, z, r0, c.y0, to, 12), part: "pier" }];
    for (let i = 0; i < n; i += 1) {
      const ta = t0 + sg * dt * (i - 0.5), tb = ta + sg * dt, top = from + (i + 1) * ch;
      out.push({ type: "prism", pts: wedge(Math.min(ta, tb), Math.max(ta, tb), r0, R), y0: Math.max(from, top - thickness), y1: top, part: "tread", tread: i, walkable: true, climb: { from: from, to: to, headroom: headroom } });
    }
    if (s.floorplan !== "round" && f.nooks !== false) out.push(...cornerFill(c, x, z, R, c.y0, to));
    if (f.landing !== false) {
      // the well: what the steps that are less than `headroom` under the landing sweep
      const tEnd = t0 + sg * dt * (n - 0.5);
      const well = Math.min(2 * Math.PI - dt, dt * Math.ceil((headroom + thickness) / ch + 1));
      const covers = 2 * Math.PI - well, kk = Math.max(2, Math.ceil(covers / (Math.PI / 12)));
      for (let i = 0; i < kk; i += 1) {
        const ta = tEnd + sg * (covers * i) / kk, tb = tEnd + sg * (covers * (i + 1)) / kk;
        out.push({ type: "prism", pts: wedge(Math.min(ta, tb), Math.max(ta, tb), r0, R + (f.radius === undefined ? 0.05 : 0)), y0: to - thickness, y1: to, part: "landing", walkable: true });
      }
    }
    return out;
  },
};

/** Half dome of an apse: a quarter of a sphere over the semicircle with centre (cx, cz) and radius r that faces `endHeading`. */
export function halfDome(cx, cz, r, endHeading, ceiling, { k = 8, m = 4 } = {}) {
  const t = rad(endHeading);
  return segments(cx, cz, ceiling - r, r, r, r, ceiling, t - Math.PI / 2, t + Math.PI / 2, k, m).map((p) => ({ ...p, part: "half_dome" }));
}

/** Convex hull in plan (monotone chain) of some points [[x, z]...]. */
export function hull2d(pts) {
  const p = [...pts].sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-12) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 1e-12) hi.pop(); hi.push(q); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}
