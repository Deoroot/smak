// Outdoor shapes of the forge: what makes an open room a place of rock and ground rather than a box under the sky.
//   cliffs   rock walls of slanted convex slabs along a room's sides, overlapping, each leaning back, with an uneven top
//            line and here and there an overhang over the player's head; a door's front is left clear
//   ground   the floor raised in gentle swells: triangles of a height field, each a prism from the floor up (its top a
//            plane the walk stands on exactly), flat at the doors, no slope over `max_slope` degrees
//   boulders (the `rocks` shape's `jitter` and `scatter`, shapes.mjs): spacing, size and turn jittered, free boulders
//            strewn over the floor, all kept clear of the doors and of the lane between them
// Metres, the forge's axes (x east, y up, z south). Every piece is convex. The lane: from each door of the room to its
// middle, `lane` wide; what is placed (a boulder, a prop of the kit) keeps out of it, so the way through stays open.

const dims = (s) => { const [x0, z0, x1, z1] = s.box; return { x0, z0, x1, z1, y0: s.y0 ?? 0, y1: (s.y0 ?? 0) + s.height }; };
const sidesOf = (v) => (v === "all" ? ["n", "s", "w", "e"] : [].concat(v ?? []));
const spanOf = (c, side) => (side === "n" || side === "s" ? [c.x0, c.x1] : [c.z0, c.z1]);
/** From (u along the side, v inwards from its wall, y) to the forge's [x, y, z]. */
const onSide = (c, side) => ([u, v, y]) => (side === "n" ? [u, y, c.z0 + v] : side === "s" ? [u, y, c.z1 - v] : side === "w" ? [c.x0 + v, y, u] : [c.x1 - v, y, u]);
const boxOfPoints = (pts) => { const k = (i) => pts.map((p) => p[i]); return { x0: Math.min(...k(0)), x1: Math.max(...k(0)), y0: Math.min(...k(1)), y1: Math.max(...k(1)), z0: Math.min(...k(2)), z1: Math.max(...k(2)) }; };

