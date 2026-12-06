// Test of the surroundings in the forge viewer (packs/forge/viewer/surroundings.js): what is drawn and walked is the
// plan's surroundings (packs/forge/surroundings.mjs). The plan's checks (footing, trail, trees, treeline) and their
// seeded faults are in test/forge.mjs; here, the browser:
//   - the floor where the walker stops is heightAt (the drawn terrain is Node's), at points of the forest;
//   - along the trail one walks down from the entrance without falling or stopping;
//   - the treeline stops the walker towards the edge;
//   - the sky is the surroundings' one, the inspector shows the trail, the "Textures" selector paints terrain and trail;
//   - no errors in the page.
//   node test/surroundings.mjs [--seed-faults]
// --seed-faults: the floor compared with a terrain 3 m deeper has to not match; a row of trees across the trail has to
// stop the way down; the open treeline has to let out; another sky has to not match; without surroundings, the
// inspector has no trail to show.
// Not ported from the original: the "pack" textures mode (the paid texture pack is not ported); "painted" is used.
// Ends with PASS or FAIL (exit code 0 or 1).
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet } from "../sheets.mjs";
import { heightAt, nearTrail, footprintDistance } from "../surroundings.mjs";
import { serve, viewerUrl } from "../serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };

const plan = forge(loadSheet("monastery"), 1), ent = plan.surroundings;
const [X0, Z0, X1, Z1] = ent.box;
// points of the forest to measure the floor: outside the plain and the trail, far from the trunks
const farFromTrunks = (x, z) => ent.trees.every((t) => Math.hypot(t.x - x, t.z - z) > 1.5);
const samples = [];
for (let x = X0 + 15; x < X1 - 15 && samples.length < 8; x += 23) for (let z = Z0 + 15; z < Z1 - 15 && samples.length < 8; z += 31) {
  if (footprintDistance(ent, x, z) > 15 && nearTrail(ent, x, z).r > 8 && farFromTrunks(x, z)) samples.push([x, z]);
}
// the way down by the trail: from the second point, looking along the trail
const P = ent.path.points, headingOf = (a, b) => (Math.atan2(b[0] - a[0], -(b[2] - a[2])) * 180) / Math.PI;
// the treeline: a trunk on the north side, and one walks towards it from 10 m inside
const tn = ent.trees.find((t) => t.treeline && t.z < Z0 + ent.treeline.margin + 1 && Math.abs(t.x) < 5);
const northLine = Z0 + ent.treeline.margin;

