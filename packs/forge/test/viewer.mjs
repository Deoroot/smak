// Test of the forge viewer in a browser without a window (Playwright, from packs/forge/node_modules): the viewer
// forges and checks the place itself, and has to give the same as the command line.
//   node test/viewer.mjs [--seed-faults]
// It looks at: the browser's plan is identical to Node's with seeds 1 to 5 (same core, same random draws); its checks
// give the same; "Random" changes the enemies; each layer's box hides its layer and shows it again; the place has its
// tab; the "Textures" selector paints everything that has a material (64 px, <= 32 colours, NEAREST, repeating) and
// goes back to the flat ones; "Walk" (first person, without a keyboard: step by step) stops at a wall, climbs the day
// stair to the upper storey and the bell tower's spiral to its landing, and goes from the arrival to the cloister.
// "Light" turns on the nearest lights with shadow, paints the route with the same measure as Node and the bar says the
// light when walking. Fault marks: with the upper gallery's window at 0.7 m from the floor, the viewer puts one mark
// for each place Node gives (parapet), its box hides them, and clicking the fault turns them yellow and takes the
// camera to the first.
// --seed-faults also: without the marks layer, the test sees they are missing; with steps of 0.5 m in the spiral (more
// than the step height, 0.45), walking must not climb it; without the sheet's lights, the panel shows ✘ in "darkness"
// and the painted route comes out darker.
// --seed-faults: the browser forges a sheet without the door from the antechamber to the dormitory, and it gives PASS
//   only if the panel shows ✘ in "path" and clicking that fault points at something in red.
// Not ported from the original: the "pack" textures mode (the paid texture pack is not ported).
// Ends with PASS or FAIL (exit code 0 or 1).
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet } from "../sheets.mjs";
import { CHECKS, check, lineOfSight } from "../checks.mjs";
import { measureDarkness } from "../lights.mjs";
import { MATERIALS } from "../materials.mjs";
import { serve, viewerUrl } from "../serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };

// ── walking without a keyboard (they are evaluated in the page) ──
/** Goes through the points [x, z] looking at each and walking; returns where it ends (and if it got stuck). It walks
 *  without drawing and draws once at the end (each frame in software costs ~30 ms). */
const GO = async ([points, max]) => {
  const a = window.viewer.walk;
  let e = a.state(), n = 0, stuck = 0;
  for (const [x, z] of points) {
    while (Math.hypot(x - e.x, z - e.z) > 0.25 && n < max) {
      a.look((Math.atan2(x - e.x, -(z - e.z)) * 180) / Math.PI, false);
      const before = e; e = a.steps(1, { forward: true }, false); n += 1;
      stuck = Math.hypot(e.x - before.x, e.z - before.z) < 1e-4 ? stuck + 1 : 0;
      if (stuck > 30) { a.steps(0); return { ...a.state(), stuck: true }; }
    }
  }
  a.steps(0);
  return { ...a.state(), stuck: false };
};
/** Climbs a room's spiral: starts on the floor before the first step, on the tread line, and keeps turning. */
const SPIRAL = async ([room, max]) => {
  const v = window.viewer, a = v.walk, ps = v.plan.pieces.filter((p) => p.room === room && p.part === "tread").sort((p, q) => p.tread - q.tread);
  const hub = v.plan.pieces.find((p) => p.room === room && p.part === "pier");
  const c = [0, 1].map((i) => hub.pts.reduce((s, q) => s + q[i], 0) / hub.pts.length);
  const ct = (p) => [0, 1].map((i) => p.pts.reduce((s, q) => s + q[i], 0) / p.pts.length);
  const ang = (q) => Math.atan2(q[1] - c[1], q[0] - c[0]);
  const R = ps.slice(0, 8).reduce((s, p) => s + Math.hypot(ct(p)[0] - c[0], ct(p)[1] - c[1]), 0) / 8;
  const d = Math.atan2(Math.sin(ang(ct(ps[1])) - ang(ct(ps[0]))), Math.cos(ang(ct(ps[1])) - ang(ct(ps[0])))), direction = Math.sign(d);
  const a0 = ang(ct(ps[0])) - direction * 0.5, room0 = v.plan.rooms.find((s) => s.id === room);
  a.enter({ x: c[0] + R * Math.cos(a0), y: room0.y0, z: c[1] + R * Math.sin(a0), heading: 0 });
  const upTo = ps[0].climb.to;
  let e = a.state(), n = 0;
  while (e.y < upTo - 0.05 && n < max) {
    const t = Math.atan2(e.z - c[1], e.x - c[0]) + direction * 0.4, px = c[0] + R * Math.cos(t), pz = c[1] + R * Math.sin(t);
    a.look((Math.atan2(px - e.x, -(pz - e.z)) * 180) / Math.PI, false);
    e = a.steps(1, { forward: true }, false); n += 1;
  }
  a.steps(0);
  return { ...e, to: upTo, n };
};