/** The room's passable doors on its walls (not trapdoors). */
export const doorsOfRoom = (s, doors) => doors.filter((p) => !p.error && p.axis !== "y" && (p.a === s.id || p.b === s.id) && p.type !== "walled_up" && p.type !== "collapsed" && p.type !== "window");
/** Distance in plan from (x, z) to the segment a-b. */
function toSegment(x, z, [ax, az], [bx, bz]) {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
  return Math.hypot(x - ax - t * ex, z - az - t * ez);
}
/** Distance in plan from a box { x0, z0, x1, z1 } to the segment a-b (sampled along the segment). */
function boxToSegment(b, a, c) {
  const n = Math.max(2, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 0.1));
  let d = Infinity;
  for (let i = 0; i <= n; i++) {
    const x = a[0] + ((c[0] - a[0]) * i) / n, z = a[1] + ((c[1] - a[1]) * i) / n;
    d = Math.min(d, Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1)));
  }
  return d;
}
/** The room's lane: a segment from each of its doors to its middle (or between its two doors). */
export function laneOf(s, doors) {
  const c = dims(s), mid = [(c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2], ends = doorsOfRoom(s, doors).map((p) => [p.x, p.z]);
  if (ends.length === 2) return [[ends[0], ends[1]]];
  return ends.map((e) => [e, mid]);
}
/** Does box b come within half the lane's width of the room's lane? */
export const inLane = (b, lane, width) => lane.some(([a, c]) => boxToSegment(b, a, c) < width / 2);
/** Is box b within `clear` of the front of a door of the room (its doorway and the floor before it, both sides)? */
export function byDoor(b, s, doors, clear) {
  return doorsOfRoom(s, doors).some((p) => {
    const half = p.width / 2 + clear, front = clear + 0.3;
    const d = p.axis === "x" ? { x0: p.x - front, x1: p.x + front, z0: p.z - half, z1: p.z + half } : { x0: p.x - half, x1: p.x + half, z0: p.z - front, z1: p.z + front };
    return b.x0 < d.x1 && b.x1 > d.x0 && b.z0 < d.z1 && b.z1 > d.z0;
  });
}
/** The stretches of a side free of its doors' fronts: [[a, b]...] along it. */
function freeStretches(c, side, s, doors, clear) {
  const [a0, a1] = spanOf(c, side), plane = side === "n" ? c.z0 : side === "s" ? c.z1 : side === "w" ? c.x0 : c.x1, axis = side === "n" || side === "s" ? "z" : "x";
  const cuts = doorsOfRoom(s, doors).filter((p) => p.axis === axis && Math.abs((axis === "x" ? p.x : p.z) - plane) < 0.05)
    .map((p) => { const m = axis === "x" ? p.z : p.x; return [m - p.width / 2 - clear, m + p.width / 2 + clear]; }).sort((a, b) => a[0] - b[0]);
  const out = [];
  let at = a0;
  for (const [lo, hi] of cuts) { if (lo > at) out.push([at, lo]); at = Math.max(at, hi); }
  if (a1 > at) out.push([at, a1]);
  return out.filter(([lo, hi]) => hi - lo > 0.3);
}

/** A rough boulder: the hull of eleven points about (x, z) on the floor y0, w across, d deep, h high, turned `turn` degrees. */
export function boulder(x, z, y0, w, d, h, turn, r) {
  const a = (turn * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), j = () => 0.15 * r();
  const local = [[-0.5, -0.5, 0], [0.5, -0.5, 0], [-0.5 + j(), 0.5 - j(), 0], [0.5 - j(), 0.5, 0], [-0.45, -0.1 + j(), 0.45 + j()], [0.45, 0.1 - j(), 0.4 + j()],
    [-0.3 + j(), -0.35, 0.85 + j()], [0.25 - j(), -0.3 + j(), 0.8], [0.05 + j(), 0.3 - j(), 0.9 + j() / 2], [-0.2, 0.25, 0.7 + j()], [0.1 - j(), 0, 1]];
  return local.map(([u, v, t]) => { const lx = u * w, lz = v * d; return [x + lx * ca - lz * sa, y0 + t * h, z + lx * sa + lz * ca]; });
}

export const OUTDOOR_SHAPES = {
  /** Cliffs: slabs of rock along `sides` (or "all"), `depth` deep at the foot, one about every `spacing`, up to `reach` of
   *  the room's height (0 to 1) with an uneven top; `lean` (0 to 1) how far each leans back; `overhangs` (0 to 1) the share
   *  of slabs with a lip of rock over the head; `clear` (m) left free before each door. Their material: the room's wall. */
  cliffs(s, f, r, ctx) {
    const c = dims(s), depth = f.depth ?? 3, step = f.spacing ?? 4, reach = f.reach ?? 0.9, lean = f.lean ?? 0.5, overhangs = f.overhangs ?? 0.3, clear = f.clear ?? 1, H = c.y1 - c.y0, out = [];
    for (const side of sidesOf(f.sides ?? "all")) {
      const at = onSide(c, side);
      for (const [a0, a1] of freeStretches(c, side, s, ctx.doors, clear)) {
        for (let u = a0; u < a1 - 1e-6;) {
          const w = Math.min(a1 - u, step * (0.75 + 0.5 * r())), lo = u, hi = u + w, next = hi - Math.min(w * 0.25, step * 0.15);
          u = hi >= a1 - 0.3 ? a1 : next; // the next slab overlaps this one: no flat wall seen between them
          const top = H * reach, hl = top * (0.62 + 0.38 * r()), hr = top * (0.62 + 0.38 * r()), d0 = depth * (0.6 + 0.4 * r()), d1 = d0 * (1 - lean) * (0.6 + 0.4 * r());
          const ww = hi - lo, k = () => 0.12 * r();
          const pts = [[lo, 0, 0], [hi, 0, 0], [lo + ww * k(), d0 * (0.85 + k()), 0], [hi - ww * k(), d0, 0], [lo + ww * (0.3 + 0.4 * r()), d0 * (1 + k()), H * 0.08],
            [lo, 0, hl], [hi, 0, hr], [lo + ww * (0.15 + k()), d1, hl * 0.93], [hi - ww * (0.15 + k()), d1 * (0.8 + k()), hr * 0.93],
            [lo + ww * (0.25 + 0.5 * r()), d1 * 0.45, Math.max(hl, hr) * (1 + 0.06 * r())], [lo + ww * 0.5, (d0 + d1) / 2 * (1 + k()), Math.min(hl, hr) * 0.5]]
            .map(([uu, v, y]) => at([uu, v, c.y0 + y]));
          out.push({ type: "solid", vs: pts, part: "rock", side, crest: c.y0 + Math.min(hl, hr) });
          // a lip of rock over the head: from 2.4 m up, out past the slab's foot
          if (H > 4.5 && r() < overhangs) {
            const ya = c.y0 + Math.max(2.4, Math.min(hl, hr) * 0.45), yb = Math.min(c.y0 + Math.min(hl, hr) * 0.85, ya + 2.5), out1 = d0 * (1.15 + 0.2 * r());
            if (yb > ya + 0.6) out.push({ type: "solid", part: "rock", side, overhang: true, vs: [[lo + ww * 0.1, 0, ya], [hi - ww * 0.1, 0, ya], [lo + ww * 0.1, 0, yb], [hi - ww * 0.1, 0, yb],
              [lo + ww * 0.35, out1, (ya + yb) / 2 + 0.2], [hi - ww * 0.35, out1 * 0.9, (ya + yb) / 2]].map(([uu, v, y]) => at([uu, v, y])) });
          }
        }
      }
    }
    return out;
  },
  /** Ground: the floor raised in swells, `cell` m triangles of a height field from `least` up to `relief` m over the floor,
   *  waves of about `wavelength` m; flat within `apron` m of each door; no triangle steeper than `max_slope` degrees (20
   *  unless told; a GoldSrc player walks up 45). Each piece carries `top`, its plane (y = a x + b z + c). */
  ground(s, f, r, ctx) {
    const c = dims(s), cell = f.cell ?? 3, least = f.least ?? 0.05, apron = f.apron ?? 2, most = Math.tan(((f.max_slope ?? 20) * Math.PI) / 180);
    const waves = [0, 1, 2].map((k) => { const a = r() * Math.PI * 2, len = ((f.wavelength ?? 14) * (0.7 + 0.6 * r())) / (1 + 0.8 * k); return { kx: (Math.cos(a) * 2 * Math.PI) / len, kz: (Math.sin(a) * 2 * Math.PI) / len, ph: r() * Math.PI * 2, w: 1 / (1 + k) }; });
    const sum = waves.reduce((t, w) => t + w.w, 0), doors = doorsOfRoom(s, ctx.doors);
    const field = (x, z) => 0.5 + (0.5 * waves.reduce((t, w) => t + w.w * Math.sin(w.kx * x + w.kz * z + w.ph), 0)) / sum;
    const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
    const taper = (x, z) => Math.min(1, ...doors.map((p) => { const half = p.width / 2, ends = p.axis === "x" ? [[p.x, p.z - half], [p.x, p.z + half]] : [[p.x - half, p.z], [p.x + half, p.z]]; return ease(toSegment(x, z, ...ends) / apron - 0.25); }));
    const xs = [], zs = [];
    for (let n = Math.max(1, Math.round((c.x1 - c.x0) / cell)), i = 0; i <= n; i++) xs.push(c.x0 + ((c.x1 - c.x0) * i) / n);
    for (let n = Math.max(1, Math.round((c.z1 - c.z0) / cell)), j = 0; j <= n; j++) zs.push(c.z0 + ((c.z1 - c.z0) * j) / n);
    const shape = xs.map((x) => zs.map((z) => field(x, z) * taper(x, z)));
    // the relief cut down until no triangle is steeper than allowed
    let relief = f.relief ?? 0.8;
    const tris = [];
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      tris.push(...((i + j) % 2 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[1], q[3]], [q[1], q[2], q[3]]]));
    }
    const planeOf = (t, k) => {
      const [p0, p1, p2] = t.map(([i, j]) => [xs[i], least + k * shape[i][j], zs[j]]);
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, a = -nx / ny, b = -nz / ny;
      return [a, b, p0[1] - a * p0[0] - b * p0[2]];
    };
    const steepest = (k) => Math.max(0, ...tris.map((t) => Math.hypot(...planeOf(t, k).slice(0, 2))));
    if (steepest(relief) > most) relief *= (most / steepest(relief)) * 0.98;
    return tris.map((t) => {
      const [a, b, c0] = planeOf(t, relief), base = t.map(([i, j]) => [xs[i], c.y0, zs[j]]);
      return { type: "solid", vs: [...base, ...t.map(([i, j]) => [xs[i], c.y0 + least + relief * shape[i][j], zs[j]])], part: "ground", walkable: true, top: [a, b, c.y0 + c0] };
    });
  },
};

