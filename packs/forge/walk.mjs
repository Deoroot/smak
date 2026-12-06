// The forge's walk: access is tested with a body that walks, not by reading the room graph (the idea of PROMENADE,
// the game's notes on HTML tools, section 7.3, reimplemented). Runs in Node and in the browser.
// - The body is a profile (BODIES): radius, height, the highest step it climbs and the highest drop it accepts.
// - Each room is a grid of CELL m. In each cell, the surfaces where one can stand: the room's floor and the top of
//   each piece or prop (steps, platforms, low crates). A surface is valid if `height` is free over the centre
//   (nothing between h + step and h + height, nor the ceiling) and below the rest of the body nothing between h + FOOT and h + height.
// - The walker is careful: from a cell to the next one only if it climbs at most `step` and drops at most `drop`;
//   so it finds the stair instead of the edge. Between rooms, only by their doors (in the direction passageGraph allows),
//   with the whole body in the opening, and stepping on the threshold (the door is at `p.y`): the step to the threshold counts.
//   The trapdoor (axis "y") is a ladder: it joins the floor below under the opening with the lid, in the floor above.
// - walk(plan) walks from the entrance and says which rooms it reaches; for those it does not, where it got stuck and what stopped it.
// - probeEdges(plan, walked): where a parapet is needed. From what was walked, an edge with a drop of PARAPET.drop or more
//   with nothing from PARAPET.min to PARAPET.max m to stop it (an opening or window with the sill at that height, or the edge
//   of a floor inside the room). Dropping onto a step does not count: the stair is floor; neither does coming down from a prop or rubble (LOOSE).
// Limits, as in PROMENADE: the body is a circle on a grid of CELL m; pieces are measured by their outline and
// their height (a slanted piece takes its box in height, except the profiles, which are measured for real); no jumps.
import { passageGraph } from "./forge.mjs";
import { pieceBox, pieceOutline } from "./shapes.mjs";
import { insideOutline } from "./shapes-round.mjs";
import { heightAt } from "./surroundings.mjs";
import MOVEMENT from "./movement.json" with { type: "json" };

/** Side of the grid cell (m). */
export const CELL = 0.15;
/** The bodies that walk: radius (m), height, step climbed without jumping, drop accepted without hesitation. */
export const BODIES = { person: { radius: 0.25, height: 1.8, step: 0.22, drop: 0.25 } };
/** What is below this height at the body's edge does not stop it (the foot passes over the edge of a step). */
export const FOOT = 0.45;
/** Parapet: an edge can be crossed if what stops it is from min to max m above the floor (max: what the player's jump
 *  climbs, movement.json; before 0.9); it is needed if the drop is `drop` or more. The marks of one
 *  edge, every `every` m at most. */
export const PARAPET = { min: 0.15, max: MOVEMENT.jump_height, drop: 0.4, every: 0.5 };
const PARAPET_DEFAULT = PARAPET;
/** An opening narrower than this (m) is a crack, not an edge: a body does not fall through it (PROMENADE's probe). */
export const CRACK = 0.3;
const CRACK_DEFAULT = CRACK;
/** Loose piece parts (like the props): they are stepped on, but their edge does not ask for a parapet. */
export const LOOSE = ["debris"];
/** How many marks each fault gives at most (the text says how many there are). */
export const MAX_MARKS = 12;

const EPS = 0.02;

/** What a piece takes up in height on the vertical of (x, z): [bottom, top] or null if it does not pass there. */
function pieceSpan(p, q, x, z) {
  if (p.type === "profile") {
    const [l, t] = p.axis === "x" ? [x, z] : [z, x];
    if (l < p.from || l > p.to) return null;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.pts.length; i++) {
      const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length];
      if ((t - a[0]) * (t - b[0]) > 0) continue;
      if (a[0] === b[0]) { lo = Math.min(lo, a[1], b[1]); hi = Math.max(hi, a[1], b[1]); continue; }
      const y = a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    return lo <= hi ? [lo, hi] : null;
  }
  if (!insideConvex(q.floorplan, x, z)) return null;
  // the ground's triangles (shapes-outdoor.mjs) carry their top's plane: stood on where it is, not at its highest
  if (p.top) return [q.y0, p.top[0] * x + p.top[1] * z + p.top[2]];
  return [q.y0, q.y1];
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
/** A prop's outline (turned box) as a polygon. */
function propOutline(p) {
  const a = (-p.turn * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const lx = (u * p.w) / 2, lz = (v * p.d) / 2; return [p.x + lx * c - lz * s, p.z + lx * s + lz * c]; });
}