const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const srv = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(viewerUrl(srv.address().port, "monastery", 1));
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 60000 });
  const mount = (p) => page.evaluate((q) => window.viewer.mountPlan(q), p);
  /** Where the walker stays still, dropped at (x, z) from 2 m above the terrain. */
  const groundAt = (pts) => page.evaluate((ps) => ps.map(([x, y, z]) => { const a = window.viewer.walk; a.enter({ x, y: y + 2, z, heading: 0 }); const e = a.steps(120, {}); a.leave(); return e.y; }), pts.map(([x, z]) => [x, heightAt(ent, x, z), z]));
  /** Walks n steps from (x, y, z) looking at `heading`; returns [x, y, z] at the end. */
  const walk = (x, y, z, heading, n) => page.evaluate(({ x, y, z, heading, n }) => { const a = window.viewer.walk; a.enter({ x, y, z, heading: heading }); a.steps(20, {}); const e = a.steps(n, { forward: true }); a.leave(); return [e.x, e.y, e.z]; }, { x, y, z, heading, n });
  const wayDown = () => walk(P[1][0], P[1][1] + 0.5, P[1][2], headingOf(P[1], P[3]), 900);
  const toTreeline = () => walk(tn.x, heightAt(ent, tn.x, tn.z + 10) + 0.5, tn.z + 10, 0, 400);
  const sky = () => page.evaluate(() => window.viewer.background());
  console.log(`browser (${samples.length} points of the forest)`);

  if (!seedFaults) {
    const ys = await groundAt(samples), diff = ys.map((y, i) => Math.abs(y - heightAt(ent, ...samples[i])));
    ok(samples.length >= 5 && Math.max(...diff) < 0.1, `the drawn floor is heightAt: max. difference ${Math.max(...diff).toFixed(3)} m at ${samples.length} points`);
    const [bx, by, bz] = await wayDown(), walked = Math.hypot(bx - P[1][0], bz - P[1][2]), cr = nearTrail(ent, bx, bz);
    ok(walked > 30 && cr.r < ent.path.width / 2 && Math.abs(by - cr.y) < 0.15, `one walks down the trail: ${walked.toFixed(0)} m, y ${by.toFixed(2)} (the trail, ${cr.y.toFixed(2)}), at ${cr.r.toFixed(1)} m from its axis`);
    const [, , lz] = await toTreeline();
    ok(lz > northLine, `the treeline stops the walker towards the edge (it stays at z ${lz.toFixed(1)}; the treeline at ${northLine})`);
    ok((await sky()) === ent.sky, `the sky is the surroundings' one (${ent.sky})`);
    await page.evaluate(() => window.viewer.select("surroundings", "path"));
    const ins = await page.textContent("#inspector");
    ok(ins.includes("leads to") && ins.includes(ent.path.end) && ins.includes("surroundings.path"), "the inspector shows the trail and its rule");
    await page.evaluate(() => window.viewer.textures("painted"));
    const painted = await page.evaluate(() => { const ns = window.viewer.nodes().filter((o) => o.md.ownUv); return [ns.filter((o) => o.texture).length, ns.length]; });
    ok(painted[1] > 50 && painted[0] === painted[1], `with "painted", the terrain and the trail carry a texture (${painted[0]} of ${painted[1]} meshes)`);
  } else {
    const ys = await groundAt(samples), wrong = ys.map((y, i) => Math.abs(y - (heightAt(ent, ...samples[i]) - 3)));
    ok(Math.max(...wrong) > 1, `a terrain 3 m deeper does not match the drawn one (difference ${Math.min(...wrong).toFixed(2)} m or more)`);
    // a row of trunks across (a loose trunk is walked around, as it should be)
    const withTree = structuredClone(plan), [ax, , az] = P[6], dx = P[7][0] - P[5][0], dz = P[7][2] - P[5][2], l = Math.hypot(dx, dz);
    for (let k = -4; k <= 4; k += 1) withTree.surroundings.trees.push({ x: ax + (-dz / l) * k * 0.8, z: az + (dx / l) * k * 0.8, r: 0.3, height: 9 });
    await mount(withTree);
    const [bx, , bz] = await wayDown();
    ok(Math.hypot(bx - P[1][0], bz - P[1][2]) < 30, `a row of trees across the trail stops the way down (one walks ${Math.hypot(bx - P[1][0], bz - P[1][2]).toFixed(0)} m)`);
    const open = structuredClone(plan);
    open.surroundings.trees = open.surroundings.trees.filter((t) => !(t.treeline && t.z < northLine + 1 && Math.abs(t.x - tn.x) < 6));
    await mount(open);
    const [, , lz] = await toTreeline();
    ok(lz < northLine, `the open treeline lets out (one gets to z ${lz.toFixed(1)}; the treeline at ${northLine})`);
    const red = structuredClone(plan); red.surroundings.sky = "#ff0000";
    await mount(red);
    ok((await sky()) !== ent.sky, "another sky does not match the surroundings' one");
    const without = structuredClone(plan); without.surroundings = null;
    await mount(without);
    ok(!(await page.evaluate(() => window.viewer.select("surroundings", "path"))), "without surroundings, the inspector has no trail to show");
  }
  ok(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join("; ")}` : ""}`);
} finally {
  await browser.close();
  srv.close();
}

console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
