// Test of the viewer's walk (packs/forge/viewer/walk.js): it carries the player's movement (viewer/movement.js over
// packs/forge/movement.json). In a browser without a window (Playwright, from packs/forge/node_modules), in the
// monastery, walking without a keyboard through window.viewer.walk at 60 steps/s:
//   - the top speed walking is movement.json's (2.6 m/s), running 4.6 and backwards 0.6 of the walking one;
//   - 0.12 s after starting it goes at ~63 % of walking (the response exponential, 9/s);
//   - the jump (the "jump" key, Space) rises ~1.3 m and comes back to the floor; without pressing it does not jump;
//   - a spiral with steps of 0.43 m (the player's step is 0.45) is climbed whole;
//   - two equal walks give the same (fixed step, deterministic).
//   node test/viewer-walk.mjs [--seed-faults]
// (backwards it starts looking west to walk east, which is what is free).
// --seed-faults: the viewer is opened with &seed-faults=movement and walk.js uses its old walk (2.5 m/s at once, step
// 0.35, g 9.8, no jump): each check has to fail. Ends with PASS or FAIL.
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve, viewerUrl } from "../serve.mjs";
import { M } from "../viewer/movement.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  const good = seedFaults ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults ? `(seeded, it has to fail) ${text}` : text}`);
};
const fixed = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };

// ── measures in the page: the path's plain, from where the player starts, looking east ──
const START = { x: -45, y: 0, z: 6, heading: 90, loop: false };
/** Speed (m/s) after `warmUp` steps with the keys k, measured in the next `measure` steps. */
const SPEED = ([start, k, warmUp, measure]) => {
  const a = window.viewer.walk;
  a.enter(start);
  a.steps(warmUp, k, false);
  const p = a.state(), q = a.steps(measure, k, false);
  a.leave();
  return Math.hypot(q.x - p.x, q.z - p.z) / (measure / 60);
};
/** What it walks in step n when starting from a stop (m/s of that step). */
const START_UP = ([start, n]) => {
  const a = window.viewer.walk;
  a.enter(start);
  const p = a.steps(n - 1, { forward: true }, false), q = a.steps(1, { forward: true }, false);
  a.leave();
  return Math.hypot(q.x - p.x, q.z - p.z) * 60;
};
/** A standing jump: presses "jump" one step and lets go; gives how much it rises, the time in the air and if it comes back to the floor. */
const JUMP = ([start, press]) => {
  const a = window.viewer.walk;
  a.enter(start);
  const y0 = a.state().y; let max = y0, air = 0, e = a.steps(1, { jump: press }, false);
  for (let i = 0; i < 400; i++) { max = Math.max(max, e.y); if (!e.floor) air += 1; e = a.steps(1, {}, false); }
  a.leave();
  return { climb: max - y0, air: air / 60, floor: e.floor, y: e.y - y0 };
};
/** Two equal walks: walk, jump and run; the point it reaches. */
const ROUTE = ([start]) => {
  const a = window.viewer.walk;
  a.enter(start);
  a.steps(60, { forward: true, right: true }, false); a.steps(1, { jump: true }, false);
  const e = a.steps(90, { forward: true, sprint: true }, false);
  a.leave();
  return [e.x, e.y, e.z];
};
/** Climbs a room's spiral (as test/viewer.mjs): starts before the first step and keeps turning. */
const SPIRAL = async ([room, max]) => {
  const v = window.viewer, a = v.walk, ps = v.plan.pieces.filter((p) => p.room === room && p.part === "tread").sort((p, q) => p.tread - q.tread);
  const hub = v.plan.pieces.find((p) => p.room === room && p.part === "pier");
  const c = [0, 1].map((i) => hub.pts.reduce((s, q) => s + q[i], 0) / hub.pts.length);
  const ct = (p) => [0, 1].map((i) => p.pts.reduce((s, q) => s + q[i], 0) / p.pts.length);
  const ang = (q) => Math.atan2(q[1] - c[1], q[0] - c[0]);
  const R = ps.slice(0, 8).reduce((s, p) => s + Math.hypot(ct(p)[0] - c[0], ct(p)[1] - c[1]), 0) / 8;
  const d = Math.atan2(Math.sin(ang(ct(ps[1])) - ang(ct(ps[0]))), Math.cos(ang(ct(ps[1])) - ang(ct(ps[0])))), direction = Math.sign(d);
  const a0 = ang(ct(ps[0])) - direction * 0.5, room0 = v.plan.rooms.find((s) => s.id === room);
  a.enter({ x: c[0] + R * Math.cos(a0), y: room0.y0, z: c[1] + R * Math.sin(a0), heading: 0, loop: false });
  const upTo = ps[0].climb.to, rise = ps[1].y1 - ps[0].y1; // how much each step rises
  let e = a.state(), n = 0;
  while (e.y < upTo - 0.05 && n < max) {
    const t = Math.atan2(e.z - c[1], e.x - c[0]) + direction * 0.4, px = c[0] + R * Math.cos(t), pz = c[1] + R * Math.sin(t);
    a.look((Math.atan2(px - e.x, -(pz - e.z)) * 180) / Math.PI, false);
    e = a.steps(1, { forward: true }, false); n += 1;
  }
  a.steps(0);
  return { ...e, to: upTo, n, height: rise };
};

