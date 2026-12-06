// Test of the framings and of "Copy" in the Babylon viewer (packs/forge/viewer/framings.js, inspector.js):
//   - the monastery's framings are good and a sheet with broken framings gives one fault for each broken thing (Node);
//   - the "Framing" selector lists all those of the sheet, each with a storey that the viewer has;
//   - choosing a framing sets the camera, the storey and the roofs of the sheet (in 3D and in plan);
//   - "Save framing" gives the line of the current view: the same as the sheet's;
//   - clicking a prop and "Copy" takes to the clipboard what it is, its room, the clicked point and its rule;
//   - capture.mjs --framings writes one image for each framing, all different.
//   node test/framings.mjs [--seed-faults]
// --seed-faults: Node's sheet, broken (a repeated id); the browser is served a spoiled sheet (catacombs with a storey
// that does not exist; chapel, cellar and floorplan_basement moved); the floor is clicked instead of the altar; capture.mjs
// only with --only chapel. Each check has to fail. Ends with PASS or FAIL.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSheet } from "../sheets.mjs";
import { framingFaults } from "../viewer/framings.js";
import { serve, viewerUrl } from "../serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TMP = "C:/tmp/FG";
mkdirSync(TMP, { recursive: true });
const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  const good = seedFaults ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults ? `(seeded, it has to fail) ${text}` : text}`);
};
const fixed = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };
const near = (a, b, d = 0.06) => a.length === b.length && a.every((x, k) => Math.abs(x - b[k]) <= d);

const sheet = loadSheet("monastery"), byId = (id) => sheet.framings.find((e) => e.id === id);

// ── Node: the sheet and a broken one (seeded: the monastery's with a repeated id) ──
const good = structuredClone(sheet);
if (seedFaults) good.framings.push({ ...good.framings[0] });
const broken = { framings: [{ id: "a", from: [0, 1, 0], toward: [0, 1, 0] }, { id: "a", from: [1, 1, 1], toward: [0, 0, 0] }, { id: "b", view: "floorplan", toward: [0, 0, 0] }, { id: "c", from: [1, 1, 1], toward: [0, 0, 0], spotlight: 2 }] };
const fg = framingFaults(good), fb = framingFaults(broken);
ok(sheet.framings.length >= 10 && fg.length === 0 && fb.length === 4,
  `the monastery's ${sheet.framings.length} framings are good (${fg.join("; ") || "no faults"}); the broken sheet gives 4 faults (${fb.length}: ${fb.join("; ")})`);

