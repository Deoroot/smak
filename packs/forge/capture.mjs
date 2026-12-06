// Captures of the forge viewer, without a window (Playwright, from packs/forge/node_modules).
//   node capture.mjs monastery [--seed N] [--dir folder]
// Opens the viewer (which forges the place in the browser) and saves plan, iso, 3d, upper storey, inspector, the views
// from inside, the panel with another seed, the figures up close and a fault pointed at in red, in out/forge/<sheet>/
// under the current folder (or in --dir).
// With the sampler: the whole and each shape from inside (columns, apse, dome, spiral stair, well). Those ending in
// _painted have the painted textures (viewer/textures.js); the luz_* are in "Light" mode (viewer/light.js), painted.
//   --light: only the luz_*. --surroundings: only the entorno_*. --styles: each style with each sky of the place
//   (viewer/style.js), in styles/, with a sheet that puts them together (styles/sheet.png). --masonry [--style e]
//   [--sky c]: before and after the masonry detail (viewer/masonry.js), in masonry/, with its sheet.
//   --framings [--only id,id] [--textures flat|painted] [--out folder]: one per framing of the sheet
//   (viewer/framings.js), in framings/<id>.png (or in --dir).
//   --bsp place.bsp [--game folder ...]: the compiled map beside the sheet (capture-bsp.mjs), in compiled/: the whole,
//   the start, each storey's plan cut and the side section along the path, each from the sheet and from the map in the
//   same camera; the differences (compare.mjs); the kit's own storeys and sections of the map; and the eye-height views
//   (smak map-view) at each place to start, path room, checkpoint, fight or arena and boss, put together in eyes.png.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet, writePlan } from "./sheets.mjs";
import { pieceBox } from "./shapes.mjs";
import { serve, viewerUrl } from "./serve.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(HERE, "package.json"))("playwright");

const argv = process.argv.slice(2);
const option = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; };
const bspFile = option("--bsp", null), games = [];
for (let i = argv.indexOf("--game"); i >= 0; i = argv.indexOf("--game")) games.push(argv.splice(i, 2)[1]);
const seed = Number(option("--seed", 1));
const only = option("--only", null)?.split(","), framingsDir = option("--dir", null), framingsTextures = option("--textures", "painted");
const onlyLight = argv.includes("--light");
const sheetArg = argv.find((a) => !a.startsWith("--")) ?? "monastery";
// a sheet by its path: the viewer is served that sheet's folder
const sheetName = /\.json$/i.test(sheetArg) ? basename(sheetArg, ".json") : sheetArg, sheetsDir = /\.json$/i.test(sheetArg) ? dirname(resolve(sheetArg)) : null;
const outDir = framingsDir ?? join(process.cwd(), "out", "forge", sheetName);
mkdirSync(outDir, { recursive: true });
writePlan(forge(loadSheet(sheetArg), seed), join(process.cwd(), "out", "forge", `${sheetName}.plan.json`));

