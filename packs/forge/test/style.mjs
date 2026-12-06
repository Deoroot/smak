// Test of the viewer's styles (packs/forge/viewer/style.js, sky and trees in the viewer) and of what they read: the
// place's profiles (sky-profile.mjs), the floors and the species of the surroundings (surroundings.mjs).
//   Node:
//   - each sky of surroundings.profiles is read from the .tres with its gradient, its fog and its sky light;
//   - the trail's floor is firm along its whole axis and the rock comes out where the slope is steep;
//   - the forest's species come out in the proportion of the sheet (without moving a tree: the same ones as before).
//   Browser:
//   - psx: each pixel in 5 bits per channel and the image in blocks of the internal pixel (270 lines);
//   - ramps: a grey sphere under the sky light comes out in few colours (the tones of its ramp);
//   - what is far takes the colour of the profile's fog; the sky's zenith, the colour of the .tres;
//   - a tree's shadow darkens the ground; the outline darkens edges; the trees vary in tone;
//   - no errors in the page.
//   node test/style.mjs [--seed-faults]
// --seed-faults: a .tres without sky, a floor that does not know the trail and a rock that does not show, species
// without broadleaves, a psx at 8 bits and at full resolution, a sphere without ramp, without fog, another zenith,
// without sky light, an outline that does not darken and all the trees with the same seed: each check has to catch
// its fault (and the test end in PASS).
// Ends with PASS or FAIL (exit code 0 or 1).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet } from "../sheets.mjs";
import { heightAt, groundAt, slopeAt, nearTrail, footprintDistance } from "../surroundings.mjs";
import { environmentProfile } from "../sky-profile.mjs";
import { serve, viewerUrl } from "../serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
/** A check. With --seed-faults, each has its seeded fault and what is asked is that it catches it (the condition does
 *  not hold): "ok" = the fault is seen. fixed: the one that is not seeded (no errors in the page) asks the same always. */