/** A room's grid: per cell, the occupied spans and the surfaces where one can stand. */
function roomGrid(plan, s, body) {
  const [x0, z0, x1, z1] = s.box, y0 = s.y0 ?? 0, ceiling = s.sky ? Infinity : y0 + s.height;
  const nx = Math.max(1, Math.round((x1 - x0) / CELL)), nz = Math.max(1, Math.round((z1 - z0) / CELL));
  const n = nx * nz, cx = (i) => x0 + (i + 0.5) * CELL, cz = (j) => z0 + (j + 0.5) * CELL;
  const inside = new Uint8Array(n), spans = Array.from({ length: n }, () => []);
  // a GoldSrc sheet's walls stand half in the room (the map's wall face is half a wall inside the box): its floor ends
  // there. The body's edge below is cells, which reach a little short of its radius: that shortfall is added, so a body
  // stands no nearer the face than its radius, as the game's does
  const face = s.floorplan === "round" || !plan.profile?.wall ? 0 : plan.profile.wall / 2 + body.radius - Math.floor(body.radius / CELL + 1e-9) * CELL;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) inside[j * nx + i] = insideOutline(s, cx(i), cz(j), face) ? 1 : 0;
  // the room's solids: its pieces (not the openings or what is outside) and its props
  const solids = [];
  for (const p of plan.pieces ?? []) {
    if (p.room !== s.id || p.opening || p.outside) continue;
    const b = pieceBox(p);
    solids.push({ p, floorplan: pieceOutline(p), y0: b.y0, y1: b.y1, b, name: `${p.part ?? p.shape} (${p.rule})`, tread: p.part === "tread" || p.part === "landing", loose_one: LOOSE.includes(p.part) });
  }
  for (const p of plan.props) {
    if (p.room !== s.id) continue;
    const outline = propOutline(p), xs = outline.map((v) => v[0]), zs = outline.map((v) => v[1]);
    solids.push({ p: { type: "prism" }, floorplan: outline, y0: p.y, y1: p.y + p.h, b: { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }, name: `the prop ${p.type} (${p.rule})`, loose_one: true });
  }
  solids.forEach((q, k) => {
    const i0 = Math.max(0, Math.floor((q.b.x0 - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((q.b.x1 - x0) / CELL));
    const j0 = Math.max(0, Math.floor((q.b.z0 - z0) / CELL)), j1 = Math.min(nz - 1, Math.floor((q.b.z1 - z0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      // a piece thinner than a cell (a rail, a post: `thin`) is in every cell it touches, though no cell's middle is in it
      const t = q.p.thin ? [q.y0, q.y1] : pieceSpan(q.p, q, cx(i), cz(j));
      if (t && t[1] > t[0] - 1e-9) spans[j * nx + i].push([t[0], t[1], k]);
    }
  });
  // what takes up from a to b in cell c (the first solid that gets in), or -1
  const occupies = (c, a, b) => { for (const t of spans[c]) if (t[0] < b - EPS && t[1] > a + EPS) return t[2]; return -1; };
  // the body's edge: the cells within its radius
  const R = Math.ceil(body.radius / CELL), edge = [];
  for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) if ((di || dj) && Math.hypot(di, dj) * CELL <= body.radius + 1e-6) edge.push([di, dj]);
  // surfaces: per cell, the heights where the body fits (with the why of those that do not, for the report)
  const surfaces = new Array(n), surfaceOf = new Array(n), why = new Array(n);
  const foot = Math.max(plan.profile?.foot ?? FOOT, body.step);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, hs = [], from = [];
    if (inside[c]) {
      const cand = [[y0, -1], ...spans[c].map((t) => [t[1], t[2]])].sort((a, b) => a[0] - b[0]);
      for (const [h, k] of cand) {
        if (hs.length && Math.abs(h - hs[hs.length - 1]) < EPS) continue;
        if (h < y0 - EPS || h + body.height > ceiling + EPS) { if (h < ceiling) why[c] ??= "the ceiling"; continue; }
        const o = occupies(c, h + body.step, h + body.height);
        if (o >= 0) { why[c] ??= solids[o].name; continue; }
        let bad = null;
        for (const [di, dj] of edge) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= nx || jj >= nz || !inside[jj * nx + ii]) { bad = "the wall"; break; }
          const o2 = occupies(jj * nx + ii, h + foot, h + body.height);
          if (o2 >= 0) { bad = solids[o2].name; break; }
        }
        if (bad) { why[c] ??= bad; continue; }
        hs.push(h); from.push(k);
      }
    } else why[c] = "the wall";
    surfaces[c] = hs; surfaceOf[c] = from;
  }
  return { s, nx, nz, x0, z0, cx, cz, sup: surfaces, deSup: surfaceOf, because: why, stretches: spans, solids: solids, inside: inside, ceiling: ceiling };
}

