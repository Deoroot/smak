// Test of the forge's prop models (packs/forge/models.mjs, library packs/forge/models/monastery.mod):
// - the library is read without errors; each model is built with 12 seeds, each piece fits its measure and the model
//   fills it; each type of prop of the monastery has a model;
// - with the forge's seeds 1 to 3, each prop with a model has it fitted in its box (centred, base on the floor, its
//   exact measure), the wall ones with their back to the wall and the fallen ones (fallen) tipped over;
// - the lights that go on a prop (altar candle, brazier, hearth, lectern) have the model underneath, at its height;
// - the same prop gives the same model; the whole monastery does not go over MAX_TRIANGLES; models.mjs does not use Node.
//   node test/models.mjs
// --seed-faults: deliberately breaks the library or the fitting, once per check (a piece outside its measure, a ref to
//   a model that is not there, a shape that is not there, a misspelt parameter, a model that does not fill its measure,
//   the stable without a model, a material that is not there, two models that call each other in a loop, a broken
//   expression, the fitting without scaling, the wall ones not facing the wall, the fallen ones not tipped over and
//   the altar without a tabernacle under its candle) and gives PASS only if each one is seen. Writes nothing.
// Ends with PASS or FAIL (exit code 0 or 1).
import { readFileSync } from "node:fs";
import { readModels, checkModels, propModel, propWall } from "../models.mjs";
import { forge, loadSheet } from "../sheets.mjs";

/** Triangles at most in all the monastery's models (seed 1). */
const MAX_TRIANGLES = 40000;
/** Error allowed when fitting a model in its box (m). */
const TOL = 1e-3;
/** How much the model under a light may fall short of the top of its prop (m). */
const LIGHT_TOL = 0.05;

const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };
const TEXT = readFileSync(new URL("../models/monastery.mod", import.meta.url), "utf8");
const library = (t = TEXT) => readModels(t, "monastery.mod");
const plans = [1, 2, 3].map((s) => forge(loadSheet("monastery"), s));
const types = [...new Set(plans.flatMap((p) => p.props.map((q) => q.type)))];

// ── checks (they return faults) ──
const ofLibrary = (lib) => checkModels(lib, types, 12);
/** Fitting: each prop with a model, in its box; the wall ones facing the wall; the fallen ones, tipped over. */
function ofFitting(lib, options = {}) {
  const f = [];
  for (const plan of plans) {
    const rooms = new Map(plan.rooms.map((s) => [s.id, s]));
    plan.props.forEach((p, i) => {
      const m = propModel(lib, p, rooms.get(p.room), options);
      if (!m) return;
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (const { pos } of m) for (let k = 0; k < pos.length; k += 3) for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], pos[k + j]); max[j] = Math.max(max[j], pos[k + j]); }
      const wants = [[-p.w / 2, p.w / 2], [0, p.h], [-p.d / 2, p.d / 2]];
      if (wants.some(([a, b], j) => Math.abs(min[j] - a) > TOL || Math.abs(max[j] - b) > TOL)) f.push(`seed ${plan.seed}, prop ${i} (${p.type}): does not fit its box ${p.w},${p.h},${p.d} (from ${min.map((c) => c.toFixed(2))} to ${max.map((c) => c.toFixed(2))})`);
      const wall = propWall(p, rooms.get(p.room)), e = m.turn.upper_back;
      if (wall && e[0] * wall[0] + e[2] * wall[1] < 0.7) f.push(`seed ${plan.seed}, prop ${i} (${p.type}): its back is not to the wall`);
      if (p.fallen && m.turn.tipping.every((g) => g === 0)) f.push(`seed ${plan.seed}, prop ${i} (${p.type}): it is fallen and the model is not`);
    });
  }
  return f;
}
/** The highest point of the model on the vertical of its centre (x = z = 0): a ray against each triangle. */
function heightAtCentre(m) {
  let top = -Infinity;
  for (const { pos } of m) for (let k = 0; k < pos.length; k += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = pos.slice(k, k + 9);
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue; // edge on
    const u = ((bz - cz) * (0 - cx) + (cx - bx) * (0 - cz)) / det, v = ((cz - az) * (0 - cx) + (ax - cx) * (0 - cz)) / det, w = 1 - u - v;
    if (u >= -1e-9 && v >= -1e-9 && w >= -1e-9) top = Math.max(top, u * ay + v * by + w * cy);
  }
  return top;
}
/** Under each light that goes on a prop, the model reaches the top of the prop (if not, the candle floats). */
function ofLights(lib) {
  const f = [];
  for (const plan of plans) {
    const rooms = new Map(plan.rooms.map((s) => [s.id, s]));
    for (const l of plan.lights) {
      if (!l.object?.on) continue;
      const p = plan.props.find((q) => q.type === l.object.on && Math.abs(q.x - l.x) < 1e-6 && Math.abs(q.z - l.z) < 1e-6);
      const m = p && propModel(lib, p, rooms.get(p.room));
      if (!m) continue;
      const top = heightAtCentre(m);
      if (top < p.h - LIGHT_TOL) f.push(`seed ${plan.seed}: the ${l.source} on ${p.type} floats (the model reaches ${top.toFixed(2)} m under it; the prop measures ${p.h})`);
    }
  }
  return f;
}

