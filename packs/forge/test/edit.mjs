// Test of editing by hand in the Babylon viewer (packs/forge/viewer/edit.js, packs/forge/sheet-text.mjs, the "placed"
// of forge.mjs and POST /sheet of serve.mjs):
//   - Node: changing values of the sheet in its text leaves the rest of the file the same, line by line;
//   - Node: a "placed" prop falls where the sheet says and does not move the other props (it spends no random draws);
//   - viewer: with "Edit", dragging the player with the mouse moves it (x, z in the sheet) and it is forged and checked again;
//   - viewer: moving a door changes its "at" and the plan's door; E turns the player 15º;
//   - viewer: "Pin" turns the chapel's altar (a wall one) into a placed, in the same place, and then it is moved;
//   - viewer: Undo takes away the last change and the plan is as it was before it;
//   - viewer: "Write to the sheet" writes into a copy of the sheets (not the real ones) only what changed.
//   node test/edit.mjs [--seed-faults]
// --seed-faults: the sheet rewritten whole (JSON.stringify), the placed as "scattered", dragging without "Edit", the
// door "moved" to where it was, E without "Edit", "Pin" with a door selected, no Undo and writing into a sheet that
// is not there. Each check has to fail. Ends with PASS or FAIL.
import { createRequire } from "node:module";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet } from "../sheets.mjs";
import { apply, applyToSheet } from "../sheet-text.mjs";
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
const SHEETS = join(ROOT, "sheets"), SHEET = join(SHEETS, "monastery.json");
const original = readFileSync(SHEET, "utf8");
const differing = (a, b) => { const x = a.split("\n"), y = b.split("\n"); let n = Math.abs(x.length - y.length); for (let i = 0; i < Math.min(x.length, y.length); i += 1) if (x[i] !== y[i]) n += 1; return n; };

// ── Node: the text ──
const h0 = JSON.parse(original), when = h0.rooms.findIndex((s) => s.id === "chapel");
const ops = [{ op: "put", route: ["doors", 2, "at"], value: 0.55 }, { op: "put", route: ["figures", 0, "x"], value: -44 },
  { op: "add", route: ["rooms", when, "props"], value: { gen: "placed", type: "barrel", x: 33, z: 30, turn: 30 } }];
let text = apply(original, ops);
if (seedFaults) text = `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
const nd = differing(original, text);
ok(nd === 3 && JSON.stringify(JSON.parse(text)) === JSON.stringify(applyToSheet(structuredClone(h0), ops)), `3 changes in the sheet's text: ${nd} lines differ of ${original.split("\n").length}, and the sheet is the same as with the changes made to the object`);

// ── Node: the placed ──
const hp = loadSheet("monastery");
hp.rooms.find((s) => s.id === "chapel").props.push(seedFaults ? { gen: "scattered", type: "barrel", n: 1 } : { gen: "placed", type: "barrel", x: 33, z: 30, turn: 30 });
const pa = forge(loadSheet("monastery"), 1), pb = forge(hp, 1), barrel = pb.props.find((p) => p.room === "chapel" && p.type === "barrel");
const rest = (p) => p.props.filter((q) => q !== barrel).map((q) => `${q.rule}@${q.x.toFixed(3)},${q.z.toFixed(3)}`).join();
ok(barrel?.x === 33 && barrel.z === 30 && barrel.turn === 30 && rest(pa) === rest(pb), `the placed falls at 33, 30 (${barrel?.x?.toFixed(2)}, ${barrel?.z?.toFixed(2)}) and the other props do not move`);