// ── browser ──
const served = structuredClone(sheet);
if (seedFaults) {
  const s = (id) => served.framings.find((e) => e.id === id);
  s("catacombs").storey = "basement9"; s("chapel").from[0] += 3; s("cellar").toward[2] += 2; s("floorplan_basement").zoom = 2;
}
const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const srv = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://127.0.0.1:${srv.address().port}` });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://localhost:${srv.address().port}` });
  const page = await ctx.newPage();
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/sheets/monastery.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(served) }));
  await page.goto(viewerUrl(srv.address().port, "monastery", 1));
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 180000 });

  // the selector: all of them, with storeys that the viewer has
  const sel = await page.evaluate(() => ({ ids: [...document.querySelectorAll("#framing option")].map((o) => o.value).filter(Boolean), storeys: [...document.querySelectorAll("#storey option")].map((o) => o.value).filter((p) => p !== "all") }));
  const fp = framingFaults(sheet, sel.storeys);
  ok(sel.ids.join() === sheet.framings.map((e) => e.id).join() && fp.length === 0, `the "Framing" selector lists the ${sheet.framings.length} (${sel.ids.length}), with the viewer's storeys (${sel.storeys.join(", ")})${fp.length ? `: ${fp.join("; ")}` : ""}`);

  // choosing one: the camera, the storey and the roofs of the sheet
  const c3 = await page.evaluate(() => { const v = window.viewer, b = v.framing("chapel"); return { b, c: v.cameraInfo(), view: v.currentView, storey: document.getElementById("storey").value, roofs: document.getElementById("b-roofs").classList.contains("on") }; });
  ok(c3.b && c3.view === "3d" && !c3.c.ortho && near(c3.c.pos, byId("chapel").from) && near(c3.c.target, byId("chapel").toward) && c3.storey === "all" && c3.roofs,
    `"chapel" puts the camera at ${c3.c.pos.map((x) => x.toFixed(1))} looking at ${c3.c.target.map((x) => x.toFixed(1))} (sheet: ${byId("chapel").from} → ${byId("chapel").toward}), storey ${c3.storey}, roofs ${c3.roofs}`);
  const cp = await page.evaluate(() => { const v = window.viewer; v.framing("floorplan_basement"); return { c: v.cameraInfo(), view: v.currentView, storey: document.getElementById("storey").value }; });
  const hs = byId("floorplan_basement").toward;
  ok(cp.view === "floorplan" && cp.c.ortho && Math.abs(cp.c.target[0] - hs[0]) < 0.06 && Math.abs(cp.c.target[2] - hs[2]) < 0.06 && cp.c.zoom === byId("floorplan_basement").zoom && cp.storey === "basement",
    `"floorplan_basement": ${cp.view}, centre ${cp.c.target[0].toFixed(1)}, ${cp.c.target[2].toFixed(1)}, zoom ${cp.c.zoom}, storey ${cp.storey}`);

  // "Save framing": the line of the current view is the sheet's
  const line = JSON.parse(await page.evaluate(() => { window.viewer.framing("cellar"); return window.viewer.framingLine(); }));
  const hb = byId("cellar");
  ok(near(line.from, hb.from) && near(line.toward, hb.toward) && line.storey === "all" && line.annotations === false && framingFaults({ framings: [line] }).length === 0,
    `"Save framing" in "cellar" gives ${JSON.stringify(line)}`);

  // click the chapel's altar and "Copy" (seeded: the floor is clicked, 2 m away)
  await page.evaluate(() => { const v = window.viewer; v.framing("chapel"); v.annotations(false); });
  const altar = await page.evaluate(() => window.viewer.plan.props.find((p) => p.room === "chapel" && p.type === "altar"));
  const onScreen = await page.evaluate((p) => window.viewer.toScreen(p), [altar.x, (altar.y ?? 0) + 0.6, altar.z + (seedFaults ? 2.2 : 0)]);
  const box = await page.locator("#view canvas").first().boundingBox();
  await page.mouse.click(box.x + onScreen[0], box.y + onScreen[1]);
  await page.click("#b-copy");
  await page.waitForFunction(() => document.getElementById("notice").textContent.startsWith("Copied"), null, { timeout: 5000 }).catch(() => {});
  const copied = await page.evaluate(async () => ({ line: window.viewer.clickedLine(), clipboard: await navigator.clipboard.readText().catch((e) => `(no clipboard: ${e.message})`) }));
  ok(/^prop altar · room chapel · at .* · clicked at .* · rule rooms\.chapel\.props\[\d+\]/.test(copied.line ?? "") && copied.clipboard === copied.line,
    `clicking the altar and "Copy": ${copied.clipboard}`);
  fixed(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join("; ")}` : ""}`);
} catch (e) {
  faults += 1;
  console.log(`  FAULT: ${e.message ?? e}`);
} finally {
  await browser.close();
  srv.close();
}

// ── capture.mjs --framings (seeded: only the chapel) ──
const dir = mkdtempSync(join(TMP, "forge_framings_"));
try {
  execFileSync(process.execPath, [join(ROOT, "capture.mjs"), "monastery", "--framings", "--textures", "flat", "--dir", dir, ...(seedFaults ? ["--only", "chapel"] : [])], { stdio: "pipe", timeout: 300000, cwd: dir });
  const pngs = readdirSync(dir).filter((f) => f.endsWith(".png")).sort();
  const different = new Set(pngs.map((f) => readFileSync(join(dir, f)).toString("base64"))).size;
  ok(pngs.join() === sheet.framings.map((e) => `${e.id}.png`).sort().join() && different === pngs.length,
    `capture.mjs --framings: ${pngs.length} images of ${sheet.framings.length} framings, ${different} different`);
} catch (e) {
  faults += 1;
  console.log(`  FAULT: capture.mjs --framings: ${String(e.stderr ?? e.message).slice(0, 300)}`);
} finally { rmSync(dir, { recursive: true, force: true }); }

console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