const srv = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${viewerUrl(srv.address().port, "monastery", 1)}${seedFaults ? "&seed-faults=movement" : ""}`);
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 180000 });

  // 1) top speeds
  const walks = await page.evaluate(SPEED, [START, { forward: true }, 120, 30]);
  ok(Math.abs(walks - M.walk_speed) < 0.05, `walking it reaches ${walks.toFixed(3)} m/s (${M.walk_speed})`);
  const runs = await page.evaluate(SPEED, [START, { forward: true, sprint: true }, 120, 30]);
  ok(Math.abs(runs - M.run_speed) < 0.08, `running it reaches ${runs.toFixed(3)} m/s (${M.run_speed})`);
  const back = await page.evaluate(SPEED, [{ ...START, heading: 270 }, { back: true }, 120, 30]);
  ok(Math.abs(back - M.walk_speed * M.back_factor) < 0.05, `backwards ${back.toFixed(3)} m/s (${(M.walk_speed * M.back_factor).toFixed(2)}, factor ${M.back_factor})`);

  // 2) the exponential: at 0.12 s (7 steps) it goes at ~63 % of walking
  const start = await page.evaluate(START_UP, [START, 7]);
  ok(Math.abs(start / M.walk_speed - 0.63) < 0.08, `0.12 s after starting it goes at ${start.toFixed(2)} m/s (${((start / M.walk_speed) * 100).toFixed(0)} % of walking; ~63 %)`);

  // 3) the jump
  const jump = await page.evaluate(JUMP, [START, true]);
  ok(Math.abs(jump.climb - M.jump_height) < 0.12 && jump.floor && Math.abs(jump.y) < 0.02, `the jump rises ${jump.climb.toFixed(2)} m (${M.jump_height}) and ${jump.floor ? "comes back to the floor" : "does not come back to the floor"} (y ${jump.y.toFixed(2)}), ${jump.air.toFixed(2)} s in the air`);
  const still = await page.evaluate(JUMP, [START, false]);
  fixed(still.climb < 0.01, `without pressing "jump" it does not jump (rises ${still.climb.toFixed(3)} m)`);

  // 4) a step of 0.43 m (between the old 0.35 and today's 0.45): a spiral with steps of that height is climbed whole
  await page.evaluate(async () => {
    const h = await window.viewer.readSheet("monastery");
    h.rooms.find((s) => s.id === "bell_tower").shapes.find((f) => f.shape === "spiral_stair").riser = 0.43;
    await window.viewer.forgeSheet(h, 1);
  });
  const spiral = await page.evaluate(SPIRAL, ["bell_tower", 4000]);
  ok(Math.abs(spiral.height - 0.43) < 0.02 && spiral.y >= spiral.to - 0.05, `climbs the spiral with steps of ${spiral.height.toFixed(2)} m to the landing (y ${spiral.y.toFixed(2)} of ${spiral.to}, ${spiral.n} steps)`);

  // 5) deterministic: two equal walks end at the same point
  const two = [await page.evaluate(ROUTE, [START]), await page.evaluate(ROUTE, [START])];
  fixed(JSON.stringify(two[0]) === JSON.stringify(two[1]), `two equal walks give the same point (${two[0].map((n) => n.toFixed(3)).join(", ")})`);
  fixed(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join("; ")}` : ""}`);
} finally {
  await browser.close();
  srv.close();
}

console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
