// Test of the forge viewer (Babylon) with the place's versions (packs/forge/viewer/versions.js), in a browser without a
// window (Playwright, from packs/forge/node_modules):
//   - opened with &version=hard&visit=1, its plan is Node's (forgeVersion) for that visit, and the bar says so;
//   - the door cloister–passage is drawn sunken, visible and solid when walking (Walk stops in front);
//   - the boss is drawn (a bigger mannequin) in the church;
//   - the panel has the "Version" box with the sheet's versions and the chosen visit;
//   - "—" goes back to the sheet as it is (the plan of forge(sheet, 1));
//   - "Check all" gives the same lines as Node.
//   node test/viewer-versions.mjs [--seed-faults]
// --seed-faults: the viewer is opened without &version (the sheet as it is): each check of the version has to fail.
// Ends with PASS or FAIL.
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet } from "../sheets.mjs";
import { forgeVersion, forgeVersions, versionsText } from "../versions.mjs";
import { serve, viewerUrl } from "../serve.mjs";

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

const node = forgeVersion(loadSheet("monastery"), "hard", 1, { visits: 2 }).visits[1].plan;
const srv = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${viewerUrl(srv.address().port, "monastery", 1)}${seedFaults ? "" : "&version=hard&visit=1"}`);
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 180000 });

  // 1) the plan is Node's and the bar says so
  const plan = await page.evaluate(() => { const p = structuredClone(window.viewer.plan); delete p.retry; return p; });
  const withoutRetry = structuredClone(node); delete withoutRetry.retry;
  ok(JSON.stringify(plan) === JSON.stringify(withoutRetry), "the plan of \"hard\", visit 2, is Node's");
  const bar = await page.textContent("#state");
  ok(bar.includes("version hard, visit 2"), `the bar: ${bar.slice(0, 80)}`);

  // 2) the sunken door is seen and stops when walking; 3) the boss
  const drawing = await page.evaluate(() => {
    const v = window.viewer, meshes = v.meshes();
    const door = v.plan.doors.find((p) => [p.a, p.b].sort().join() === "cloister,passage");
    const ofDoor = meshes.filter((m) => { for (let x = m.o; x; x = x.parent) if (x.metadata?.entity?.type === "door" && x.metadata.entity.id === door.id) return true; return false; });
    const boss = meshes.filter((m) => { for (let x = m.o; x; x = x.parent) if (x.metadata?.entity?.data?.boss) return true; return false; });
    // walk from the cloister towards the door: it has to stop before crossing it
    const a = v.walk, c = v.plan.rooms.find((s) => s.id === "cloister").box, onX = door.axis === "x";
    const sign = onX ? Math.sign(door.x - (c[0] + c[2]) / 2) : Math.sign(door.z - (c[1] + c[3]) / 2);
    const from = onX ? { x: door.x - 3 * sign, z: door.z } : { x: door.x, z: door.z - 3 * sign };
    a.enter({ x: from.x, y: 0, z: from.z, heading: onX ? (sign > 0 ? 90 : 270) : (sign > 0 ? 180 : 0) });
    a.steps(240, { forward: true }, false);
    const e = a.state(); a.leave();
    const crosses = (onX ? e.x - door.x : e.z - door.z) * sign > 0.3;
    return { type: door.type, views: ofDoor.filter((m) => m.visible).length, passes: crosses, boss: boss.length, bossRoom: v.plan.enemies.find((e) => e.boss)?.room };
  });
  ok(drawing.type === "collapsed" && drawing.views >= 5 && !drawing.passes, `door cloister–passage: ${drawing.type}, ${drawing.views} meshes in view, when walking ${drawing.passes ? "it is crossed" : "it stops"}`);
  ok(drawing.boss > 0 && drawing.bossRoom === "church", `boss: ${drawing.boss} meshes, in ${drawing.bossRoom}`);

  // 4) the panel
  const sel = await page.evaluate(() => ({ options: [...document.querySelectorAll("#version option")].map((o) => o.value), v: document.querySelector("#version").value, visit: document.querySelector("#visit").value }));
  fixed(["", "normal", "hard", "errand"].every((x) => sel.options.includes(x)), `the "Version" box lists: ${sel.options.join(", ")}`);
  ok(sel.v === "hard" && sel.visit === "1", `the panel has "hard" and visit 2 (${sel.v}, ${sel.visit})`);

  // 5) "—" goes back to the sheet as it is
  await page.selectOption("#version", "");
  await page.waitForFunction(() => !window.viewer.plan.version);
  const as = await page.evaluate(() => window.viewer.plan);
  fixed(JSON.stringify(as) === JSON.stringify(forgeWithoutVersion()), "\"—\" is the plan of forge(sheet, 1)");

  // 6) "Check all"
  const all = await page.evaluate(() => window.viewer.checkVersions());
  const inNode = forgeVersions(loadSheet("monastery"), 1);
  fixed(JSON.stringify(all.lines) === JSON.stringify([...versionsText(inNode), ...inNode.faults]) && all.ok === inNode.ok, `"Check all": ${all.lines.join(" / ")}`);
  fixed(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join("; ")}` : ""}`);
} finally {
  await browser.close();
  srv.close();
}
function forgeWithoutVersion() { return forge(loadSheet("monastery"), 1); }

console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