/** The ground's height at (x, z) in a room (the pieces of shape "ground" of it), or null where it has none. */
export function groundAt(pieces, room, x, z) {
  for (const p of pieces) {
    if ((room !== null && p.room !== room) || p.part !== "ground") continue;
    const [a, b, c] = [p.vs[0], p.vs[1], p.vs[2]], cross = (o, q) => (q[0] - o[0]) * (z - o[2]) - (q[2] - o[2]) * (x - o[0]);
    const s1 = cross(a, b), s2 = cross(b, c), s3 = cross(c, a);
    if ((s1 >= -1e-9 && s2 >= -1e-9 && s3 >= -1e-9) || (s1 <= 1e-9 && s2 <= 1e-9 && s3 <= 1e-9)) return p.top[0] * x + p.top[1] * z + p.top[2];
  }
  return null;
}

/** The `rocks` shape with `jitter` (0 to 1: spacing, size and turn of each boulder varied) and `scatter` (so many free
 *  boulders over the floor, `size` m across), kept `clear` m from the doors and out of the lane (`lane` m wide). */
export function jitteredRocks(s, f, r, ctx, collides) {
  const c = dims(s), depth = f.depth ?? 2, step = f.spacing ?? 3, reach = f.reach ?? 0.6, jit = Math.min(1, f.jitter ?? 0), H = c.y1 - c.y0, out = [];
  const lane = laneOf(s, ctx.doors), laneWidth = f.lane ?? 3, clear = f.clear ?? 1.5;
  const ok = (pts) => { const b = boxOfPoints(pts); return !collides(b, s, ctx) && !byDoor(b, s, ctx.doors, clear) && !inLane(b, lane, laneWidth) && b.x0 >= c.x0 - 1e-6 && b.x1 <= c.x1 + 1e-6 && b.z0 >= c.z0 - 1e-6 && b.z1 <= c.z1 + 1e-6; };
  const vary = (k) => 1 + jit * k * (2 * r() - 1);
  for (const side of sidesOf(f.sides ?? [])) {
    const [a0, a1] = spanOf(c, side), at = onSide(c, side);
    for (let u = a0 + step * 0.5 * r(); u < a1;) {
      const w = step * vary(0.45) * 1.1, d = depth * vary(0.4) * (0.6 + 0.4 * r()), h = H * reach * vary(0.35) * (0.55 + 0.45 * r());
      const [x, , z] = at([u, d / 2 * (0.7 + 0.3 * r()), 0]), turn = (side === "n" || side === "s" ? 0 : 90) + jit * 35 * (2 * r() - 1);
      const pts = boulder(x, z, c.y0, Math.min(w, a1 - a0), d, h, turn, r);
      if (ok(pts)) out.push({ type: "solid", vs: pts, part: "rock" });
      u += step * vary(0.5);
    }
  }
  const size = f.size ?? depth;
  for (let n = 0, tries = 0; n < (f.scatter ?? 0) && tries < 40 * (f.scatter ?? 0); tries++) {
    const w = size * vary(0.4), d = size * vary(0.4), h = Math.min(H * reach, size * vary(0.3) * 0.8), x = c.x0 + w + (c.x1 - c.x0 - 2 * w) * r(), z = c.z0 + d + (c.z1 - c.z0 - 2 * d) * r();
    const pts = boulder(x, z, c.y0, w, d, h, 360 * r(), r), b = boxOfPoints(pts);
    if (!ok(pts) || [...(ctx.previous ?? []).filter((p) => !p.walkable && !p.opening), ...out].some((p) => { const q = p.vs ? boxOfPoints(p.vs) : p; return b.x0 < q.x1 + 0.6 && b.x1 > q.x0 - 0.6 && b.z0 < q.z1 + 0.6 && b.z1 > q.z0 - 0.6; })) continue;
    out.push({ type: "solid", vs: pts, part: "rock" });
    n++;
  }
  return out;
}
