// The forge's prop kit for industrial places and outposts: chunky brush props a room asks for as shapes,
//   { "shape": "kit", "type": "crates", "place": "corner", "corner": "nw" }
// each a few convex pieces (boxes with bevelled edges, octagonal pipes and tanks, profiles swept along a wall) that the
// walk, the checks and the export take as any piece (in the map: a func_detail). Types:
//   crates    a stack of crates (`n`, `size`), bevelled          pipes     `n` pipes of `radius` along a wall or the ceiling, on brackets
//   tray      a cable tray along a wall or the ceiling            beams     I-beams across the ceiling every `spacing`
//   railing   posts and two rails along a wall's line              catwalk   a deck `y` up, `width` deep, along a wall, with posts,
//   console   a desk with a slanted top and a screen                         a railing and a stair down at one end (`stair`)
//   tank      an upright octagonal tank with bands and a cap       barrier   concrete barriers in a row (`n`, `length`)
//   lamp      a light fixture on the ceiling or a wall, with its light (lighting.mjs gives it the room's mood)
// Placement (`place`):
//   wall      along side `side`, centred at `at` (0 to 1) over `span` of it (or `length` m), `from_wall` m off its face
//   corner    in corner `corner` (nw, ne, sw, se), its back to the n or s wall
//   door      beside the door to room `door`, `hand` left, right or both, its back to the door's wall
//   scatter   `n` of them over the floor at random, turned by quarters, kept `clear` m from the doors, out of the lane
//             (`lane` m wide, shapes-outdoor.mjs) and off what is already there
//   ceiling   along the room's long axis (or `axis` x or z), every `spacing`, at `at` (0 to 1) across it
// Their materials, by part (materials.mjs BY_PART, goldsrc.mjs TS_MATERIALS): crate, pipe, metal (brackets, trays,
// fixtures' bodies), beam (beams, posts), grating (decks), tread (the catwalk's steps), rail, console, screen, tank,
// barrier, lamp; the shape's `mat` ({ part: material }) changes them. Metres; the sheet's lengths are converted.
import { laneOf, inLane, byDoor, doorsOfRoom } from "./shapes-outdoor.mjs";

/** Half a wall: a prop stands against the wall's face, not its middle (a GoldSrc wall of 16 is 0.203 m each side). */
export const FACE = 0.205;
const dims = (s) => { const [x0, z0, x1, z1] = s.box; return { x0, z0, x1, z1, y0: s.y0 ?? 0, y1: (s.y0 ?? 0) + s.height }; };
const oct = (r) => Array.from({ length: 8 }, (_, i) => { const a = ((i + 0.5) * Math.PI) / 4; return [r * Math.cos(a), r * Math.sin(a)]; });