// ── browser, with a copy of the sheets ──
const copy = mkdtempSync(join(TMP, "forge_edit_"));
cpSync(SHEETS, copy, { recursive: true });
const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const srv = await serve({ port: 0, sheets: copy });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(viewerUrl(srv.address().port, "monastery", 1));
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 180000 });
  // seeded: the sheet to write into is gone (the server reads and writes the same folder, so it is taken away after loading)
  if (seedFaults) rmSync(join(copy, "monastery.json"));
  const ev = (f, a) => page.evaluate(f, a);
  const fig0 = () => ev(() => { const f = window.viewer.plan.figures.find((q) => q.faction === "player"); return { x: f.x, z: f.z, heading: f.heading, i: window.viewer.plan.figures.indexOf(f) }; });

  // drag the player with the mouse, 2 m east (seeded: without "Edit")
  await ev((b) => { const v = window.viewer; v.edit.set(b); v.annotations(false); v.camera3d([-45, 9, 15], [-45, 0, 6]); }, !seedFaults);
  const j0 = await fig0();
  const [a, b] = await ev(([x, z]) => [window.viewer.toScreen([x, 1, z]), window.viewer.toScreen([x + 2, 1, z])], [j0.x, j0.z]);
  const box = await page.locator("#view canvas").first().boundingBox();
  await page.mouse.move(box.x + a[0], box.y + a[1]); await page.mouse.down();
  for (let k = 1; k <= 10; k += 1) await page.mouse.move(box.x + a[0] + ((b[0] - a[0]) * k) / 10, box.y + a[1] + ((b[1] - a[1]) * k) / 10);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const j1 = await fig0(), c1 = await ev(() => ({ changes: window.viewer.edit.changes(), checks: window.viewer.checks().length }));
  ok(j1.x - j0.x > 1 && Math.abs(j1.z - j0.z) < 0.5 && c1.changes.length === 1 && c1.changes[0].ops.some((o) => o.route.join() === "figures,0,x") && c1.checks > 20,
    `dragging the player: from ${j0.x.toFixed(2)}, ${j0.z.toFixed(2)} to ${j1.x.toFixed(2)}, ${j1.z.toFixed(2)}; ${c1.changes.length} change (${c1.changes[0]?.text ?? "-"}), ${c1.checks} checks`);
  if (seedFaults) await ev(() => window.viewer.edit.set(true));

  // the door gatehouse_court–cloister (doors[2]), 1.5 m towards the start of the wall (seeded: to where it was)
  const p0 = await ev(() => window.viewer.plan.doors[2]);
  const dx = p0.axis === "x" ? 0 : seedFaults ? 0 : -1.5, dz = p0.axis === "x" ? (seedFaults ? 0 : -1.5) : 0;
  await ev(([x, z]) => window.viewer.edit.move("door", "door_2", x, z), [p0.x + dx, p0.z + dz]);
  const p1 = await ev(() => ({ p: window.viewer.plan.doors[2], c: window.viewer.edit.changes().at(-1), bad: window.viewer.checks().filter((r) => !r.ok).map((r) => r.id) }));
  const at = p1.c?.ops?.[0]?.route?.join() === "doors,2,at" ? p1.c.ops[0].value : null;
  ok(at !== null && at < 0.7 && Math.hypot(p1.p.x - p0.x, p1.p.z - p0.z) > 1.4, `moving the door: at 0.7 → ${at}, from ${p0.x.toFixed(2)}, ${p0.z.toFixed(2)} to ${p1.p.x.toFixed(2)}, ${p1.p.z.toFixed(2)}; checks failing: ${p1.bad.join(", ") || "none"}`);

  // E turns the player (seeded: without "Edit")
  await ev((i) => window.viewer.select("figure", i), j1.i);
  if (seedFaults) await ev(() => window.viewer.edit.set(false));
  await page.keyboard.press("KeyE"); await page.waitForTimeout(200);
  const j2 = await fig0();
  ok(((j2.heading - j1.heading + 360) % 360) === 15, `E turns the player: heading ${j1.heading} → ${j2.heading}`);
  if (seedFaults) await ev(() => window.viewer.edit.set(true));

  // "Pin" the chapel's altar and move it (seeded: with the door selected)
  const alt0 = await ev(() => { const v = window.viewer, i = v.plan.props.findIndex((p) => p.room === "chapel" && p.type === "altar"); return { i, ...v.plan.props[i] }; });
  await ev(([i, s]) => { const v = window.viewer; if (s) v.select("door", "door_2"); else v.select("prop", i); return v.edit.pin(); }, [alt0.i, seedFaults]);
  const alt1 = await ev(() => { const v = window.viewer, i = v.plan.props.findIndex((p) => p.room === "chapel" && p.type === "altar"); return { i, ...v.plan.props[i], ed: v.edit.editable("prop", i) }; });
  if (alt1.ed?.move) await ev(([i, x, z]) => window.viewer.edit.move("prop", i, x, z), [alt1.i, alt1.x + 1, alt1.z]);
  const alt2 = await ev(() => window.viewer.plan.props.find((p) => p.room === "chapel" && p.type === "altar"));
  ok(/\] placed altar/.test(alt1.rule) && Math.hypot(alt1.x - alt0.x, alt1.z - alt0.z) < 0.06 && Math.abs(alt2.x - alt1.x - 1) < 0.06,
    `"Pin" the altar: ${alt0.rule} → ${alt1.rule} at ${alt1.x.toFixed(2)}, ${alt1.z.toFixed(2)} (before ${alt0.x.toFixed(2)}, ${alt0.z.toFixed(2)}); moved to ${alt2.x.toFixed(2)}`);

  // Undo: the last one (moving the altar) gone, and the altar where it was pinned (seeded: not undone)
  const n0 = (await ev(() => window.viewer.edit.changes())).length;
  if (!seedFaults) await page.click("#b-undo");
  await page.waitForTimeout(300);
  const d1 = await ev(() => ({ n: window.viewer.edit.changes().length, alt: window.viewer.plan.props.find((p) => p.room === "chapel" && p.type === "altar") }));
  ok(d1.n === n0 - 1 && Math.hypot(d1.alt.x - alt1.x, d1.alt.z - alt1.z) < 0.06, `Undo: ${n0} → ${d1.n} changes; the altar goes back to ${d1.alt.x.toFixed(2)}, ${d1.alt.z.toFixed(2)}`);

  // write into the copy (seeded: into a folder that does not exist)
  const ops2 = (await ev(() => window.viewer.edit.changes())).flatMap((c) => c.ops);
  const r = await ev(() => window.viewer.edit.write());
  const written = seedFaults ? original : readFileSync(join(copy, "monastery.json"), "utf8"), nl = differing(original, written);
  ok(r.ok && nl > 0 && nl <= ops2.length && JSON.stringify(JSON.parse(written)) === JSON.stringify(applyToSheet(JSON.parse(original), ops2)) && (await ev(() => window.viewer.edit.changes())).length === 0,
    `"Write to the sheet": ${r.ok ? `${r.changes} changes, ${nl} lines differ` : `no (${r.motif})`}`);
  fixed(readFileSync(SHEET, "utf8") === original, "the real sheet has not been touched");
  fixed(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join("; ")}` : ""}`);
} catch (e) {
  faults += 1;
  console.log(`  FAULT: ${e.message ?? e}`);
} finally {
  await browser.close();
  srv.close();
  rmSync(copy, { recursive: true, force: true });
}
console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