if (!seedFaults) {
  const lib = library();
  ok(lib.errors.length === 0, `the library is read: ${lib.models.size} models${lib.errors.length ? ` (${lib.errors.join("; ")})` : ""}`);
  const fb = ofLibrary(lib);
  ok(fb.length === 0, `each model is built, fits its measure and fills it; the ${types.length} types of prop have a model${fb.length ? `: ${fb.slice(0, 3).join("; ")}` : ""}`);
  const fe = ofFitting(lib);
  const n = plans.reduce((s, p) => s + p.props.length, 0);
  ok(fe.length === 0, `the ${n} props of 3 seeds, fitted in their box, the wall ones with their back to the wall and the fallen ones tipped over${fe.length ? `: ${fe.slice(0, 3).join("; ")}` : ""}`);
  const fl = ofLights(lib);
  ok(fl.length === 0, `the lights on a prop have the model underneath${fl.length ? `: ${fl.join("; ")}` : ""}`);
  const p0 = plans[0].props[0], s0 = plans[0].rooms.find((s) => s.id === p0.room);
  const a = propModel(lib, p0, s0), b = propModel(lib, p0, s0);
  ok(JSON.stringify(a.map((x) => [x.mat, Array.from(x.pos)])) === JSON.stringify(b.map((x) => [x.mat, Array.from(x.pos)])), "the same prop gives the same model");
  const rooms = new Map(plans[0].rooms.map((s) => [s.id, s]));
  const tris = plans[0].props.reduce((s, p) => s + (propModel(lib, p, rooms.get(p.room)) ?? []).reduce((t, x) => t + x.pos.length / 9, 0), 0);
  ok(tris <= MAX_TRIANGLES, `${tris} triangles in the monastery's props (at most ${MAX_TRIANGLES})`);
  ok(!/from\s+["']node:/.test(readFileSync(new URL("../models.mjs", import.meta.url), "utf8")), "models.mjs does not use Node (it runs in the browser)");
} else {
  const withExtra = (extra) => library(`${TEXT}\n${extra}\n`);
  const cases = [
    ["a piece outside its measure", () => ofLibrary(withExtra("model bad size=1,1,1\npiece bad shape=box size=1,1,1 at=0.4,0,0 mat=boards")), /goes out of its measure/],
    ["a ref to a model that is not there", () => ofLibrary(withExtra("model bad size=1,1,1\npiece bad shape=ref model=not_there size=1,1,1")), /ref to a model that does not exist/],
    ["a shape that is not there", () => ofLibrary(withExtra("model bad size=1,1,1\npiece bad shape=torus size=1,1,1 mat=boards")), /there is no shape "torus"/],
    ["a misspelt parameter", () => ofLibrary(withExtra("model bad size=1,1,1\npiece bad shape=box measures=1,1,1 mat=boards")), /does not take measures/],
    ["a model that does not fill its measure", () => ofLibrary(withExtra("model bad size=1,1,1\npiece bad shape=box size=1,0.5,1 mat=boards")), /fills only/],
    ["the stable without a model", () => ofLibrary(library(TEXT.replace(/\b(model|piece) stable\b/g, "$1 stable_no"))), /the prop "stable" has no model/],
    ["a material that is not there", () => ofLibrary(withExtra("model bad size=1,1,1\npiece bad shape=box size=1,1,1 mat=marble")), /there is no material "marble"/],
    ["two models in a loop", () => ofLibrary(withExtra("model ma size=1,1,1\npiece ma shape=ref model=mb\nmodel mb size=1,1,1\npiece mb shape=ref model=ma")), /in a loop/],
    ["a broken expression", () => ofLibrary(withExtra("model bad size=1,1,1\npiece bad shape=box size=W*,1,1 mat=boards")), /incomplete expression/],
    ["the fitting without scaling", () => ofFitting(library(), { rescale: false }), /does not fit its box/],
    ["the wall ones not facing the wall", () => ofFitting(library(), { lookWall: false }), /its back is not to the wall/],
    ["the fallen ones not tipped over", () => ofFitting(library(), { overturn: false }), /it is fallen and the model is not/],
    ["the altar without a tabernacle", () => ofLights(library(TEXT.replace(/^piece altar shape=box at=0,1\.05,0 .*$/m, ""))), /the candle on altar floats/],
  ];
  for (const [name, f, re] of cases) {
    let r;
    try { r = f(); } catch (e) { r = [`threw: ${e.message}`]; }
    const seen = r.find((t) => re.test(t));
    ok(!!seen, `seeded "${name}": ${seen ?? `NOT seen (${r.slice(0, 2).join("; ") || "no faults"})`}`);
  }
}
console.log(faults ? `FAIL: ${faults} checks failed` : seedFaults ? "PASS: every seeded fault is seen" : "PASS: the prop models are read, built, fitted and lit as they should");
process.exit(faults ? 1 : 0);