// ── the types: pieces in a frame of their own, u along (from 0 to len), v out from the wall, y up from the floor ──
// a local box: { u0, u1, v0, v1, y0, y1, part, bevel, walkable }; a run along u: { run: pts [[v, y]...], u0, u1, part };
// an upright prism: { up: pts [[u, v]...], y0, y1, part }
const B = (u0, u1, v0, v1, y0, y1, part, extra = {}) => ({ u0, u1, v0, v1, y0, y1, part, ...extra, ...((part === "rail" || part === "post") && { thin: true }) });
const TYPES = {
  crates(f, ctx) {
    const size = f.size ?? 1.2, n = f.n ?? 1 + Math.floor(ctx.r() * 3), out = [], bevel = Math.min(0.06, size * 0.06);
    const below = Math.min(n, 2);
    for (let i = 0; i < below; i++) { const j = (ctx.r() - 0.5) * size * 0.12; out.push(B(i * size * 1.02 + j, i * size * 1.02 + j + size, j * 0.5, j * 0.5 + size, 0, size, "crate", { bevel })); }
    if (n > 2) { const s2 = size * 0.85, u = (below * size * 1.02 - s2) / 2 + (ctx.r() - 0.5) * 0.2; out.push(B(u, u + s2, 0.05, 0.05 + s2, size, size + s2, "crate", { bevel })); }
    return out;
  },
  pipes(f, ctx) {
    const n = f.n ?? 2, r = f.radius ?? 0.15, len = ctx.len, ceiling = ctx.place === "ceiling", y = f.y ?? (ceiling ? ctx.H - r - 0.25 : Math.min(ctx.H * 0.72, ctx.H - 0.6)), every = f.spacing ?? 2.4, off = f.from_wall ?? 0.12, out = [];
    for (let i = 0; i < n; i++) {
      const v = ceiling ? (i - (n - 1) / 2) * r * 2.6 : off + r + i * r * 2.6, yy = ceiling ? y : y - (i % 2) * r * 0.5;
      out.push({ run: oct(r).map(([a, b]) => [v + a, yy + b]), u0: 0, u1: len, part: "pipe" });
    }
    const last = ceiling ? (n - 1) / 2 * r * 2.6 + r : off + r + (n - 1) * r * 2.6 + r;
    // the brackets reach into the pipes (a pipe that only touches its bracket hangs in the air once rounded)
    for (let u = Math.min(0.4, len / 2); u < len; u += every) out.push(ceiling ? B(u, u + 0.12, -last - 0.05, last + 0.05, y - r * 0.5, ctx.H, "bracket") : B(u, u + 0.12, 0, last + 0.04, y - r - 0.1, y - r * 0.4, "bracket"));
    return out;
  },
  tray(f, ctx) {
    const w = f.width ?? 0.45, ceiling = ctx.place === "ceiling", y = f.y ?? (ceiling ? ctx.H - 0.5 : ctx.H * 0.8), v0 = ceiling ? -w / 2 : f.from_wall ?? 0.08, len = ctx.len, out = [];
    out.push(B(0, len, v0, v0 + w, y, y + 0.05, "tray"), B(0, len, v0, v0 + 0.05, y, y + 0.14, "tray"), B(0, len, v0 + w - 0.05, v0 + w, y, y + 0.14, "tray"));
    for (let u = 0.3; u < len; u += f.spacing ?? 2.4) out.push(ceiling ? B(u, u + 0.08, v0, v0 + w, y - 0.06, ctx.H, "bracket") : B(u, u + 0.08, 0, v0 + w, y - 0.08, y, "bracket"));
    return out;
  },
  beams(f, ctx) {
    // ctx.len runs along the room; each beam goes across it (v from one wall face to the other)
    const out = [], every = f.spacing ?? 3, h = f.height ?? 0.4, w = f.width ?? 0.3, top = ctx.H, across = ctx.across;
    for (let u = every / 2; u < ctx.len; u += every) {
      out.push(B(u - w / 2, u + w / 2, -across / 2, across / 2, top - 0.06, top, "beam"), B(u - 0.05, u + 0.05, -across / 2, across / 2, top - h + 0.06, top - 0.06, "beam"),
        B(u - w / 2, u + w / 2, -across / 2, across / 2, top - h, top - h + 0.06, "beam"));
    }
    return out;
  },
  railing(f, ctx) {
    const h = f.height ?? 1.05, v = f.from_wall ?? 0, y = f.y ?? 0;
    return railing(0, ctx.len, v, y, h, f.spacing ?? 1.6);
  },
  catwalk(f, ctx) {
    const y = f.y ?? 3.2, w = f.width ?? 2.4, len = ctx.len, out = [], deck = 0.2, riser = ctx.riser, tread = Math.max(riser, f.tread ?? riser);
    const steps = Math.ceil(y / riser - 1e-9), run = steps * tread, end = f.stair ?? "end", stairW = Math.min(w, f.stair_width ?? w);
    const [d0, d1] = end === "start" ? [run, len] : end === "end" ? [0, len - run] : [0, len];
    if (d1 - d0 < w * 0.5) return [];
    out.push(B(d0, d1, 0, w, y - deck, y, "deck", { walkable: true }));
    for (let u = d0 + 0.1; u < d1 - 0.1; u += f.spacing ?? 2.4) out.push(B(u, u + 0.16, w - 0.2, w - 0.04, 0, y - deck, "post"));
    out.push(B(d1 - 0.16, d1, w - 0.2, w - 0.04, 0, y - deck, "post"));
    out.push(...railing(d0, d1, w - 0.08, y, 1.05, 1.6));
    // an end with no stair is railed across
    if (end !== "start") out.push(B(d0, d0 + 0.08, 0, w - 0.08, y, y + 1.05, "rail"));
    if (end !== "end") out.push(B(d1 - 0.08, d1, 0, w - 0.08, y, y + 1.05, "rail"));
    if (end === "none") return out;
    // the stair down along the wall, its top step at the deck
    for (let i = 0; i < steps; i++) {
      const top = Math.min(y, (steps - i) * riser), a = end === "end" ? d1 + i * tread : d0 - (i + 1) * tread;
      out.push(B(a, a + tread, 0, stairW, 0, top, "tread", { walkable: true, tread: steps - 1 - i, climb: { from: 0, to: y, headroom: ctx.headroom, most: ctx.most } }));
      out.push(B(a, a + tread, stairW, stairW + 0.12, 0, top + 1, "rail"));
    }
    return out;
  },
  console(f, ctx) {
    const w = f.width ?? 1.6, d = f.depth ?? 0.7, h = f.height ?? 1, v0 = f.from_wall ?? 0.05;
    return [{ run: [[v0, 0], [v0 + d, 0], [v0 + d, h * 0.72], [v0 + d * 0.45, h], [v0, h]], u0: 0, u1: w, part: "console" }, B(w * 0.1, w * 0.9, v0 + 0.04, v0 + 0.14, h, h + 0.55, "screen")];
  },
  tank(f, ctx) {
    const r = f.radius ?? 0.9, h = Math.min(f.height ?? 2.4, ctx.H - 0.3), c = r + (f.from_wall ?? 0.1), at = (q) => q.map(([a, b]) => [r + a, c + b]);
    const out = [{ up: at(oct(r)), y0: 0, y1: h, part: "tank" }, { up: at(oct(r * 0.6)), y0: h, y1: h + 0.15, part: "tank" }];
    for (const t of [0.25, 0.7]) out.push({ up: at(oct(r + 0.04)), y0: h * t, y1: h * t + 0.1, part: "band" });
    return out;
  },
  barrier(f, ctx) {
    const n = f.n ?? 2, len = f.length ?? 2, v = (f.from_wall ?? 0.5) + 0.3, out = [];
    for (let i = 0; i < n; i++) out.push({ run: [[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.12, 0.3], [0.1, 0.8], [-0.1, 0.8], [-0.12, 0.3], [-0.3, 0.08]].map(([a, b]) => [v + a, b]), u0: i * (len + 0.05), u1: i * (len + 0.05) + len, part: "barrier" });
    return out;
  },
  lamp(f, ctx) {
    const ceiling = ctx.place === "ceiling", every = f.spacing ?? 4, out = [];
    const one = (u) => (ceiling
      ? [B(u - 0.35, u + 0.35, -0.15, 0.15, ctx.H - 0.12, ctx.H, "lamp", { lamp: { y: ctx.H - 0.3 } })]
      : [B(u - 0.25, u + 0.25, 0, 0.2, (f.y ?? 2.4) - 0.12, (f.y ?? 2.4) + 0.12, "lamp", { lamp: { y: f.y ?? 2.4, out: 0.35 } })]);
    if (ctx.place === "ceiling" || f.n > 1 || f.spacing) for (let u = Math.min(every / 2, ctx.len / 2); u < ctx.len; u += every) out.push(...one(u));
    else out.push(...one(ctx.len / 2));
    return out;
  },
};
/** A railing from u0 to u1 at v, standing on y: posts every `every` and two rails. */
function railing(u0, u1, v, y, h, every) {
  const out = [], n = Math.max(2, Math.ceil((u1 - u0) / every) + 1);
  for (let k = 0; k < n; k++) { const u = u0 + (k * (u1 - u0 - 0.08)) / (n - 1); out.push(B(u, u + 0.08, v, v + 0.08, y, y + h, "post")); }
  out.push(B(u0, u1, v, v + 0.08, y + h - 0.08, y + h, "rail"), B(u0, u1, v + 0.01, v + 0.07, y + h * 0.5, y + h * 0.5 + 0.06, "rail"));
  return out;
}
/** The footprint each type takes before it is placed (for corners and doors): its local box. */
const SIZES = { crates: (f) => [(f.size ?? 1.2) * 2.1, (f.size ?? 1.2) * 1.1], tank: (f) => [(f.radius ?? 0.9) * 2, (f.radius ?? 0.9) * 2 + 0.1], console: (f) => [f.width ?? 1.6, 0.8], barrier: (f) => [((f.length ?? 2) + 0.05) * (f.n ?? 2), 1.4], lamp: () => [0.6, 0.3] };

