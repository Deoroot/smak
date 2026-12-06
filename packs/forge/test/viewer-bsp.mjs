// Test of the compiled map in the viewer (viewer/bsp.js, viewer/bsp-scene.mjs) and of the GoldSrc body in Walk mode
// (viewer/walk.js), on the GoldSrc test sheet, compiled with VHLT (VHLT_DIR or --vhlt <folder>; without it the test says
// so and passes over; and the game's folders, --game <mod> --game <valve>, for the .wad files of its textures). In a browser without a window (Playwright, from packs/forge/node_modules):
//   - the page has the compiled map, and compare.mjs's word on it (no fault);
//   - the "Map" selector takes sheet, compiled, both and differences; the compiled map alone draws other pixels than
//     the sheet's model from the same camera;
//   - Walk mode on a GoldSrc sheet walks the GoldSrc player: the eye at 64 units, 32 wide, a step of 18, a jump that
//     rises 45 units;
//   - that body walks the compiled map from the start east, up the stair's 16-unit treads, into the loft (96 up).
//   node test/viewer-bsp.mjs [--vhlt <folder>] [--game <folder> ...]        ends with PASS or FAIL
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve, viewerUrl } from "../serve.mjs";
import { forge, loadSheet } from "../sheets.mjs";
import { planToMap } from "../export-map.mjs";
import { writeMap } from "../../../make/maps/source.mjs";
import { compileMap, findCompilers } from "../../../make/maps/compile.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
let faults = 0;
const ok = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };
const at = process.argv.indexOf("--vhlt"), vhlt = at >= 0 ? process.argv[at + 1] : undefined, wads = {}, games = [];
for (const [i, a] of process.argv.entries()) if (a === "--game") { games.push(process.argv[i + 1]); for (const w of readdirSync(process.argv[i + 1]).filter((f) => /\.wad$/i.test(f))) wads[w.toLowerCase()] ??= join(process.argv[i + 1], w).replace(/\\/g, "/"); }
if (!findCompilers({ folder: vhlt }).found || !games.length) { console.log("  (no VHLT or no --game folders: VHLT_DIR or --vhlt <folder>, and --game <mod> --game <valve>; the test is passed over)\nPASS"); process.exit(0); }

const plan = forge(loadSheet("goldsrc-test"), 1), k = plan.profile.scale;
const dir = mkdtempSync(join(tmpdir(), "forge-viewer-bsp-")), mapFile = join(dir, "goldsrc_test.map");
const made = planToMap(plan, { wads });
writeFileSync(mapFile, writeMap(made.map));
const compiled = compileMap(mapFile, { compilers: { folder: vhlt }, wads: made.wads.map((n) => wads[n]), fast: true, threads: 2 });
if (!compiled.bsp) { console.log(`FAIL: the compile wrote no .bsp: ${compiled.errors.join(" / ")}`); process.exit(1); }

const srv = await serve({ port: 0, bsp: { file: compiled.bsp, games, sheet: "goldsrc-test", seed: 1 } });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(viewerUrl(srv.address().port, "goldsrc-test", 1));
  await page.waitForFunction("window.VIEWER_READY === true && window.viewer.mapInfo() !== null", null, { timeout: 180000 });
  const v = (js) => page.evaluate(`(async () => { const v = window.viewer; const r = await (async () => { ${js} })(); await v.ready(); return r; })()`);

  const info = await v("return v.mapInfo()");
  ok(info.batches > 0 && info.compare?.ok, `the compiled map is in the page (${info.batches} batches), compare: ${info.compare?.ok ? "no fault" : info.compare?.faults.join(" / ")}`);
  const modes = [];
  for (const m of ["compiled", "both", "differences", "sheet"]) modes.push(await v(`return v.map('${m}')`));
  ok(modes.join() === "compiled,both,differences,sheet", `the Map selector takes each mode (${modes.join(", ")})`);
  const picture = async (m) => { await v(`v.map('${m}'); v.roofs(false); v.annotations(false); v.view('3d'); v.camera3d([-6, 18, 22], [14, 0, 5])`); return page.locator("#view canvas").first().screenshot(); };
  const [a, b] = [await picture("sheet"), await picture("compiled")];
  ok(!a.equals(b), "the compiled map draws other pixels than the sheet's model from the same camera");

  // the GoldSrc body, on the sheet's model
  await v("v.map('sheet')");
  const s0 = await v(`return v.walk.enter({ x: ${96 / k}, y: 0, z: ${192 / k}, heading: 90 })`), body = s0.body;
  ok(body.name === "goldsrc" && Math.abs(body.eye * k - 64) < 0.5 && Math.abs(body.radius * 2 * k - 32) < 0.5 && Math.abs(body.step * k - 18) < 0.5 && Math.abs(body.height * k - 72) < 0.5,
    `Walk mode walks the GoldSrc player: eye ${(body.eye * k).toFixed(1)}, ${(body.radius * 2 * k).toFixed(1)} wide, ${(body.height * k).toFixed(1)} tall, step ${(body.step * k).toFixed(1)}`);
  const top = await v("let top = 0; v.walk.steps(1, { jump: true }, false); for (let i = 0; i < 120; i++) top = Math.max(top, v.walk.steps(1, {}, false).y); return top");
  ok(Math.abs(top * k - 45) < 3, `the jump rises ${(top * k).toFixed(1)} units (45)`);

  // walking the compiled map: from the start east, up the stair, into the loft
  await v("v.walk.leave(); v.map('compiled')");
  await v(`v.walk.enter({ x: ${96 / k}, y: 0, z: ${192 / k}, heading: 90 })`);
  const end = await v("return v.walk.steps(600, { forward: true })");
  ok(end.x * k > 800 && Math.abs(end.y * k - 96) < 3, `walked the compiled map into the loft: x ${(end.x * k).toFixed(0)}, floor ${(end.y * k).toFixed(1)} units (96)`);
  await v("v.walk.leave(); v.map('sheet')");
} finally {
  await browser.close(); srv.close();
  rmSync(dir, { recursive: true, force: true });
}
ok(!errors.length, `no errors in the page${errors.length ? `: ${errors.join(" / ")}` : ""}`);
console.log(faults ? `FAIL: ${faults} checks failed` : "PASS");
process.exit(faults ? 1 : 0);