/** How far, from a door's plane inwards, the first cell where the body fits is looked for (m): the thickness of a round
 *  wall plus the body's radius, with some slack. */
const DOOR_SEARCH = 1.2;
/** A room's cells next to a door: for each row of the opening (where the whole body fits), the first cell
 *  with a surface entering from the door's plane (or the first inside the outline, to say why not). */
function doorCells(r, p, body) {
  const out = [], plane = p.axis === "x" ? p.x : p.z, centre = p.axis === "x" ? p.z : p.x, half = p.width / 2 - body.radius + 1e-6;
  const s = r.s, inward = p.axis === "x" ? Math.sign((s.box[0] + s.box[2]) / 2 - plane) : Math.sign((s.box[1] + s.box[3]) / 2 - plane);
  for (let t = centre - half; t <= centre + half + 1e-9; t += CELL) {
    let first = null;
    for (let d = CELL / 2; d <= DOOR_SEARCH; d += CELL) {
      const [x, z] = p.axis === "x" ? [plane + inward * d, t] : [t, plane + inward * d];
      const i = Math.floor((x - r.x0) / CELL), j = Math.floor((z - r.z0) / CELL);
      if (i < 0 || j < 0 || i >= r.nx || j >= r.nz) continue;
      const c = j * r.nx + i;
      if (r.inside[c] && first === null) first = c;
      if (r.sup[c].length) { if (!out.some((o) => o.c === c)) out.push({ c, t, first: first }); first = -1; break; }
    }
    if (first >= 0 && first !== null) out.push({ c: first, t, first: first });
  }
  return out;
}
/** A room's surfaces within the trapdoor's outline, at height y (the floor below it or the lid). */
function trapdoorCells(r, p, y) {
  const out = [];
  for (let c = 0; c < r.sup.length; c++) {
    const i = c % r.nx, j = (c - i) / r.nx;
    if (Math.abs(r.cx(i) - p.x) > p.width / 2 || Math.abs(r.cz(j) - p.z) > p.length / 2) continue;
    r.sup[c].forEach((h, k) => { if (Math.abs(h - y) <= EPS) out.push({ c, k }); });
  }
  return out;
}
const canStep = (body, from, to) => to - from <= body.step + 1e-6 && from - to <= body.drop + 1e-6;

