// Models of the forge: props made of simple pieces, written in a line format (models/*.mod) and assembled to the
// measure of each prop. The idea is that of the Habitat Forge models (reimplemented, see
// the game's notes on HTML tools): few shapes, repetitions with i, random variants and models inside models.
// No engine or Node: the viewer reads it (viewer/models.js) and the test (test/models.mjs).
//
// Axes like the rest of the forge: x across (W), y up (H), z deep (D); the origin at the centre of the base.
// The front of the model faces +z and its back (-z) goes against the wall in wall props.
// The .mod text format keeps its Spanish keywords (model, var, piece, size, shape, random...): it is a file format.
//
//   # comment
//   model bed size=0.9,0.6,2              default measure (W,H,D); the prop brings its own and the model is made to it
//   var bed c=#8a7a5a|#6e6248  height=random(0.5,0.6)     random variables per copy (a|b picks one; text or number)
//   piece bed shape=box at=0,0.25,0 size=W,0.1,D mat=boards n=4 when=i>0 rot=0,90,0
//
// In expressions: numbers, + - * / %, parentheses, W H D, i (the copy, from 0 to n-1), n, the variables, and random(a,b),
// min, max, abs, floor, round, sqrt, sin and cos (in degrees). A value with | picks at random in each copy.
// mat: a material of materials.mjs (painted with its texture) or a colour #rrggbb (always flat). $var: its text.
// rot=x,y,z in degrees, around `at`: first z, then x, then y.
import { hull, prism, profile } from "./viewer/geometry.mjs";
import { MATERIALS } from "./materials.mjs";
import { random } from "./forge.mjs";
import { direction } from "./use.mjs";

/** Slack (m) with which a piece may go out of its model's measure. */
export const SLACK = 0.02;
/** How much of its measure the model has to fill in each axis (otherwise, putting it to the prop's measure deforms it). */
export const FILL = 0.85;
/** Maximum depth of models inside models (more: a loop). */
const MAX_DEPTH = 6;
/** Default sides of the round shapes. */
const SIDES = 8;

// -- expressions (no eval) --
const FUNC = {
  min: Math.min, max: Math.max, abs: Math.abs, floor: Math.floor, round: Math.round, sqrt: Math.sqrt,
  sin: (g) => Math.sin((g * Math.PI) / 180), cos: (g) => Math.cos((g * Math.PI) / 180),
};
const exprCache = new Map();
/** Compiles an expression to a function (vars, r) -> number. Throws an Error if it is not understood. */
function compile(text) {
  if (exprCache.has(text)) return exprCache.get(text);
  const toks = [], re = /\s*(\d+\.?\d*|\.\d+|[A-Za-z_]\w*|[-+*/%(),<>=!]=?|.)/y;
  for (let m; re.lastIndex < text.length && (m = re.exec(text));) if (m[1].trim()) toks.push(m[1]);
  let k = 0;
  const peek = () => toks[k], take = (t) => { if (toks[k] !== t) throw new Error(`expected "${t}" in "${text}"`); k += 1; };
  const compare = () => {
    let a = sum();
    while (["<", ">", "<=", ">=", "==", "!="].includes(peek())) {
      const op = toks[k++], b = sum(), x = a;
      a = (v, r) => { const p = x(v, r), q = b(v, r); return +(op === "<" ? p < q : op === ">" ? p > q : op === "<=" ? p <= q : op === ">=" ? p >= q : op === "==" ? p === q : p !== q); };
    }
    return a;
  };
  const sum = () => {
    let a = product();
    while (peek() === "+" || peek() === "-") { const op = toks[k++], b = product(), x = a; a = op === "+" ? (v, r) => x(v, r) + b(v, r) : (v, r) => x(v, r) - b(v, r); }
    return a;
  };
  const product = () => {
    let a = unary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = toks[k++], b = unary(), x = a;
      a = op === "*" ? (v, r) => x(v, r) * b(v, r) : op === "/" ? (v, r) => x(v, r) / b(v, r) : (v, r) => x(v, r) % b(v, r);
    }
    return a;
  };
  const unary = () => { if (peek() === "-") { k += 1; const a = unary(); return (v, r) => -a(v, r); } return atom(); };
  const atom = () => {
    const t = toks[k++];
    if (t === undefined) throw new Error(`incomplete expression: "${text}"`);
    if (t === "(") { const a = compare(); take(")"); return a; }
    if (/^[\d.]/.test(t)) { const n = Number(t); return () => n; }
    if (!/^[A-Za-z_]/.test(t)) throw new Error(`cannot understand "${t}" in "${text}"`);
    if (peek() === "(") {
      k += 1;
      const args = [];
      if (peek() !== ")") { args.push(compare()); while (peek() === ",") { k += 1; args.push(compare()); } }
      take(")");
      if (t === "random") { if (args.length !== 2) throw new Error(`random(a,b) takes two numbers: "${text}"`); return (v, r) => { const a = args[0](v, r), b = args[1](v, r); return a + (b - a) * r(); }; }
      const f = FUNC[t];
      if (!f) throw new Error(`there is no function "${t}" in "${text}"`);
      return (v, r) => f(...args.map((a) => a(v, r)));
    }
    return (v) => {
      const x = v[t];
      if (typeof x !== "number") throw new Error(x === undefined ? `there is no variable "${t}" in "${text}"` : `"${t}" is a text (${x}), not a number`);
      return x;
    };
  };
  const f = compare();
  if (k !== toks.length) throw new Error(`extra "${toks.slice(k).join("")}" in "${text}"`);
  exprCache.set(text, f);
  return f;
}
/** Splits by `sep` outside parentheses. */
function split(t, sep) {
  const out = []; let level = 0, start = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "(") level += 1; else if (t[i] === ")") level -= 1;
    else if (t[i] === sep && level === 0) { out.push(t.slice(start, i)); start = i + 1; }
  }
  out.push(t.slice(start));
  return out;
}