const srv = await serve({ port: 0, ...(sheetsDir ? { sheets: sheetsDir } : {}), ...(bspFile ? { bsp: { file: resolve(bspFile), games, sheet: sheetArg, seed } } : {}) });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failure = null;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on("pageerror", (e) => console.error("[page]", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.error("[console]", m.text()); });
  await page.goto(viewerUrl(srv.address().port, sheetName, seed));
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 180000 });
  // each step waits for the shaders of what it shows (a large place's first plan came out empty without it)
  const v = (js) => page.evaluate(`(async () => { const v = window.viewer; ${js}; await v.ready(); })()`);
  const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: join(outDir, `${name}.png`) }); console.log(`  ${name}.png`); };

  const env = forge(loadSheet(sheetArg), seed).surroundings;
  if (bspFile) {
    const { captureBsp } = await import("./capture-bsp.mjs");
    await captureBsp({ page, v, browser, plan: forge(loadSheet(sheetArg), seed), bsp: resolve(bspFile), games, dir: join(outDir, "compiled") });
    throw "done";
  }
  // --framings: each framing of the sheet (or those of --only), only the canvas; bad ones are not captured: it says why
  if (argv.includes("--framings")) {
    const { framingFaults } = await import("./viewer/framings.js");
    const sheet = loadSheet(sheetArg), bad = framingFaults(sheet), list = (sheet.framings ?? []).filter((e) => !only || only.includes(e.id));
    if (bad.length) throw new Error(`bad framings in the sheet: ${bad.join("; ")}`);
    if (!list.length) throw new Error(`${sheetName}: no framing${only ? ` with id ${only.join(", ")}` : ""} in the sheet`);
    const dir = framingsDir ?? join(outDir, "framings"), canvas = page.locator("#view canvas").first();
    mkdirSync(dir, { recursive: true });
    await v(`await v.textures(${JSON.stringify(framingsTextures)})`);
    for (const e of list) {
      if (!(await page.evaluate((id) => window.viewer.framing(id), e.id))) throw new Error(`the viewer has no framing ${e.id}`);
      await page.waitForTimeout(150); await v("");
      await canvas.screenshot({ path: join(dir, `${e.id}.png`) }); console.log(`  ${e.id}.png`);
    }
    console.log(`Framings in ${dir}`);
    throw "done";
  }
  // --styles: each style (but flat) with each sky of the place, from the same three views (the whole, the trail at eye
  // height, the cloister from inside), only the canvas, in <dir>/styles/; and a sheet with all of them
  if (argv.includes("--styles")) {
    if (!env?.profiles) throw new Error(`${sheetName}: without surroundings.profiles in the sheet there are no skies to try`);
    const dir = join(outDir, "styles"), p = env.path.points, q = p[Math.floor(p.length * 0.6)], made = [];
    mkdirSync(dir, { recursive: true });
    const canvas = page.locator("#view canvas").first();
    await v("await v.textures('painted'); v.storey('all'); v.roofs(true); v.annotations(false)");
    for (const style of ["psx", "ramps"]) for (const sky of Object.keys(env.profiles)) {
      const takes = [
        ["compound", `v.walk.leave(); v.view('3d'); v.camera3d([${env.box[0] - 10}, 60, ${env.box[3] + 10}], [0, -5, 10])`],
        ["path", `v.walk.enter({ x: ${q[0]}, y: ${q[1] + 0.5}, z: ${q[2]}, heading: 90 }); v.walk.steps(30, {})`],
        ["cloister", "v.walk.enter({ x: 3.5, y: 0, z: 12, heading: 70 }); v.walk.steps(30, {})"],
      ];
      await v(`await v.style('${style}', '${sky}')`);
      for (const [view, js] of takes) {
        await v(js); await page.waitForTimeout(150);
        const f = join(dir, `${style}_${sky}_${view}.png`);
        await canvas.screenshot({ path: f }); made.push([`${style} · ${sky} · ${view}`, f]); console.log(`  styles/${style}_${sky}_${view}.png`);
      }
    }
    await v("v.walk.leave(); await v.style('plain')");
    // the sheet: 3 columns (the views) and a row per style and sky
    const cells = made.map(([t, f]) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString("base64")}"><figcaption>${t}</figcaption></figure>`).join("");
    const sheetPage = await browser.newPage({ viewport: { width: 1500, height: 400 } });
    await sheetPage.setContent(`<style>body{margin:0;background:#222;color:#ddd;font:13px sans-serif}main{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px}figure{margin:0}img{width:100%;display:block;image-rendering:pixelated}figcaption{padding:2px 4px}</style><main>${cells}</main>`);
    await sheetPage.screenshot({ path: join(dir, "sheet.png"), fullPage: true }); console.log("  styles/sheet.png");
    throw "done";
  }
  // --masonry: before and after the masonry detail (viewer/masonry.js), with a style and a sky (--style, --sky; ramps and
  // the place's last sky if not), painted textures: the whole, the longest facade up close and the trail; in masonry/,
  // with a sheet (masonry/sheet.png: before on the left, after on the right)
  if (argv.includes("--masonry")) {
    const style = option("--style", "ramps"), sky = option("--sky", Object.keys(env?.profiles ?? { teal: 1 }).at(-1));
    const dir = join(outDir, "masonry"), p = env.path.points, q = p[Math.floor(p.length * 0.6)], made = [];
    mkdirSync(dir, { recursive: true });
    const canvas = page.locator("#view canvas").first();
    await v(`await v.textures('painted'); v.storey('all'); v.roofs(true); v.annotations(false); await v.style('${style}', '${sky}')`);
    // the facade: the longest plinth of the ground storey, seen from the front at 10 m
    const facade = await page.evaluate(() => {
      let best = null;
      for (const o of window.viewer.nodes()) for (const c of o.md.masonry ?? []) if (c.part === "plinth" && c.y0 < 0.1) { const l = Math.max(c.x1 - c.x0, c.z1 - c.z0); if (!best || l > best.l) best = { ...c, l }; }
      return best;
    });
    const fx = (facade.x0 + facade.x1) / 2, fz = (facade.z0 + facade.z1) / 2, alongX = facade.x1 - facade.x0 > facade.z1 - facade.z0;
    const from = alongX ? [fx, 2.2, fz + facade.side * 10] : [fx + facade.side * 10, 2.2, fz];
    // and its corner from the side, from 14 m diagonally
    const [ex, ez] = alongX ? [facade.x1, fz] : [fx, facade.z1], diag = alongX ? [ex + 9, 4, ez + facade.side * 11] : [ex + facade.side * 11, 4, ez + 9];
    const takes = [
      ["compound", `v.walk.leave(); v.view('3d'); v.camera3d([${env.box[0] - 10}, 60, ${env.box[3] + 10}], [0, -5, 10])`],
      ["facade", `v.walk.leave(); v.view('3d'); v.camera3d([${from}], [${fx}, 3, ${fz}])`],
      ["corner", `v.walk.leave(); v.view('3d'); v.camera3d([${diag}], [${ex}, 2.5, ${ez}])`],
      ["path", `v.walk.enter({ x: ${q[0]}, y: ${q[1] + 0.5}, z: ${q[2]}, heading: 90 }); v.walk.steps(30, {})`],
    ];
    for (const [view, js] of takes) for (const [when, on] of [["before", false], ["after", true]]) {
      await v(`v.layer('detail', ${on}); ${js}`); await page.waitForTimeout(150);
      const f = join(dir, `${when}_${view}.png`);
      await canvas.screenshot({ path: f }); made.push([`${when} · ${view} (${style}, ${sky})`, f]); console.log(`  masonry/${when}_${view}.png`);
    }
    await v("v.walk.leave(); v.layer('detail', true); await v.style('plain')");
    const cells = made.map(([t, f]) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString("base64")}"><figcaption>${t}</figcaption></figure>`).join("");
    const sheetPage = await browser.newPage({ viewport: { width: 1500, height: 400 } });
    await sheetPage.setContent(`<style>body{margin:0;background:#222;color:#ddd;font:13px sans-serif}main{display:grid;grid-template-columns:repeat(2,1fr);gap:4px;padding:4px}figure{margin:0}img{width:100%;display:block;image-rendering:pixelated}figcaption{padding:2px 4px}</style><main>${cells}</main>`);
    await sheetPage.screenshot({ path: join(dir, "sheet.png"), fullPage: true }); console.log("  masonry/sheet.png");
    throw "done";
  }
  // the surroundings (surroundings.mjs): the whole from afar, the trail at eye height looking at the bell tower, the treeline
  if (env && !onlyLight) {
    const p = env.path.points, q = p[Math.floor(p.length * 0.6)], t = env.trees.find((a) => a.treeline && Math.abs(a.x) < 20 && a.z < 0);
    await v("v.storey('all'); v.roofs(true); v.annotations(false); v.view('iso')"); await shot("surroundings_iso");
    await v(`v.view('3d'); v.camera3d([${env.box[0] - 10}, 60, ${env.box[3] + 10}], [0, -5, 10])`); await shot("surroundings_compound");
    await v(`v.walk.enter({ x: ${q[0]}, y: ${q[1] + 0.5}, z: ${q[2]}, heading: 90 }); v.walk.steps(30, {})`); await shot("surroundings_path");
    await v(`v.walk.enter({ x: ${t.x}, y: 0, z: ${t.z + 12}, heading: 0 }); v.walk.steps(60, {})`); await shot("surroundings_treeline");
    await v("v.walk.leave(); await v.textures('painted'); v.view('3d')"); await v(`v.camera3d([${env.box[0] - 10}, 60, ${env.box[3] + 10}], [0, -5, 10])`); await shot("surroundings_compound_painted");
    await v(`v.walk.enter({ x: ${q[0]}, y: ${q[1] + 0.5}, z: ${q[2]}, heading: 90 }); v.walk.steps(30, {})`); await shot("surroundings_path_painted");
    await v("v.walk.leave(); await v.textures('flat')");
    if (argv.includes("--surroundings")) throw "done";
  }
  if (sheetName === "sampler") {
    await v("v.textures('painted'); v.light(true); v.roofs(true); v.annotations(false); v.view('3d'); v.camera3d([20, 22, 30], [32, 3, -6])"); await shot("light_compound");
    await v("v.camera3d([1.2, 1.7, -0.8], [10, 3.2, -11])"); await shot("light_columns");
    await v("v.camera3d([19, 1.7, -1], [19, 6.5, -17])"); await shot("light_apsidal");
    await v("v.light(false); v.textures('flat')");
    if (onlyLight) throw "done";
    await v("v.storey('all'); v.roofs(false); v.annotations(true); v.view('floorplan')"); await shot("floorplan");
    await v("v.roofs(true); v.annotations(false); v.view('3d'); v.camera3d([20, 22, 30], [32, 3, -6])"); await shot("compound");
    await v("v.roofs(false); v.camera3d([30, 26, 22], [32, 2, -6])"); await shot("compound_no_roofs");
    await v("v.roofs(true); v.camera3d([1.2, 1.7, -0.8], [10, 3.2, -11])"); await shot("columns");
    await v("v.camera3d([19, 1.7, -1], [19, 6.5, -17])"); await shot("apsidal");
    await v("v.camera3d([32, 1.5, -0.6], [32, 5.2, -8])"); await shot("rotunda_dome");
    await v("v.roofs(false); v.camera3d([44.5, 19, 1.5], [44, 4, -4])"); await shot("tower_spiral");
    await v("v.roofs(true); v.camera3d([44, 1.6, -1.2], [44, 6, -5])"); await shot("tower_inside");
    await v("v.camera3d([53, 2.2, 2.5], [56, 0.8, -6])"); await shot("well_arches");
    await v("v.textures('painted'); v.camera3d([20, 22, 30], [32, 3, -6])"); await shot("compound_painted");
    await v("v.camera3d([1.2, 1.7, -0.8], [10, 3.2, -11])"); await shot("columns_painted");
    await v("v.camera3d([19, 1.7, -1], [19, 6.5, -17])"); await shot("apsidal_painted");
    await v("v.camera3d([32, 1.5, -0.6], [32, 5.2, -8])"); await shot("rotunda_painted");
    await v("v.camera3d([44, 1.6, -1.2], [44, 6, -5])"); await shot("tower_painted");
    await v("v.camera3d([53, 2.2, 2.5], [56, 0.8, -6])"); await shot("well_painted");
    throw "done";
  }
  // any other sheet: plan, iso and the whole in 3D (flat and painted), each room from a corner inside, the start
  // figure's view at eye height, and the same with the sheet's light
  if (sheetName !== "monastery") {
    const plan = forge(loadSheet(sheetArg), seed), [bx0, bz0, bx1, bz1] = plan.rooms.reduce((b, s) => [Math.min(b[0], s.box[0]), Math.min(b[1], s.box[1]), Math.max(b[2], s.box[2]), Math.max(b[3], s.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2, span = Math.max(bx1 - bx0, bz1 - bz0);
    const whole = `v.camera3d([${bx0 - span * 0.4}, ${span * 0.6}, ${bz1 + span * 0.6}], [${cx}, 1, ${cz}])`;
    const start = plan.figures?.find((f) => f.faction === "player") ?? { x: (plan.rooms[0].box[0] + plan.rooms[0].box[2]) / 2, y: plan.rooms[0].y0 ?? 0, z: (plan.rooms[0].box[1] + plan.rooms[0].box[3]) / 2, heading: 0 };
    await v("v.textures('flat'); v.storey('all'); v.roofs(false); v.annotations(true); v.view('floorplan')"); await shot("plan");
    await v("v.view('iso')"); await shot("iso");
    await v(`v.roofs(true); v.annotations(false); v.view('3d'); ${whole}`); await shot("whole");
    await v(`v.roofs(false); ${whole}`); await shot("whole_open");
    await v("v.textures('painted')"); await shot("whole_open_painted");
    for (const s of plan.rooms) {
      const [x0, z0, x1, z1] = s.box, y = (s.y0 ?? 0) + Math.min(1.7, (s.height ?? 3) * 0.6);
      await v(`v.roofs(true); v.camera3d([${x0 + 0.4}, ${y}, ${z1 - 0.4}], [${(x0 + x1) / 2 + (x1 - x0) * 0.25}, ${(s.y0 ?? 0) + 0.8}, ${(z0 + z1) / 2 - (z1 - z0) * 0.25}])`); await shot(`room_${s.id}`);
    }
    await v(`v.walk.enter({ x: ${start.x}, y: ${start.y ?? 0}, z: ${start.z}, heading: ${start.heading ?? 0} })`); await shot("walk_start");
    await v("v.light(true)"); await shot("walk_start_light");
    await v(`v.walk.leave(); v.view('3d'); v.roofs(false); ${whole}`); await shot("whole_light");
    await v("v.light(false); v.textures('flat')");
    throw "done";
  }
  // with the sheet's light (painted): the route painted on the floor from above, and at eye height
  await v("v.textures('painted'); v.light(true); v.storey('all'); v.roofs(false); v.annotations(false); v.view('floorplan')"); await shot("light_plan");
  await v("v.storey('upper')"); await shot("light_upper_floor");
  await v("v.storey('all'); v.walk.enter({ x: 1.5, y: 0, z: -4, heading: 90 })"); await shot("light_church");
  await v("v.walk.enter({ x: 24.8, y: 0, z: 5, heading: 80 })"); await shot("light_chapter_house");
  await v("v.walk.enter({ x: 24.8, y: 4.5, z: 19.6, heading: 110 })"); await shot("light_scriptorium");
  await v("v.walk.enter({ x: 23, y: 4.5, z: 22, heading: 0 })"); await shot("light_gallery");
  await v("v.walk.enter({ x: 34.7, y: 4.5, z: 10.8, heading: 0 }); v.walk.steps(150, { forward: true })"); await shot("light_night_stair");
  await v("v.walk.enter({ x: 0.8, y: 0, z: 13.5, heading: 80 })"); await shot("light_cloister");
  await v("v.walk.leave(); v.light(false); v.textures('flat')");
  if (onlyLight) throw "done";
  await v("v.storey('all'); v.roofs(false); v.annotations(true); v.view('floorplan')"); await shot("floorplan");
  await v("v.view('iso')"); await shot("iso");
  await v("v.roofs(true); v.annotations(false); v.view('3d'); v.camera3d([-68, 14, 30], [6, 6, -2])"); await shot("3d");
  await v("v.roofs(false); v.annotations(true); v.storey('upper'); v.view('floorplan')"); await shot("upper_floor");
  await v("v.storey('all'); v.view('floorplan'); v.select('room', 'church')"); await shot("inspector");
  // from inside (shapes.mjs): the cloister's arcade, the nave with its vault and the apse, and a piece in the inspector
  await v("v.select(null); v.roofs(true); v.annotations(false); v.view('3d'); v.camera3d([1.5, 1.7, 22.5], [16, 2.5, 6])"); await shot("cloister_inside");
  await v("v.camera3d([1, 1.7, -4], [40, 5, -4])"); await shot("church_inside");
  await v("v.camera3d([-30, 30, 45], [12, 4, 6])"); await shot("roofs");
  await v("v.camera3d([30, 3, -4], [40, 7, -4])"); await shot("apse_half_dome");
  await v("v.roofs(false); v.camera3d([6, 27, -6.5], [5.5, 8, -10.5])"); await shot("bell_tower_spiral");
  await v("v.roofs(true); v.camera3d([10, 1.7, 9], [12, 1, 12])"); await shot("well_cloister");
  // with the painted textures: the whole, the cloister, the nave and the dormitory
  await v("v.textures('painted'); v.camera3d([-68, 14, 30], [6, 6, -2])"); await shot("3d_painted");
  await v("v.camera3d([1.5, 1.7, 22.5], [16, 2.5, 6])"); await shot("cloister_painted");
  await v("v.camera3d([1, 1.7, -4], [40, 5, -4])"); await shot("church_painted");
  await v("v.roofs(false); v.camera3d([28, 8.6, 11], [33.5, 4.5, 6])"); await shot("dormitory_painted");
  // at eye height, in Walk mode (painted): the cloister, the stair by day half climbed, the bell tower's landing looking
  // down through the spiral's eye and the church's nave
  await v("v.walk.enter({ x: 0.8, y: 0, z: 13.5, heading: 80 })"); await shot("walk_cloister");
  await v("v.walk.enter({ x: 25, y: 0, z: 10.4, heading: 180 }); v.walk.steps(110, { forward: true })"); await shot("walk_stair");
  await v("v.walk.enter({ x: 25, y: 0, z: 10.4, heading: 180 }); v.walk.steps(400, { forward: true }); v.walk.look(0)"); await shot("walk_upper_floor");
  await v("v.walk.enter({ x: 1.5, y: 0, z: -4, heading: 90 })"); await shot("walk_church");
  await v("v.walk.leave(); v.textures('flat')");
  await v("v.roofs(false); v.view('iso'); const i = v.plan.pieces.findIndex((p) => p.shape === 'arcade'); v.select('piece', i)"); await shot("inspector_piece");
  // the panel: another seed, forged and checked in the browser
  await v("v.roofs(false); v.annotations(true); v.select(null); await v.seed(3); v.view('iso')"); await shot("panel");
  // figures up close: those who sleep in the dormitory and the refectory's ambush, with the player's mannequin beside
  await v("await v.seed(1); v.roofs(false); v.annotations(false); v.camera3d([28, 8.6, 11], [33.5, 4.5, 6])"); await shot("figures_dormitory");
  await v("v.camera3d([5, 3.2, 26], [13, 0.6, 29.5])"); await shot("figures_refectory");
  await v("v.camera3d([-41, 2.2, 9.5], [-45, 0.9, 6])"); await shot("figures_player");
  // a seeded fault: an enemy put inside a pilaster of the church, pointed at in red from the list
  const bad = forge(loadSheet(sheetArg), seed);
  const b = pieceBox(bad.pieces.find((q) => q.shape === "pillars" && !q.opening)), e = bad.enemies.find((q) => q.room === "church");
  if (e) { e.x = (b.x0 + b.x1) / 2; e.z = (b.z0 + b.z1) / 2; }
  await page.evaluate((p) => window.viewer.mountPlan(p), bad);
  await page.click("#checks .fault");
  await v("v.annotations(false); v.camera3d([e0x + 4, 3, e0z - 6], [e0x, 1, e0z])".replace(/e0x/g, String(e?.x ?? 0)).replace(/e0z/g, String(e?.z ?? 0))); await shot("fault");
} catch (e) { if (e !== "done") { failure = e; console.error(e); } }
await browser.close();
srv.close();
if (failure) process.exit(1);
console.log(`Captures in ${outDir}`);