/** Walks the plan from the entrance. Returns { body, grids, seen, reached, doors, faults: [{ text, x, y, z }] }. */
export function walk(plan, { body: name = "person" } = {}) {
  const body = plan.profile?.body ?? BODIES[name]; // a GoldSrc sheet walks the GoldSrc player (goldsrc.mjs)
  const g = passageGraph(plan), rooms = new Map(plan.rooms.map((s) => [s.id, s]));
  const grids = new Map();
  for (const s of plan.rooms) if (!s.closed) grids.set(s.id, roomGrid(plan, s, body));
  // nodes: "room:cell:layer"; door links: from the node, to those of the other room
  const jumps = new Map(), doorInfo = [];
  const key = (s, c, k) => `${s}:${c}:${k}`;
  for (const [from, vs] of g) for (const { a, door: p } of vs) {
    const ra = grids.get(from), rb = grids.get(a);
    if (!ra || !rb) continue;
    if (p.axis === "y") {
      // the ladder: from each surface on one side to each of the other (the way back is set by the graph)
      const ya = from === p.lower ? p.fromY : p.y, yb = a === p.lower ? p.fromY : p.y;
      const ca = trapdoorCells(ra, p, ya), cb = trapdoorCells(rb, p, yb);
      for (const u of ca) {
        const k = key(from, u.c, u.k);
        if (!jumps.has(k)) jumps.set(k, []);
        jumps.get(k).push(...cb.map((v) => key(a, v.c, v.k)));
      }
      const reason = !ca.length ? `the trapdoor has nowhere to step in ${from} (at y ${ya})` : !cb.length ? `the trapdoor has nowhere to step in ${a} (at y ${yb})` : null;
      doorInfo.push({ door: p, from: from, a, links: ca.length * cb.length, reason: reason });
      continue;
    }
    const ca = doorCells(ra, p, body), cb = doorCells(rb, p, body);
    let n = 0, reason = null;
    if (p.width < 2 * body.radius) reason = `the door is ${p.width} m wide and the body ${2 * body.radius}`;
    else if (p.height < body.height) reason = `the door is ${p.height} m high and the body ${body.height}`;
    else {
      const hsA = [], hsB = [];
      for (const { c, t } of ca) ra.sup[c].forEach((h, k) => hsA.push({ c, t, h, k }));
      for (const { c, t } of cb) rb.sup[c].forEach((h, k) => hsB.push({ c, t, h, k }));
      // a side with no floor at the threshold's level: what takes up the first cell inside (a prop, a piece, the wall)
      const side = (r, cs, hs, room) => {
        if (hs.some((u) => Math.abs(u.h - p.y) <= Math.max(body.step, body.drop))) return null;
        const q = cs.map((o) => r.because[o.first]).find((x) => x && x !== "the wall" && x !== "the ceiling");
        return q ? `the body does not fit next to the door in ${room}: ${q} takes up the space` : !cs.length ? `the door does not open onto ${room}` : null;
      };
      reason = side(ra, ca, hsA, from) ?? side(rb, cb, hsB, a);
      for (const u of hsA) {
        if (!canStep(body, u.h, p.y)) continue;
        for (const v of hsB) {
          if (Math.abs(u.t - v.t) > CELL * 1.01 || !canStep(body, p.y, v.h)) continue;
          const k = key(from, u.c, u.k);
          if (!jumps.has(k)) jumps.set(k, []);
          jumps.get(k).push(key(a, v.c, v.k)); n++;
        }
      }
      if (!n && !reason) {
        const hA = hsA.map((u) => u.h), hB = hsB.map((v) => v.h), dA = Math.min(...hA.map((h) => Math.abs(h - p.y))), dB = Math.min(...hB.map((h) => Math.abs(h - p.y)));
        reason = dA >= dB ? `the threshold is at ${p.y.toFixed(2)} m and the floor of ${from} at ${hA.sort((x, y) => Math.abs(x - p.y) - Math.abs(y - p.y))[0].toFixed(2)} (${dA.toFixed(2)} m of step)`
          : `the threshold is at ${p.y.toFixed(2)} m and the floor of ${a} at ${hB.sort((x, y) => Math.abs(x - p.y) - Math.abs(y - p.y))[0].toFixed(2)} (${dB.toFixed(2)} m of step)`;
      }
    }
    doorInfo.push({ door: p, from: from, a, links: n, reason: reason });
  }
  // start: the entrance room's floor (not the top of a prop) closest to its centre
  const seen = new Set(), queue = [];
  const r0 = grids.get(plan.entrance);
  if (r0) {
    const [mx, mz] = [(r0.s.box[0] + r0.s.box[2]) / 2, (r0.s.box[1] + r0.s.box[3]) / 2];
    let best = null, dm = Infinity;
    const y0 = r0.s.y0 ?? 0;
    for (let c = 0; c < r0.sup.length; c++) {
      const k = r0.sup[c].findIndex((h) => Math.abs(h - y0) < EPS);
      if (k < 0) continue;
      const d = Math.hypot(r0.cx(c % r0.nx) - mx, r0.cz(Math.floor(c / r0.nx)) - mz);
      if (d < dm) { dm = d; best = [c, k]; }
    }
    if (best) { const k = key(plan.entrance, ...best); seen.add(k); queue.push(k); }
  }
  while (queue.length) {
    const k = queue.pop(), [sid, cs, ks] = k.split(":"), r = grids.get(sid), c = +cs, h = r.sup[c][+ks];
    const i = c % r.nx, j = (c - i) / r.nx;
    for (const [ii, jj] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (ii < 0 || jj < 0 || ii >= r.nx || jj >= r.nz) continue;
      const c2 = jj * r.nx + ii;
      r.sup[c2].forEach((h2, k2) => {
        if (!canStep(body, h, h2)) return;
        const kk = key(sid, c2, k2);
        if (!seen.has(kk)) { seen.add(kk); queue.push(kk); }
      });
    }
    for (const kk of jumps.get(k) ?? []) if (!seen.has(kk)) { seen.add(kk); queue.push(kk); }
  }
  const reached = new Set([...seen].map((k) => k.split(":")[0]));
  return { body: body, grids: grids, seen: seen, reached: reached, doors: doorInfo, jumps: jumps, rooms: rooms, g, faults: report(plan, { body: body, grids: grids, seen: seen, reached: reached, doors: doorInfo, rooms: rooms, g }) };
}