// -- reading --
/** Reads the text of a library: { models: Map(name -> { name, size, vars, pieces, where }), errors }. */
export function readModels(text, file = "models") {
  const models = new Map(), errors = [];
  text.split(/\r?\n/).forEach((raw, n) => {
    const line = raw.replace(/#(?![0-9a-fA-F]{6}\b).*$/, "").trim(); // # comments, except a colour #rrggbb
    if (!line) return;
    const where = `${file}:${n + 1}`;
    const [key, name, ...rest] = line.split(/\s+/);
    const params = {};
    for (const p of rest) {
      const i = p.indexOf("=");
      if (i <= 0) { errors.push(`${where}: "${p}" is not key=value`); continue; }
      params[p.slice(0, i)] = p.slice(i + 1);
    }
    if (key === "model") {
      if (models.has(name)) errors.push(`${where}: the model "${name}" was already there`);
      if (!params.size) errors.push(`${where}: the model "${name}" does not say its measure`);
      models.set(name, { name: name, size: params.size, vars: [], pieces: [], where: where });
    } else if (key === "var" || key === "piece") {
      const m = models.get(name);
      if (!m) { errors.push(`${where}: "${key}" of a model that does not exist ("${name}")`); return; }
      if (key === "var") m.vars.push(...Object.entries(params));
      else m.pieces.push({ params, where: where });
    } else errors.push(`${where}: I do not know what "${key}" is (model, var or piece)`);
  });
  return { models, errors };
}

// -- shapes: loose triangles { pos, nor } in the piece's place (base at 0, before turning) --
const circle = (n, rx, rz, y, phase = 0) => Array.from({ length: n }, (_, k) => { const a = phase + (2 * Math.PI * k) / n; return [Math.cos(a) * rx, y, Math.sin(a) * rz]; });
/** Parameters each shape accepts (besides shape, at, rot, n, when, mat). */
const PARAMS = {
  box: ["size"], ramp: ["size", "h2"], cylinder: ["r", "h", "r2", "sides"], sphere: ["r", "sides"], dome: ["r", "sides"],
  tube: ["from", "a", "r", "sides"], prism: ["pts", "h"], profile: ["pts", "length"], arch: ["r", "g", "length", "sides"],
  ring: ["r", "g", "width", "sides"], ref: ["model", "size", "using"],
};
const COMMON = ["shape", "at", "rot", "n", "when", "mat"];
const SHAPES = {
  box: (q) => { const [w, h, d] = q.vec("size", 3); return hull([0, 1].flatMap((a) => [0, 1].flatMap((b) => [0, 1].map((c) => [(a - 0.5) * w, b * h, (c - 0.5) * d])))); },
  /** Box whose lid falls from h (behind, -z) to h2 (in front, +z). */
  ramp: (q) => { const [w, h, d] = q.vec("size", 3), h2 = q.num("h2", 0); return hull([-w / 2, w / 2].flatMap((x) => [[x, 0, -d / 2], [x, h, -d / 2], [x, 0, d / 2], [x, Math.max(h2, 1e-4), d / 2]])); },
  /** Vertical cylinder (r or rx,rz); r2: the top radius in parts of the bottom one (0: a cone). */
  cylinder: (q) => {
    const [rx, rz = rx] = q.vec("r"), h = q.num("h"), r2 = q.num("r2", 1), n = q.num("sides", SIDES);
    return hull([...circle(n, rx, rz, 0, Math.PI / n), ...(r2 > 0 ? circle(n, rx * r2, rz * r2, h, Math.PI / n) : [[0, h, 0]])]);
  },
  /** Sphere (r or rx,ry,rz) resting on `at`. */
  sphere: (q) => { const [rx, ry = rx, rz = rx] = q.vec("r"), n = q.num("sides", SIDES); return hull(ball(n, rx, ry, rz, -1)); },
  /** Upper half sphere, with the base at `at`. */
  dome: (q) => { const [rx, ry = rx, rz = rx] = q.vec("r"), n = q.num("sides", SIDES); return hull(ball(n, rx, ry, rz, 0)); },
  /** Tube from `from` to `a` (relative to `at`). */
  tube: (q) => {
    const from = q.vec("from", 3), to = q.vec("a", 3), r = q.num("r"), n = q.num("sides", 6);
    const axis = to.map((v, k) => v - from[k]), l = Math.hypot(...axis);
    if (l < 1e-6) throw new Error("tube of length 0");
    const e = axis.map((v) => v / l), t = Math.abs(e[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize(cross(e, t)), v = cross(e, u);
    const pts = [];
    for (const c of [from, to]) for (let k = 0; k < n; k++) { const g = (2 * Math.PI * k) / n; pts.push([0, 1, 2].map((j) => c[j] + r * (Math.cos(g) * u[j] + Math.sin(g) * v[j]))); }
    return hull(pts);
  },
  /** Plan pts x,z;x,z;... raised from 0 to h (may be non-convex). */
  prism: (q) => prism(q.pts("pts"), 0, q.num("h")),
  /** Section pts z,y;z,y;... along x (length, centred). */
  profile: (q) => { const l = q.num("length"); return profile(q.pts("pts"), "x", -l / 2, l / 2); },
  /** Half ring (outer radius r, thickness g) in the z-y plane, of length `length` in x, with the feet at y = 0. */
  arch: (q) => {
    const r = q.num("r"), g = q.num("g"), l = q.num("length"), n = q.num("sides", SIDES);
    const outer = Array.from({ length: n + 1 }, (_, k) => [r * Math.cos((Math.PI * k) / n), r * Math.sin((Math.PI * k) / n)]);
    const inner = outer.map(([z, y]) => [(z * (r - g)) / r, (y * (r - g)) / r]).reverse();
    return profile([...outer, ...inner], "x", -l / 2, l / 2);
  },
  /** Whole ring (a wheel): outer radius r, thickness g, width in x; in the z-y plane, touching the ground at `at`. */
  ring: (q) => {
    const r = q.num("r"), g = q.num("g"), an = q.num("width"), n = q.num("sides", 12);
    const pos = [], nor = [];
    for (let k = 0; k < n; k++) {
      const pts = [];
      for (const a of [(2 * Math.PI * k) / n, (2 * Math.PI * (k + 1)) / n]) for (const rr of [r, r - g]) for (const x of [-an / 2, an / 2]) pts.push([x, r + rr * Math.sin(a), rr * Math.cos(a)]);
      const t = hull(pts);
      pos.push(...t.pos); nor.push(...t.nor);
    }
    return { pos, nor };
  },
};
function ball(n, rx, ry, rz, from) {
  const pts = [], rings = Math.max(2, Math.round(n / 2));
  for (let j = from < 0 ? 0 : rings; j <= 2 * rings; j++) {
    const b = (Math.PI * (j - rings)) / (2 * rings), y = Math.sin(b), c = Math.cos(b);
    if (c < 1e-6) pts.push([0, (y * ry) + (from < 0 ? ry : 0), 0]);
    else pts.push(...circle(n, rx * c, rz * c, y * ry + (from < 0 ? ry : 0), j % 2 ? Math.PI / n : 0));
  }
  return pts;
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

/** Turns a point (degrees): first z, then x, then y. */
function rotate([x, y, z], [gx, gy, gz]) {
  const r = Math.PI / 180;
  if (gz) { const c = Math.cos(gz * r), s = Math.sin(gz * r); [x, y] = [x * c - y * s, x * s + y * c]; }
  if (gx) { const c = Math.cos(gx * r), s = Math.sin(gx * r); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (gy) { const c = Math.cos(gy * r), s = Math.sin(gy * r); [x, z] = [x * c + z * s, -x * s + z * c]; }
  return [x, y, z];
}

// -- assembly --
/** The meshes of a model to the measure [W, H, D]: { size, meshes: Map(mat -> { pos, nor }), pieces: [{ where, min, max }] }.
 *  r: the random generator (forge.mjs random); with: variables that come from outside (a ref). Throws an Error with where if something fails. */
export function buildModel(lib, name, size, r, extra = {}, depth = 0) {
  const m = lib.models.get(name);
  if (!m) throw new Error(`there is no model "${name}"`);
  if (depth > MAX_DEPTH) throw new Error(`models inside models in a loop (${name})`);
  const v = { W: size[0], H: size[1], D: size[2], ...extra };
  for (const [k, t] of m.vars) {
    if (k in extra) continue;
    const ops = split(t, "|"), o = ops[Math.floor(r() * ops.length)];
    v[k] = /^[#A-Za-z_][\w#]*$/.test(o) && !(o in v) && !FUNC[o] ? o : atWhere(`${m.where} (var ${k})`, () => compile(o)(v, r));
  }
  const meshes = new Map(), pieces = [];
  const emit = (mat, t, turn, at, where) => {
    if (!meshes.has(mat)) meshes.set(mat, { pos: [], nor: [] });
    const out = meshes.get(mat), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < t.pos.length; k += 3) {
      const p = rotate([t.pos[k], t.pos[k + 1], t.pos[k + 2]], turn).map((c, j) => c + at[j]);
      out.pos.push(...p); out.nor.push(...rotate([t.nor[k], t.nor[k + 1], t.nor[k + 2]], turn));
      for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], p[j]); max[j] = Math.max(max[j], p[j]); }
    }
    pieces.push({ where: where, min, max });
  };
  for (const pz of m.pieces) {
    atWhere(pz.where, () => {
      const P = pz.params, shape = P.shape;
      if (!SHAPES[shape] && shape !== "ref") throw new Error(`there is no shape "${shape}" (there are ${[...Object.keys(SHAPES), "ref"].join(", ")})`);
      const bad = Object.keys(P).filter((k) => !COMMON.includes(k) && !PARAMS[shape].includes(k));
      if (bad.length) throw new Error(`the shape ${shape} does not take ${bad.join(", ")} (it takes ${PARAMS[shape].join(", ")})`);
      const n = P.n ? Math.round(compile(P.n)(v, r)) : 1;
      for (let i = 0; i < n; i++) {
        const vi = { ...v, i, n };
        const raw = (k) => { const ops = split(P[k], "|"); return ops.length > 1 ? ops[Math.floor(r() * ops.length)] : ops[0]; };
        const num = (k, def) => (P[k] === undefined ? (def === undefined ? missing(k) : def) : compile(raw(k))(vi, r));
        const vec = (k, len) => { if (P[k] === undefined) missing(k); const xs = split(raw(k), ",").map((e) => compile(e)(vi, r)); if (len && xs.length !== len) throw new Error(`${k} takes ${len} numbers`); return xs; };
        const pts = (k) => { if (P[k] === undefined) missing(k); return raw(k).split(";").map((p) => { const xy = split(p, ",").map((e) => compile(e)(vi, r)); if (xy.length !== 2) throw new Error(`${k}: each point takes 2 numbers`); return xy; }); };
        if (P.when !== undefined && !num("when")) continue;
        const at = P.at ? vec("at", 3) : [0, 0, 0], turn = P.rot ? vec("rot", 3) : [0, 0, 0];
        if (shape === "ref") {
          const sub = lib.models.get(P.model);
          if (!sub) throw new Error(`ref to a model that does not exist ("${P.model}")`);
          const med = P.size ? vec("size", 3) : sizeOf(lib, P.model, r);
          const withSub = {};
          if (P.using) for (const kv of P.using.split(";")) { const [a, b] = kv.split(":"); withSub[a] = /^[#A-Za-z_][\w#]*$/.test(b) && typeof vi[b] === "string" ? vi[b] : compile(b)(vi, r); }
          const s = buildModel(lib, P.model, med, r, withSub, depth + 1);
          for (const [mat, t] of s.meshes) emit(mat, t, turn, at, pz.where);
          continue;
        }
        const mat = P.mat === undefined ? missing("mat") : (() => { const t = raw("mat"); return t.startsWith("$") ? String(vi[t.slice(1)] ?? missing(t)) : t; })();
        if (!/^#[0-9a-fA-F]{6}$/.test(mat) && !Object.hasOwn(MATERIALS, mat)) throw new Error(`there is no material "${mat}" (nor is it a colour #rrggbb)`);
        const t = SHAPES[shape]({ num, vec, pts });
        if (!t) throw new Error(`the shape ${shape} comes out flat or empty`);
        emit(mat, t, turn, at, pz.where);
      }
    });
  }
  return { size: size, meshes: meshes, pieces: pieces };
}
const missing = (k) => { throw new Error(`missing ${k}`); };
function atWhere(where, f) {
  try { return f(); } catch (e) { if (/^\S+:\d+/.test(e.message)) throw e; throw new Error(`${where}: ${e.message}`); }
}
/** The default measure of a model. */
export function sizeOf(lib, name, r = random(1)) {
  const m = lib.models.get(name);
  return split(m.size, ",").map((e) => compile(e)({}, r));
}

/** Checks a library: each model is assembled (with several seeds) without errors, each piece fits in its measure and the
 *  model fills it; and each type of `types` (the props of a plan) has a model. Returns the faults (strings). */
export function checkModels(lib, types = [], seeds = 6) {
  const f = [...lib.errors];
  for (const [name, m] of lib.models) {
    for (let s = 1; s <= seeds; s++) {
      let res;
      try { const r = random(s * 7919 + 1); res = buildModel(lib, name, sizeOf(lib, name, r), r); } catch (e) { f.push(`${name}: ${e.message}`); break; }
      const [W, H, D] = res.size, lo = [-W / 2, 0, -D / 2], hi = [W / 2, H, D / 2];
      const outside = res.pieces.find((p) => p.min.some((c, j) => c < lo[j] - SLACK) || p.max.some((c, j) => c > hi[j] + SLACK));
      if (outside) { f.push(`${outside.where}: a piece of "${name}" goes out of its measure ${W},${H},${D} (from ${outside.min.map((c) => c.toFixed(2))} to ${outside.max.map((c) => c.toFixed(2))}; seed ${s})`); break; }
      const min = [0, 1, 2].map((j) => Math.min(...res.pieces.map((p) => p.min[j]))), max = [0, 1, 2].map((j) => Math.max(...res.pieces.map((p) => p.max[j])));
      const little = [0, 1, 2].find((j) => max[j] - min[j] < FILL * res.size[j]);
      if (little !== undefined) { f.push(`${m.where}: "${name}" fills only ${(max[little] - min[little]).toFixed(2)} of ${res.size[little]} m in ${"xyz"[little]} (seed ${s}): it would be deformed at the prop's measure`); break; }
    }
  }
  for (const t of new Set(types)) if (!lib.models.has(t)) f.push(`the prop "${t}" has no model`);
  return f;
}

// -- fitting to a prop --
/** The 90 degree turns that are tried: [tip over, turn y]. */
const TURNS_Y = [0, 90, 180, 270];
const TIPS = [[0, 0, 0], [0, 0, 90], [0, 0, -90], [90, 0, 0], [-90, 0, 0]];
const hashText = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

/** Which way a prop's back lies, in the prop's axes (its group, turned `turn`): [x, z] or null. That of a prop with
 *  `front` (wall props and barricades, forge.mjs) is the opposite of its front; otherwise, that of a wall prop is its
 *  nearest wall; the others have no back. */
export function propWall(p, room) {
  let wx, wz;
  if (p.front !== undefined) [wx, wz] = direction(p.front).map((v) => -v);
  else {
    if (!room || !/\] wall\b/.test(p.rule ?? "")) return null;
    const [x0, z0, x1, z1] = room.box;
    const sides = [[p.x - x0, [-1, 0]], [x1 - p.x, [1, 0]], [p.z - z0, [0, -1]], [z1 - p.z, [0, 1]]];
    [wx, wz] = sides.sort((a, b) => a[0] - b[0])[0][1];
  }
  const a = (p.turn * Math.PI) / 180;
  return [wx * Math.cos(a) - wz * Math.sin(a), wx * Math.sin(a) + wz * Math.cos(a)];
}

/** The model of a prop in the axes of its group (centre of the base at 0, w in x, d in z): [{ mat, pos, nor }] with
 *  Float32Array, or null if its type has no model. room: the prop's (for the wall of wall props).
 *  options (to seed faults in the test): lookWall, rescale, overturn. */
export function propModel(lib, p, room, { lookWall = true, rescale = true, overturn = true } = {}) {
  if (!lib.models.has(p.type)) return null;
  const seed = hashText(`${p.type}|${p.x.toFixed(3)}|${p.z.toFixed(3)}`), r = random(seed);
  const med = sizeOf(lib, p.type, r), box = [p.w, p.h, p.d], wall = lookWall ? propWall(p, room) : null;
  // the 90 degree turn that best matches the model's measure to the prop's box (and, in wall props, the back to the wall)
  let best = null;
  for (const tip of p.fallen && overturn ? TIPS.slice(1) : TIPS.slice(0, 1)) for (const gy of TURNS_Y) {
    const g = (q) => rotate(rotate(q, tip), [0, gy, 0]);
    const dims = g(med).map(Math.abs);
    let score = dims.reduce((s, d, j) => s + Math.abs(Math.log(Math.max(d, 1e-3) / Math.max(box[j], 1e-3))), 0);
    if (wall) { const e = g([0, 0, -1]); if (e[0] * wall[0] + e[2] * wall[1] < 0.7) score += 10; }
    score += (((seed >> 3) + gy / 90) % 4) * 1e-4; // on a tie, one at random (the symmetric ones do not all look the same way)
    if (!best || score < best.note) best = { note: score, g, dims, tipping: tip, gy };
  }
  // the prop's measure in the model's axes, to assemble it already at its size (so it is not stretched: more legs, not fatter)
  const inModel = [0, 1, 2].map((j) => { const e = [0, 0, 0]; e[j] = 1; const q = best.g(e).map(Math.abs); return box[q.indexOf(Math.max(...q))]; });
  const res = buildModel(lib, p.type, inModel, r);
  // turned, fitted in the prop's box: centre in x, z; base at y = 0
  const out = [], min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const turned = [...res.meshes].map(([mat, t]) => {
    const pos = new Float32Array(t.pos.length), nor = new Float32Array(t.nor.length);
    for (let k = 0; k < t.pos.length; k += 3) {
      const q = best.g([t.pos[k], t.pos[k + 1], t.pos[k + 2]]), n = best.g([t.nor[k], t.nor[k + 1], t.nor[k + 2]]);
      for (let j = 0; j < 3; j++) { pos[k + j] = q[j]; nor[k + j] = n[j]; min[j] = Math.min(min[j], q[j]); max[j] = Math.max(max[j], q[j]); }
    }
    return { mat, pos, nor };
  });
  const scale = [0, 1, 2].map((j) => (rescale ? box[j] / Math.max(max[j] - min[j], 1e-4) : 1));
  const centre = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  for (const { mat, pos, nor } of turned) {
    for (let k = 0; k < pos.length; k += 3) {
      const nn = [0, 1, 2].map((j) => nor[k + j] / scale[j]), l = Math.hypot(...nn) || 1;
      for (let j = 0; j < 3; j++) { pos[k + j] = (pos[k + j] - centre[j]) * scale[j]; nor[k + j] = nn[j] / l; }
    }
    out.push({ mat, pos, nor });
  }
  out.turn = { tipping: best.tipping, y: best.gy, upper_back: best.g([0, 0, -1]) };
  return out;
}

/** The flat colour of a model material: its own if it is #rrggbb, or the first ink of the material. */
export const materialColour = (mat) => (mat.startsWith("#") ? mat : MATERIALS[mat].inks[0]);