// ── frames: where a type's local frame stands in the room ──
/** A frame: origin (x, z), u and v unit directions in plan (one of the axes), len (along u), turn (degrees). */
function wallFrame(c, side, a, b, off = 0) {
  const fz = side === "n" ? c.z0 + FACE + off : c.z1 - FACE - off, fx = side === "w" ? c.x0 + FACE + off : c.x1 - FACE - off;
  if (side === "n" || side === "s") return { x: a, z: fz, u: [1, 0], v: [0, side === "n" ? 1 : -1], len: b - a };
  return { x: fx, z: a, u: [0, 1], v: [side === "w" ? 1 : -1, 0], len: b - a };
}
function framesOf(s, f, ctx, size, place) {
  const c = dims(s);
  if (place === "wall") {
    const side = f.side ?? "n", [a0, a1] = side === "n" || side === "s" ? [c.x0 + FACE, c.x1 - FACE] : [c.z0 + FACE, c.z1 - FACE];
    const L = Math.min(a1 - a0, f.length ?? (a1 - a0) * (f.span ?? 0.8)), mid = a0 + (a1 - a0) * (f.at ?? 0.5), a = Math.max(a0, Math.min(a1 - L, mid - L / 2));
    return [wallFrame(c, side, a, a + L)];
  }
  if (place === "corner") {
    const k = f.corner ?? "nw", side = k[0], west = k[1] === "w", [w] = size;
    return [west ? wallFrame(c, side, c.x0 + FACE + 0.05, c.x0 + FACE + 0.05 + w) : wallFrame(c, side, c.x1 - FACE - 0.05 - w, c.x1 - FACE - 0.05)];
  }
  if (place === "door") {
    const p = doorsOfRoom(s, ctx.doors).find((q) => q.a === f.door || q.b === f.door);
    if (!p) throw new Error(`rooms.${s.id}: a "kit" placed at the door to ${f.door}, but the room has no such door`);
    const [w] = size, gap = f.gap ?? 0.3, side = p.axis === "z" ? (Math.abs(p.z - c.z0) < 0.05 ? "n" : "s") : (Math.abs(p.x - c.x0) < 0.05 ? "w" : "e"), m = p.axis === "z" ? p.x : p.z;
    const hands = f.hand === "both" ? ["left", "right"] : [f.hand ?? "left"];
    return hands.map((h) => (h === "left" ? wallFrame(c, side, m - p.width / 2 - gap - w, m - p.width / 2 - gap) : wallFrame(c, side, m + p.width / 2 + gap, m + p.width / 2 + gap + w)));
  }
  if (place === "ceiling") {
    const alongX = f.axis ? f.axis === "x" : c.x1 - c.x0 >= c.z1 - c.z0, across = (alongX ? c.z1 - c.z0 : c.x1 - c.x0) - 2 * FACE, t = f.at ?? 0.5;
    return alongX ? [{ x: c.x0 + FACE, z: c.z0 + FACE + across * t, u: [1, 0], v: [0, 1], len: c.x1 - c.x0 - 2 * FACE, across }]
      : [{ x: c.x0 + FACE + across * t, z: c.z0 + FACE, u: [0, 1], v: [1, 0], len: c.z1 - c.z0 - 2 * FACE, across }];
  }
  if (place === "scatter") {
    const out = [], turns = [[[1, 0], [0, 1]], [[0, 1], [-1, 0]], [[-1, 0], [0, -1]], [[0, -1], [1, 0]]], [w, d] = size;
    for (let i = 0; i < (f.n ?? 3) * 80; i++) {
      const [u, v] = turns[Math.floor(ctx.r() * 4)], x = c.x0 + FACE + w + (c.x1 - c.x0 - 2 * FACE - 2 * w) * ctx.r(), z = c.z0 + FACE + w + (c.z1 - c.z0 - 2 * FACE - 2 * w) * ctx.r();
      out.push({ x: x - (u[0] * w + v[0] * d) / 2, z: z - (u[1] * w + v[1] * d) / 2, u, v, len: w, scatter: true });
    }
    return out;
  }
  throw new Error(`rooms.${s.id}: a "kit" is placed by wall, corner, door, scatter or ceiling, not "${place}"`);
}