/** The walk's faults, with where. */
function report(plan, w) {
  const f = [];
  const point = (r, c, h) => ({ x: r.cx(c % r.nx), y: h, z: r.cz(Math.floor(c / r.nx)) });
  // each door the graph lets through, in each direction, is crossed on foot
  for (const d of w.doors) {
    if (d.links) continue;
    const p = d.door;
    f.push({ text: `walk: door ${p.id} from ${d.from} to ${d.a} is not crossed on foot: ${d.reason}`, x: p.x, y: p.y, z: p.z });
  }
  // the rooms the graph reaches and the body does not: where it got stuck, next to the door that leads to them
  const inGraph = new Set([plan.entrance]), queue = [plan.entrance];
  while (queue.length) for (const { a } of w.g.get(queue.shift()) ?? []) if (!inGraph.has(a)) { inGraph.add(a); queue.push(a); }
  for (const s of plan.rooms) {
    if (s.closed || !inGraph.has(s.id) || w.reached.has(s.id)) continue;
    const entries = w.doors.filter((d) => d.a === s.id && w.reached.has(d.from));
    if (!entries.length) { f.push({ text: `walk: ${s.id} is not reached on foot (behind rooms that are not reached either)`, x: (s.box[0] + s.box[2]) / 2, y: s.y0 ?? 0, z: (s.box[1] + s.box[3]) / 2 }); continue; }
    for (const d of entries) {
      if (!d.links) { f.push({ text: `walk: ${s.id} is not reached on foot: door ${d.door.id} from ${d.from} is not crossed (${d.reason})`, x: d.door.x, y: d.door.y, z: d.door.z }); continue; }
      // what was walked of the room before, closest to the door, and what stops it right after
      const r = w.grids.get(d.from), p = d.door;
      let best = null, dm = Infinity;
      for (const k of w.seen) {
        const [sid, cs, ks] = k.split(":");
        if (sid !== d.from) continue;
        const q = point(r, +cs, r.sup[+cs][+ks]), dd = Math.hypot(q.x - p.x, q.z - p.z);
        if (dd < dm) { dm = dd; best = { ...q, c: +cs }; }
      }
      const i = best.c % r.nx, j = Math.floor(best.c / r.nx), sx = Math.sign(p.x - best.x), sz = Math.sign(p.z - best.z);
      const next = [[i + sx, j], [i, j + sz]].filter(([a, b]) => a >= 0 && b >= 0 && a < r.nx && b < r.nz).map(([a, b]) => b * r.nx + a);
      // what stops it: in the next cell towards the door, the surface closest in height that is not reached, or what
      // takes up the cell if there is none
      const what = next.map((c2) => {
        const fresh = r.sup[c2].filter((h, k) => !w.seen.has(`${d.from}:${c2}:${k}`));
        if (!r.sup[c2].length) {
          // no room for the body: if the floor below is deep it is a drop; if not, what takes up the cell
          const below = Math.max(r.s.y0 ?? 0, ...r.stretches[c2].map((x) => x[1]).filter((y) => y <= best.y + EPS));
          if (best.y - below > w.body.drop) return `a drop of ${(best.y - below).toFixed(2)} m (it goes down at most ${w.body.drop})`;
          return r.because[c2] ?? null;
        }
        if (!fresh.length) return null;
        const h = fresh.reduce((x, y) => (Math.abs(y - best.y) < Math.abs(x - best.y) ? y : x)), dif = h - best.y;
        return `a ${dif > 0 ? "step" : "drop"} of ${Math.abs(dif).toFixed(2)} m (${dif > 0 ? `it climbs at most ${w.body.step}` : `it goes down at most ${w.body.drop}`})`;
      }).find(Boolean) ?? "what is in front";
      f.push({ text: `walk: ${s.id} is not reached on foot: the body gets stuck in ${d.from} ${dm.toFixed(1)} m from door ${p.id}, stopped by ${what}`, x: best.x, y: best.y, z: best.z });
    }
  }
  for (const id of plan.exits) {
    const s = w.rooms.get(id);
    if (s && !s.closed && inGraph.has(id) && !w.reached.has(id)) f.push({ text: `walk: exit ${id} is not reached on foot`, x: (s.box[0] + s.box[2]) / 2, y: s.y0 ?? 0, z: (s.box[1] + s.box[3]) / 2 });
  }
  return f;
}