const ok = (cond, text, fixed = false) => {
  const good = seedFaults && !fixed ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults && !fixed ? `(seeded, it has to fail) ${text}` : text}`);
};

const sheet = loadSheet("monastery"), plan = forge(sheet, 1), ent = plan.surroundings;
const texts = Object.fromEntries(Object.entries(ent.profiles).map(([k, f]) => [k, readFileSync(join(ROOT, "sheets", f), "utf8")]));

// ── Node ──
console.log("node");
{
  const profiles = Object.entries(texts).map(([k, t]) => [k, environmentProfile(seedFaults ? t.replace(/^sky = .*$/m, "") : t)]);
  const bad = profiles.filter(([, p]) => p.sky.zenith.join() === p.sky.horizon.join() || !p.fog || !(p.sun.energy > 0)).map(([k]) => k);
  ok(profiles.length >= 2 && !bad.length, `each sky (${profiles.map(([k]) => k).join(", ")}) brings gradient, fog and sky light${bad.length ? `; not: ${bad.join(", ")}` : ""}`);

  // seeded: the floor without the trail (only what is trodden of the plain) and a rock that asks for slope 9
  const noTrail = seedFaults ? { ...ent, path: null } : ent, e2 = seedFaults ? { ...ent, grounds: { ...ent.grounds, rock: { ...ent.grounds.rock, gradient: 9 } } } : ent;
  const axisBad = ent.path.points.filter(([x, , z]) => groundAt(noTrail, x, z).base_ground < 0.99).length;
  ok(axisBad === 0, `the trail is firm along its whole axis (${ent.path.points.length - axisBad} of ${ent.path.points.length} points)`);
  const [X0, Z0, X1, Z1] = ent.box, R = ent.grounds.rock, steep = [];
  for (let x = X0; x < X1; x += 1.5) for (let z = Z0; z < Z1; z += 1.5) if (slopeAt(ent, x, z) > R.gradient + R.transition + 0.15) steep.push([x, z]);
  const noRock = steep.filter(([x, z]) => groundAt(e2, x, z).rock < 0.9).length;
  ok(steep.length > 5 && noRock === 0, `the rock shows where the slope passes ${(R.gradient + R.transition + 0.15).toFixed(2)} (${steep.length - noRock} of ${steep.length} places)`);

  const sheet2 = structuredClone(sheet);
  if (seedFaults) sheet2.surroundings.forest.species_mix = { conifer: 1 };
  const trees = forge(sheet2, 1).surroundings.trees, want = sheet.surroundings.forest.species_mix, n = trees.length;
  const share = (k) => trees.filter((t) => t.species === k).length / n;
  const deviation = Math.max(...Object.entries(want).map(([k, v]) => Math.abs(share(k) - v / Object.values(want).reduce((a, b) => a + b, 0))));
  ok(deviation < 0.06 && n === ent.trees.length && trees.every((t, i) => t.x === ent.trees[i].x && t.z === ent.trees[i].z), `the species come out as the sheet asks (${Object.keys(want).map((k) => `${k} ${(share(k) * 100).toFixed(0)} %`).join(", ")}; deviation ${(deviation * 100).toFixed(1)} %) and no tree moves`);
}

// ── browser ──
// the lone tree: far from the others, with its shadow (a test low sun) and a comparison point on the other side, in the sun
// (the forest is dense: the test plants one in the clearing, far from the rooms, the trail and the other trees)
const TEST_SUN = { height: 40, heading: 200 }, LONE_HEIGHT = 7;
const far = (x, z, d) => ent.trees.every((t) => Math.hypot(t.x - x, t.z - z) > d);
const offset = (t) => (t.height * 0.6) / Math.tan((TEST_SUN.height * Math.PI) / 180);
const b = (TEST_SUN.heading * Math.PI) / 180, [hx, hz] = [-Math.sin(b), Math.cos(b)]; // where the shadow falls
const free = (x, z) => footprintDistance(ent, x, z) > 3 && nearTrail(ent, x, z).r > 5;
let lone = null;
for (let x = ent.box[0] + 10; x < ent.box[2] - 10 && !lone; x += 1) for (let z = ent.box[1] + 10; z < ent.box[3] - 10 && !lone; z += 1) {
  const t = { x, z, r: 0.25, height: LONE_HEIGHT, species: "conifer", seed: 7 }, d = offset(t), P = [x + hx * d, z + hz * d], Q = [x - hx * d, z - hz * d];
  if (free(x, z) && free(...P) && free(...Q) && far(x, z, 6) && far(...P, 6) && far(...Q, d + 4)) lone = t;
}
const withLone = structuredClone(plan);
if (lone) withLone.surroundings.trees.push(lone);
const PLAIN = { name: "plain (test)", lines: null, bits: 8, dither: 0, vignette: null, ramp: null, outline: null };
const RAMPS = JSON.parse(readFileSync(join(ROOT, "styles", "ramps.json"), "utf8"));
const PSX = JSON.parse(readFileSync(join(ROOT, "styles", "psx.json"), "utf8"));
const teal = environmentProfile(texts.teal);
const to255 = (c) => c.map((v) => Math.round(v * 255));

const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const srv = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(viewerUrl(srv.address().port, "monastery", 1));
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 90000 });
  const V = (f, a) => page.evaluate(f, a);
  await V(async () => { await window.viewer.style("psx", "teal"); window.viewer.annotations(false); window.viewer.roofs(true); });
  const canvas = await V(() => window.viewer.canvasSize());
  const whole = () => V(([w, h]) => window.viewer.pixels(0, 0, w, h), canvas);
  const px = (data, x, y) => { if (x < 0 || y < 0 || x >= canvas[0] || y >= canvas[1]) return [NaN, NaN, NaN]; const i = (Math.round(y) * canvas[0] + Math.round(x)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const mean = (data, x, y, r = 3) => { const s = [0, 0, 0]; let n = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const c = px(data, x + i, y + j); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; n++; } return s.map((v) => v / n); };
  const dist = (a, c) => Math.max(...a.map((v, i) => Math.abs(v - c[i])));
  console.log(`browser (canvas ${canvas.join(" x ")}, lone tree: ${lone ? `(${lone.x}, ${lone.z}), ${lone.height} m` : "none"})`);

  // psx: 5 bits and blocks of the internal pixel
  await V((e) => { window.viewer.view("3d"); if (e) window.viewer.styleByHand(e); }, seedFaults ? { ...PSX, lines: null, bits: 8 } : null);
  {
    const d = await whole(), [w, h] = canvas, size = (await V(() => window.viewer.styleInfo())).block;
    const S = new Set(Array.from({ length: 32 }, (_, k) => Math.round((k * 255) / 31)));
    let in5 = 0, total = 0, inBlock = 0;
    for (let y = 40; y < h - 40; y += 3) for (let x = 40; x < w - 40; x += 3) {
      const c = px(d, x, y); total += 1; if (c.every((v) => S.has(v))) in5 += 1;
      const fy = h - 1 - y, y0 = h - 1 - Math.floor(fy / size) * size, x0 = Math.floor(x / size) * size, a = px(d, x0, y0);
      if (a.join() === c.join()) inBlock += 1;
    }
    ok(in5 / total > 0.995, `psx: each pixel in 5 bits per channel (${((in5 / total) * 100).toFixed(1)} % of ${total})`);
    ok(size === 3 && inBlock / total > 0.99, `psx: the image goes in blocks of ${size} px (${PSX.lines} lines in ${h}): ${((inBlock / total) * 100).toFixed(1)} % of the pixels the same as their block`);
  }

  // ramps: a grey sphere in the clearing, seen close up: few colours
  const [ex, ey, ez] = [ent.path.points[4][0], ent.path.points[4][1] + 3, ent.path.points[4][2] + 6];
  await V(([e, p]) => { window.viewer.styleByHand(e); window.viewer.testSphere(p, 2); window.viewer.camera3d([p[0] + 6, p[1] + 2, p[2] + 5], p); }, [seedFaults ? { ...RAMPS, ramp: null } : RAMPS, [ex, ey, ez]]);
  {
    const [cx, cy] = await V((p) => window.viewer.toScreen(p), [ex, ey, ez]), [, ty] = await V((p) => window.viewer.toScreen(p), [ex, ey + 2, ez]);
    const r = Math.abs(cy - ty) * 0.6, d = await whole(), colours = new Set();
    for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) if (x * x + y * y < r * r) colours.add(px(d, cx + x, cy + y).join());
    const top = 3 * (RAMPS.ramp.steps + 1);
    ok(r > 20 && colours.size <= top, `ramps: the grey sphere comes out in ${colours.size} colours (the tones of its ramp: at most ${top}; radius ${r.toFixed(0)} px)`);
  }
  await V(() => window.viewer.testSphere(null));

  // fog: with a test fog (magenta, from 5 to 40 m from the focus), what is at the edge of the map is fog
  const FOG = { start: 5, end: 40, curve: 1, color: [0.9, 0.1, 0.6], energy: 1 };
  await V(([e, p]) => { window.viewer.styleByHand(e); window.viewer.profileByHand(p); window.viewer.view("3d"); }, [PLAIN, { ...teal, fog: seedFaults ? null : FOG }]);
  {
    const [X0, Z0, X1] = ent.box, p = [(X0 + X1) / 2, heightAt(ent, (X0 + X1) / 2, Z0 + 10) + 1, Z0 + 10];
    const [x, y] = await V((q) => window.viewer.toScreen(q), p), c = mean(await whole(), x, y, 2), f = to255(FOG.color);
    ok(dist(c, f) < 12, `what is far (${p.map((v) => v.toFixed(0)).join(", ")}) is fog: ${c.map((v) => v.toFixed(0)).join(", ")} (fog ${f.join(", ")})`);
  }

  // sky: the zenith is the .tres's
  await V(([p, q]) => { window.viewer.profileByHand(p); window.viewer.camera3d(q, [q[0] + 1, 300, q[2]]); }, [seedFaults ? { ...teal, sky: { ...teal.sky, zenith: [1, 0, 0] } } : teal, [ent.path.points[3][0], 20, ent.path.points[3][2]]]);
  {
    const c = mean(await whole(), canvas[0] / 2, canvas[1] / 2, 2), f = to255(teal.sky.zenith);
    ok(dist(c, f) < 6, `the sky's zenith is the .tres's: ${c.map((v) => v.toFixed(0)).join(", ")} (${f.join(", ")}, surroundings.tres)`);
  }

  // shadow: with a low test sky light, the ground in the lone tree's shadow is darker than in the sun
  if (lone) {
    await V(async ([pl, e, p, t]) => {
      await window.viewer.mountPlan(pl); window.viewer.annotations(false); window.viewer.roofs(true);
      window.viewer.styleByHand(e); window.viewer.profileByHand(p); window.viewer.camera3d([t.x, 70, t.z + 0.5], [t.x, 0, t.z]);
    }, [withLone, PLAIN, { ...teal, fog: null, sun: { ...teal.sun, ...TEST_SUN, energy: seedFaults ? 0 : 1.2 } }, lone]);
    const d0 = offset(lone), P = [lone.x + hx * d0, lone.z + hz * d0], Q = [lone.x - hx * d0, lone.z - hz * d0];
    const [px1, py1] = await V((q) => window.viewer.toScreen(q), [P[0], heightAt(ent, ...P), P[1]]), [qx, qy] = await V((q) => window.viewer.toScreen(q), [Q[0], heightAt(ent, ...Q), Q[1]]);
    const d = await whole(), l = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], shadow = l(mean(d, px1, py1, 1)), sun = l(mean(d, qx, qy, 1));
    ok(shadow < sun * 0.8, `the tree's shadow darkens the ground: ${shadow.toFixed(0)} in the shadow, ${sun.toFixed(0)} in the sun`);
  } else ok(false, "there is no lone tree to measure its shadow", true);

  // outline: darkens (and only darkens) the edges
  await V(([p]) => { window.viewer.profileByHand(p); window.viewer.view("iso"); }, [teal]);
  {
    const without = { ...RAMPS, outline: null }, withIt = seedFaults ? { ...RAMPS, outline: { ...RAMPS.outline, strength: 1 } } : RAMPS;
    await V((e) => window.viewer.styleByHand(e), without); const a = await whole();
    await V((e) => window.viewer.styleByHand(e), withIt); const c = await whole();
    let change = 0, darker = 0;
    for (let i = 0; i < a.length; i += 4) { const sa = a[i] + a[i + 1] + a[i + 2], sc = c[i] + c[i + 1] + c[i + 2]; if (sa !== sc) { change += 1; if (sc < sa) darker += 1; } }
    const n = a.length / 4;
    ok(change / n > 0.003 && darker / Math.max(1, change) > 0.95, `the outline darkens edges: ${((change / n) * 100).toFixed(1)} % of the pixels change, ${((darker / Math.max(1, change)) * 100).toFixed(0)} % of them darker`);
  }

  // trees: each with its tone
  const p2 = structuredClone(plan);
  if (seedFaults) for (const t of p2.surroundings.trees) t.seed = 1;
  await V((p) => window.viewer.mountPlan(p), p2);
  {
    const [distinct, total] = await V(() => {
      const cs = window.viewer.crownColours();
      return [new Set(cs).size, cs.length];
    });
    ok(total === ent.trees.length && distinct / total > 0.5, `each tree with its tone: ${distinct} tones in ${total} crowns`);
  }
  ok(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join("; ")}` : ""}`, true);
} finally {
  await browser.close();
  srv.close();
}

console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