/** A local piece in the room: a box, a run (a profile along x or z) or an upright prism, in the forge's metres. */
function toRoom(q, F, y0) {
  const P = (u, v) => [F.x + F.u[0] * u + F.v[0] * v, F.z + F.u[1] * u + F.v[1] * v];
  const extra = Object.fromEntries(Object.entries(q).filter(([k]) => !["u0", "u1", "v0", "v1", "y0", "y1", "run", "up"].includes(k)));
  if (q.up) return { type: "prism", pts: q.up.map(([u, v]) => P(u, v)), y0: y0 + q.y0, y1: y0 + q.y1, ...extra };
  if (q.run) {
    const [a, b] = [P(q.u0, 0), P(q.u1, 0)], axis = F.u[0] ? "x" : "z", t = (v) => (axis === "x" ? P(0, v)[1] : P(0, v)[0]);
    return { type: "profile", axis, from: Math.min(axis === "x" ? a[0] : a[1], axis === "x" ? b[0] : b[1]), to: Math.max(axis === "x" ? a[0] : a[1], axis === "x" ? b[0] : b[1]), pts: q.run.map(([v, y]) => [t(v), y0 + y]), ...extra };
  }
  const [p, r] = [P(q.u0, q.v0), P(q.u1, q.v1)];
  return { type: "box", x0: Math.min(p[0], r[0]), x1: Math.max(p[0], r[0]), z0: Math.min(p[1], r[1]), z1: Math.max(p[1], r[1]), y0: y0 + q.y0, y1: y0 + q.y1, ...extra };
}
const boxOf = (p) => {
  if (p.type === "box") return p;
  if (p.type === "prism") { const xs = p.pts.map((q) => q[0]), zs = p.pts.map((q) => q[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0: p.y0, y1: p.y1 }; }
  const ts = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
  return p.axis === "x" ? { x0: p.from, x1: p.to, z0: Math.min(...ts), z1: Math.max(...ts), y0: Math.min(...ys), y1: Math.max(...ys) } : { z0: p.from, z1: p.to, x0: Math.min(...ts), x1: Math.max(...ts), y0: Math.min(...ys), y1: Math.max(...ys) };
};
/** Does a piece stand in a doorway of the room (in plan within `clear` of its front, and below the door's head)? */
function inDoorway(b, s, doors, clear) {
  return doorsOfRoom(s, doors).some((p) => b.y0 < p.y + p.height + 0.1 && byDoor(b, { id: s.id }, [p], clear));
}

export const KIT_SHAPES = {
  /** The prop kit: `type` placed by `place` (above). */
  kit(s, f, r, ctx) {
    const build = TYPES[f.type];
    if (!build) throw new Error(`rooms.${s.id}: the kit has no type "${f.type}" (it has ${Object.keys(TYPES).join(", ")})`);
    const c = dims(s), stair = ctx.profile?.stair, size = (SIZES[f.type] ?? (() => [1.2, 1.2]))(f), lane = laneOf(s, ctx.doors), out = [];
    const place = f.place ?? (f.type === "beams" ? "ceiling" : "wall");
    if (f.type === "beams" && place !== "ceiling") throw new Error(`rooms.${s.id}: beams go on the ceiling (place "ceiling")`);
    const base = { r, place, H: c.y1 - c.y0, riser: stair?.riser ?? 0.18, headroom: stair?.headroom ?? 2.1, most: stair?.most ?? 0.2 };
    // what already stands on the floor (not what hangs overhead: beams, trays, pipes)
    const placed = (ctx.previous ?? []).filter((p) => !p.walkable && !p.opening && p.part !== "ground")
      .map((p) => (p.vs ? { x0: Math.min(...p.vs.map((v) => v[0])), x1: Math.max(...p.vs.map((v) => v[0])), y0: Math.min(...p.vs.map((v) => v[1])), z0: Math.min(...p.vs.map((v) => v[2])), z1: Math.max(...p.vs.map((v) => v[2])) } : boxOf(p))).filter((b) => b.y0 < c.y0 + 2);
    let wanted = place === "scatter" ? f.n ?? 3 : Infinity;
    for (const F of framesOf(s, f, { ...ctx, r }, size, place)) {
      if (wanted <= 0) break;
      const pieces = build(f, { ...base, len: F.len, across: F.across }).map((q) => toRoom(q, F, c.y0)).map((p) => ({
        ...p, ...(p.climb && { climb: { ...p.climb, from: c.y0 + p.climb.from, to: c.y0 + p.climb.to } }),
        ...(p.lamp && { lamp: { ...p.lamp, y: c.y0 + p.lamp.y, dir: F.v } }) }));
      if (!pieces.length) continue;
      const boxes = pieces.map(boxOf);
      if (F.scatter) {
        const all = boxes.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1), y0: c.y0, y1: c.y1 }));
        const gap = f.gap ?? 0.8;
        if (inLane(all, lane, f.lane ?? 3) || byDoor(all, s, ctx.doors, f.clear ?? 1.5) || [...placed, ...out.map(boxOf)].some((q) => all.x0 < q.x1 + gap && all.x1 > q.x0 - gap && all.z0 < q.z1 + gap && all.z1 > q.z0 - gap)) continue;
        wanted--;
      }
      // what would stand in a doorway is left out (a pipe over the door's head stays)
      pieces.forEach((p, i) => { if (!inDoorway(boxes[i], s, ctx.doors, f.clear ?? 0.3)) out.push(p); });
    }
    return out;
  },
};