/** The highest floor below height y at (x, z) outside room `minus`: another room, or the terrain (or 0). */
function groundOutside(plan, x, z, y, except) {
  let h = -Infinity;
  for (const s of plan.rooms) {
    if (s.id === except || !insideOutline(s, x, z)) continue;
    const y0 = s.y0 ?? 0;
    if (y0 <= y + EPS) h = Math.max(h, y0);
  }
  if (h > -Infinity) return h;
  return plan.surroundings ? heightAt(plan.surroundings, x, z) : 0;
}

/** Where a parapet is needed, from what was walked. Returns [{ text, x, y, z }] (one text per edge, its marks apart). */
export function probeEdges(plan, w) {
  const f = [], { body: body } = w, PARAPET = plan.profile?.parapet ?? PARAPET_DEFAULT, CRACK = plan.profile?.crack ?? CRACK_DEFAULT;
  // 1) openings and windows with the sill at a height that can be jumped, over a drop
  const openings = [
    ...plan.doors.filter((p) => !p.error && p.type === "window").flatMap((p) => [p.a, p.b].map((room) => ({ room: room, name: `window ${p.id} (${p.rule})`, axis: p.axis, plain: p.axis === "x" ? p.x : p.z, t0: (p.axis === "x" ? p.z : p.x) - p.width / 2, t1: (p.axis === "x" ? p.z : p.x) + p.width / 2, y: p.y }))),
    ...(plan.pieces ?? []).filter((p) => p.opening && p.shape === "openings").map((p) => {
      const b = pieceBox(p), axis = b.x1 - b.x0 < b.z1 - b.z0 ? "x" : "z";
      return { room: p.room, name: `the opening of ${p.rule}`, axis: axis, plain: axis === "x" ? (b.x0 + b.x1) / 2 : (b.z0 + b.z1) / 2, t0: axis === "x" ? b.z0 : b.x0, t1: axis === "x" ? b.z1 : b.x1, y: b.y0 };
    }),
  ];
  for (const v of openings) {
    const r = w.grids.get(v.room);
    if (!r) continue;
    const s = r.s, cxs = (s.box[0] + s.box[2]) / 2, czs = (s.box[1] + s.box[3]) / 2;
    const inward = v.axis === "x" ? Math.sign(cxs - v.plain) : Math.sign(czs - v.plain);
    const bad = [];
    for (let t = v.t0 + 0.1; t < v.t1; t += PARAPET.every) {
      // the floor walked next to the opening, on the inside
      const [xi, zi] = v.axis === "x" ? [v.plain + inward * (body.radius + CELL), t] : [t, v.plain + inward * (body.radius + CELL)];
      const i = Math.floor((xi - r.x0) / CELL), j = Math.floor((zi - r.z0) / CELL);
      if (i < 0 || j < 0 || i >= r.nx || j >= r.nz) continue;
      const c = j * r.nx + i, hs = r.sup[c].filter((h, k) => w.seen.has(`${s.id}:${c}:${k}`) && h <= v.y + EPS);
      if (!hs.length) continue;
      const h = Math.max(...hs), sill = v.y - h;
      if (sill < PARAPET.min - EPS || sill > PARAPET.max + EPS) continue;
      const [xo, zo] = v.axis === "x" ? [v.plain - inward * 0.4, t] : [t, v.plain - inward * 0.4];
      const drop = h - groundOutside(plan, xo, zo, h, s.id);
      if (drop >= PARAPET.drop) bad.push({ x: xi, y: h, z: zi, sill: sill, falls: drop });
    }
    if (bad.length) {
      const m = bad[0];
      f.push({ text: `parapet: ${v.name} in ${s.id} has the sill ${m.sill.toFixed(2)} m above the floor (it can be jumped) and outside there is a drop of ${m.falls.toFixed(1)} m: it lacks a parapet (of ${PARAPET.max} m or more)`, marks: bad });
    }
  }
  // 2) floor edges inside a room: from what was walked to a neighbouring cell with no floor close by and nothing to stop it
  for (const [sid, r] of w.grids) {
    const bad = [];
    for (let c = 0; c < r.sup.length; c++) r.sup[c].forEach((h, k) => {
      if (!w.seen.has(`${sid}:${c}:${k}`)) return;
      if (r.deSup[c][k] >= 0 && r.solids[r.deSup[c][k]].loose_one) return; // the top of a prop or rubble is not a floor with an edge
      const i = c % r.nx, j = (c - i) / r.nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        // it drops if the cells next to it, up to CRACK m, have no floor close by and nothing to stop it
        let drop = Infinity;
        for (let n = 1; n * CELL <= CRACK + 1e-6; n++) {
          const ii = i + n * di, jj = j + n * dj;
          if (ii < 0 || jj < 0 || ii >= r.nx || jj >= r.nz) { drop = 0; break; }
          const c2 = jj * r.nx + ii;
          if (!r.inside[c2] || r.stretches[c2].some((t) => t[0] < h + PARAPET.max && t[1] > h + PARAPET.min)) { drop = 0; break; } // the wall or something that stops it
          // a floor a little higher (the ground rising, up to the parapet's least) is floor at hand, not a drop beneath it
          const beneath = [[(r.s.y0 ?? 0), -1], ...r.stretches[c2].map((t) => [t[1], t[2]])].filter(([y]) => y <= h + PARAPET.min + EPS);
          const [y2, k2] = beneath.reduce((a, b) => (b[0] > a[0] ? b : a), [-Infinity, -1]);
          if (k2 >= 0 && r.solids[k2].tread) { drop = 0; break; } // onto a step: the stair is floor
          drop = Math.min(drop, h - y2);
        }
        if (drop >= PARAPET.drop) bad.push({ x: r.cx(i), y: h, z: r.cz(j), falls: drop });
      }
    });
    if (!bad.length) continue;
    const spaced = [];
    for (const m of bad) if (spaced.every((e) => Math.hypot(e.x - m.x, e.z - m.z) >= PARAPET.every)) spaced.push(m);
    const worst = bad.reduce((a, b) => (b.falls > a.falls ? b : a));
    f.push({ text: `parapet: in ${sid}, ${spaced.length} stretches of floor edge (every ${PARAPET.every} m) without a parapet; the drop is up to ${worst.falls.toFixed(1)} m`, marks: spaced });
  }
  return f;
}