/** Forges in the page the monastery with the upper gallery's window at 0.7 m (the "parapet" check fails) and gives its
 *  marks and Node's with the same plan. */
async function parapetMarks(page) {
  const plan = await page.evaluate(async () => {
    const h = await window.viewer.readSheet("monastery");
    h.doors.find((q) => q.type === "window" && q.a === "upper_gallery").y = 5.2;
    await window.viewer.forgeSheet(h, 1);
    return JSON.stringify(window.viewer.plan);
  });
  const node = check(JSON.parse(plan)).flatMap((r) => r.where ?? []);
  return { ...(await page.evaluate(() => window.viewer.marks())), node };
}

const srv = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(viewerUrl(srv.address().port, "monastery", 1));
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 30000 });

  if (!seedFaults) {
    for (let n = 1; n <= 5; n += 1) {
      const fromBrowser = await page.evaluate(async (k) => { await window.viewer.seed(k); return JSON.stringify(window.viewer.plan); }, n);
      ok(fromBrowser === JSON.stringify(forge(loadSheet("monastery"), n)), `seed ${n}: the browser's plan is Node's`);
    }
    const browserChecks = await page.evaluate(() => window.viewer.checks().map((c) => `${c.id}:${c.ok}`).join(" "));
    ok(browserChecks === check(forge(loadSheet("monastery"), 5)).map((c) => `${c.id}:${c.ok}`).join(" "), "its checks give the same as in Node");
    const marks = await page.$$eval("#checks .comp", (d) => d.map((x) => x.className));
    ok(marks.length === Object.keys(CHECKS).length && marks.every((c) => c.includes("ok")), `the panel shows ${marks.length} checks, all ✔`);

    const before = await page.evaluate(() => JSON.stringify(window.viewer.plan.enemies));
    const seedBefore = await page.evaluate(() => window.viewer.plan.seed);
    await page.click("#b-random");
    await page.waitForFunction((s) => window.viewer.plan.seed !== s, seedBefore, { timeout: 15000 });
    ok(await page.evaluate((a) => JSON.stringify(window.viewer.plan.enemies) !== a, before), "\"Random\" forges another seed and changes the enemies");
    ok(Number(await page.inputValue("#seed")) === (await page.evaluate(() => window.viewer.plan.seed)), "the seed box shows the new seed");

    // each layer's box: hides its layer (0 visible) and when ticked again what there was comes back
    const layers = await page.$$eval("#panel input[data-layer]", (d) => d.map((x) => x.dataset.layer));
    for (const k of layers.filter((c) => c !== "faults")) { // the faults one, with a plan that fails (below)
      const n0 = (await page.evaluate(() => window.viewer.visible()))[k];
      await page.click(`#panel input[data-layer="${k}"]`);
      const n1 = (await page.evaluate(() => window.viewer.visible()))[k];
      await page.click(`#panel input[data-layer="${k}"]`);
      const n2 = (await page.evaluate(() => window.viewer.visible()))[k];
      ok(n0 > 0 && n1 === 0 && n2 === n0, `the layer "${k}" hides and comes back (${n0} → ${n1} → ${n2})`);
    }
    const tabs = await page.$$eval("#tabs .tab", (d) => d.map((x) => x.textContent));
    ok(tabs.includes("monastery") && tabs.includes("sampler"), `tabs: ${tabs.join(", ")}`);
    // the sampler: its tab forges it in the browser the same as Node, with all the checks good
    await page.click("#tabs .tab:has-text('sampler')");
    await page.waitForFunction(() => window.viewer.plan.place === "sampler", null, { timeout: 15000 });
    const sa = await page.evaluate(() => JSON.stringify(window.viewer.plan));
    ok(sa === JSON.stringify(forge(loadSheet("sampler"), JSON.parse(sa).seed)), "the browser's sampler is Node's");
    ok((await page.$$eval("#checks .comp.ok", (d) => d.length)) === Object.keys(CHECKS).length, `the sampler passes its ${Object.keys(CHECKS).length} checks in the panel`);
    await page.click("#tabs .tab:has-text('monastery')");
    await page.waitForFunction(() => window.viewer.plan.place === "monastery", null, { timeout: 15000 });
    ok(await page.evaluate(() => window.viewer.plan.figures.length > 0 && window.viewer.visible().figures >= window.viewer.plan.enemies.length + window.viewer.plan.figures.length), "the sheet's enemies and figures are drawn as mannequins");
    // textures: the selector paints and unpaints; each texture in the game's style
    ok((await page.evaluate(() => window.viewer.painted())).painted_count === 0, "with \"flat\" nothing is painted");
    await page.selectOption("#textures", "painted");
    const pin = await page.evaluate(() => window.viewer.painted());
    ok(pin.using > 500 && pin.painted_count === pin.using, `"painted" paints the ${pin.using} meshes with a material (${pin.painted_count})`);
    const texs = await page.evaluate((names) => names.map((n) => [n, window.viewer.texture(n)]), Object.keys(MATERIALS));
    const bad = texs.filter(([, t]) => !(t.side === 64 && t.colours <= 32 && t.nearest && t.repeats));
    ok(bad.length === 0, `the ${texs.length} textures in the browser: 64 px, <= 32 colours, NEAREST and repeating${bad.length ? ` (not: ${bad.map(([n]) => n).join(", ")})` : ""}`);
    await page.selectOption("#textures", "flat");
    ok((await page.evaluate(() => window.viewer.painted())).painted_count === 0, "going back to \"flat\" takes the paint off");

    // walk: the button enters where the sheet's player is and Esc leaves
    await page.click("#b-walk");
    const j = await page.evaluate(() => ({ e: window.viewer.walk.state(), f: window.viewer.plan.figures.find((f) => f.faction === "player") }));
    ok(j.e.active && Math.hypot(j.e.x - j.f.x, j.e.z - j.f.z) < 0.01 && (await page.textContent("#state")).startsWith("Walking"), `"Walk" starts where the player is (${j.e.x.toFixed(1)}, ${j.e.z.toFixed(1)}, room ${j.e.room})`);
    await page.keyboard.press("Escape");
    ok(!(await page.evaluate(() => window.viewer.walk.state().active)), "Esc leaves walking");
    // a wall stops: from the chapter room's centre towards its north wall (z = 0, no door)
    await page.evaluate(() => window.viewer.walk.enter({ x: 29, y: 0, z: 5, heading: 0 }));
    const wall = await page.evaluate(() => window.viewer.walk.steps(240, { forward: true }));
    ok(wall.z > 0.2 + 0.3 - 0.06 && wall.z < 1, `walking towards a wall stops in front (z ${wall.z.toFixed(2)}; the wall ends at 0.2 and the body measures 0.3)`);
    // the day stair: from below (north) up (south), to the upper storey
    await page.evaluate(() => window.viewer.walk.enter({ x: 25, y: 0, z: 10.4, heading: 180 }));
    const stair = await page.evaluate(() => window.viewer.walk.steps(300, { forward: true }));
    ok(Math.abs(stair.y - 4.5) < 0.05, `climbs the day stair to the upper storey's floor (y ${stair.y.toFixed(2)}, the floor is at 4.5)`);
    // the bell tower's spiral to its landing
    const spiral = await page.evaluate(SPIRAL, ["bell_tower", 4000]);
    ok(spiral.y >= spiral.to - 0.05, `climbs the bell tower's spiral to the landing (y ${spiral.y.toFixed(2)} of ${spiral.to}, ${spiral.n} steps)`);
    // from the arrival to the cloister, by the doors: with seed 1 (after "Random" the seed is any, and a loose cart can
    // fall on the straight) and from where the player starts, which the forge leaves free
    await page.evaluate(() => window.viewer.seed(1));
    const route = await page.evaluate(() => {
      const v = window.viewer, pu = (a, b) => v.plan.doors.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
      const s = (id) => v.plan.rooms.find((x) => x.id === id), c = (id) => [(s(id).box[0] + s(id).box[2]) / 2, (s(id).box[1] + s(id).box[3]) / 2];
      const pts = [["path", "gatehouse"], ["gatehouse", "gatehouse_court"], ["gatehouse_court", "cloister"]].map(([a, b]) => [pu(a, b).x, pu(a, b).z]);
      pts.unshift([pts[0][0] - 4, pts[0][1] + 2.5]); // by the north side of the path, which the carts (seed 1) leave free
      const u = pts.at(-1), k = c("cloister"), l = Math.hypot(k[0] - u[0], k[1] - u[1]);
      pts.push([u[0] + ((k[0] - u[0]) / l) * 2, u[1] + ((k[1] - u[1]) / l) * 2]);
      const j = v.plan.figures.find((f) => f.faction === "player"); v.walk.enter({ x: j.x, y: 0, z: j.z });
      return pts;
    });
    const end = await page.evaluate(GO, [route, 3000]);
    ok(!end.stuck && end.room === "cloister", `walks from the arrival to the cloister by its doors (ends in ${end.room}${end.stuck ? ", stuck" : ""})`);
    await page.evaluate(() => window.viewer.walk.leave());
    // light: the button turns on the nearest with shadow; the painted route is Node's measure; when walking, the bar
    // says the light (the church's nave, far from its lights, is dark); turning it off brings the sun back
    await page.click("#b-light");
    const li = await page.evaluate(() => window.viewer.lightInfo());
    const nodePlan = forge(loadSheet("monastery"), await page.evaluate(() => window.viewer.plan.seed));
    const node = measureDarkness(nodePlan, (a, b) => lineOfSight(nodePlan, a, b).ve);
    ok(li.active && li.lit === Math.min(li.most, li.total) && li.total === nodePlan.lights.length && (await page.textContent("#state")).includes("light:"),
      `"Light" turns on ${li.lit} of ${li.total} lights (the nearest, with shadow) and says so in the bar`);
    ok(li.route === node.samples.length && li.dark_spots === node.samples.filter((q) => q.dark_spot).length,
      `the painted route is Node's measure (${li.route} samples, ${li.dark_spots} dark: ${li.percent.toFixed(0)} %)`);
    await page.evaluate(() => window.viewer.walk.enter({ x: 1.5, y: 0, z: -4, heading: 90 }));
    ok((await page.textContent("#state")).includes("(dark)"), "when walking with light, the bar says the light and that the nave is dark");
    await page.evaluate(() => { window.viewer.walk.leave(); window.viewer.light(false); });
    ok(!(await page.evaluate(() => window.viewer.lightInfo().active)) && !(await page.textContent("#state")).includes("light:"), "pressing \"Light\" again turns it off");
    // fault marks: Node's, in their place; the box hides them; clicking the fault takes the camera to the first
    const m = await parapetMarks(page);
    ok(m.total > 0 && m.total === m.node.length && m.points.every((q, i) => Math.hypot(q.x - m.node[i].x, q.y - m.node[i].y, q.z - m.node[i].z) < 1e-6), `one mark for each place of Node: ${m.total} of parapet (Node gives ${m.node.length})`);
    await page.click('#panel input[data-layer="faults"]');
    const noLayer = await page.evaluate(() => window.viewer.visible().faults);
    await page.click('#panel input[data-layer="faults"]');
    ok(noLayer === 0 && (await page.evaluate(() => window.viewer.visible().faults)) === m.total, `the "Fault marks" box hides them and brings them back (${m.total} → ${noLayer} → ${m.total})`);
    await page.evaluate(() => window.viewer.view("floorplan"));
    await page.click("#checks .fault.spot");
    const after = await page.evaluate(() => ({ m: window.viewer.marks(), c: window.viewer.cameraInfo() }));
    const p0 = m.points[0], dTarget = Math.hypot(after.c.target[0] - p0.x, after.c.target[2] - p0.z);
    ok(after.m.chosen === m.total && dTarget < 0.5 && after.c.ortho && after.c.zoom >= 4, `clicking the fault turns its ${after.m.chosen} marks yellow and takes the camera to the first (at ${dTarget.toFixed(2)} m, zoom ${after.c.zoom})`);
    await page.evaluate(async () => { await window.viewer.seed(1, "monastery"); window.viewer.view("floorplan"); });
  } else {
    await page.evaluate(async () => {
      const h = await window.viewer.readSheet("monastery");
      h.doors = h.doors.filter((p) => !(p.a === "landing" && p.b === "dormitory") && !(p.a === "dormitory" && p.b === "landing"));
      await window.viewer.forgeSheet(h, 1);
    });
    const badOnes = await page.$$eval("#checks .comp.bad", (d) => d.map((x) => x.textContent));
    ok(badOnes.some((t) => t.includes("path")), `the panel shows ✘ in "path" (${badOnes.join("; ") || "no ✘"})`);
    const fault = await page.$$eval("#checks .fault", (d) => d.map((x) => x.textContent).find((t) => t.startsWith("path[")));
    const pointed = fault ? await page.evaluate((t) => window.viewer.culprit(t), fault) : false;
    ok(pointed, `clicking the fault "${fault ?? "?"}" points at the culprit`);
    // walking: a spiral with steps of 0.5 m (more than step_height of movement.json, 0.45) is not climbed
    await page.evaluate(async () => {
      const h = await window.viewer.readSheet("monastery");
      h.rooms.find((s) => s.id === "bell_tower").shapes.find((f) => f.shape === "spiral_stair").riser = 0.5;
      await window.viewer.forgeSheet(h, 1);
    });
    const spiral = await page.evaluate(SPIRAL, ["bell_tower", 1500]);
    ok(spiral.y < 1, `with steps of 0.5 m, walking does not climb the spiral (it stays at y ${spiral.y.toFixed(2)})`);
    // light: without the sheet's lights, "darkness" jumps and the painted route comes out darker
    const withLights = await page.evaluate(async () => { await window.viewer.seed(1, "monastery"); window.viewer.light(true); return window.viewer.lightInfo(); });
    await page.evaluate(async () => { const h = await window.viewer.readSheet("monastery"); for (const s of h.rooms) delete s.lights; await window.viewer.forgeSheet(h, 1); });
    const withoutLights = await page.evaluate(() => window.viewer.lightInfo());
    const badLight = await page.$$eval("#checks .comp.bad", (d) => d.map((x) => x.textContent));
    ok(badLight.some((t) => t.includes("darkness")) && withoutLights.dark_spots > withLights.dark_spots && withoutLights.lit === 0,
      `without lights, the panel shows ✘ in "darkness" and the dark route goes from ${withLights.dark_spots} to ${withoutLights.dark_spots} samples`);
    // marks: without the layer, the check that all are seen notices
    await page.evaluate(() => window.viewer.layer("faults", false));
    const ms = await parapetMarks(page), vis = await page.evaluate(() => window.viewer.visible().faults);
    ok(!(vis === ms.node.length && vis > 0), `without the marks layer, the test sees they are missing (${vis} visible of ${ms.node.length})`);
    await page.evaluate(() => window.viewer.layer("faults", true));
  }
  ok(errors.length === 0, `no errors in the page${errors.length ? `: ${errors[0]}` : ""}`);
} catch (e) { faults += 1; console.log(`  FAULT: ${e.message}`); }
await browser.close();
srv.close();
console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
