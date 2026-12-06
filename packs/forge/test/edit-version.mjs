// Test of editing enemies, boss and loot in the version that is seen (packs/forge/viewer/edit.js, fixed_enemies and
// fixed_loot of forge.mjs, bosses with a place in versions.mjs):
//   - Node: a fixed enemy falls where the version says and counts in its fight (the room has the same ones);
//   - Node: a fixed loot falls where it says, counts in "loot" and changes nothing of the other rooms (no random draws);
//   - Node: what is fixed in a room that the version closes is a fault of the version;
//   - viewer (version hard): dragging an enemy of the refectory with the mouse leaves it fixed in "hard", and only in it;
//   - Node, with what was edited: the fixed one is in the base and in the 4 visits of "hard", with the same enemies in the room;
//   - viewer: moving the church's boss writes x, z in versions.hard.bosses; E turns it 15º;
//   - viewer: with a version, the plan (a door) is not dragged;
//   - viewer (version errand): moving a scriptorium loot fixes it in "errand";
//   - viewer: Undo takes away the last; "Write to the sheet" writes into a copy (not the real ones).
// Captures (without --seed-faults): C:/tmp/FG/shots/edit_version_hard.png, C:/tmp/FG/shots/edit_version_errand.png.
//   node test/edit-version.mjs [--seed-faults]
// --seed-faults: the fixed one in another version, the loot with the key misspelt, what is fixed in an open room,
// dragging without "Edit", the visits forged without what was edited, moving an enemy instead of the boss, the door
// with the version "—", the loot with the version "—", no Undo and writing into a sheet that is not there. Each check
// has to fail. Ends with PASS or FAIL.
import { createRequire } from "node:module";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet } from "../sheets.mjs";
import { applyVersion, versionFaults, forgeVersion } from "../versions.mjs";
import { applyToSheet } from "../sheet-text.mjs";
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
const original = readFileSync(SHEET, "utf8"), h0 = JSON.parse(original);
const vi = (id) => h0.versions.findIndex((v) => v.id === id);
const inRoom = (list, s) => list.filter((q) => q.room === s);
const near = (a, b, d = 0.06) => Math.hypot(a.x - b.x, a.z - b.z) < d;
const VISIT = 7; // any visit seed, for the Node parts

// ── Node: fixed enemy ──
{
  const ref = inRoom(forge(applyVersion(h0, "hard"), 1, { visit: VISIT }).enemies, "refectory");
  const h = structuredClone(h0), q = { x: 10, z: 26, heading: 90 };
  h.versions[vi(seedFaults ? "errand" : "hard")].rooms.refectory = { ...h.versions[vi(seedFaults ? "errand" : "hard")].rooms?.refectory, fixed_enemies: [q] };
  const ref2 = inRoom(forge(applyVersion(h, "hard"), 1, { visit: VISIT }).enemies, "refectory"), f = ref2.find((e) => /fixed_enemies\[0\]/.test(e.rule));
  ok(f && near(f, q) && f.heading === 90 && ref2.length === ref.length, `fixed enemy in hard: ${f ? `${f.x}, ${f.z}, heading ${f.heading}` : "it is not there"}; refectory with ${ref2.length} enemies (without the fixed one, ${ref.length})`);
}
// ── Node: fixed loot ──
{
  const a = forge(applyVersion(h0, "errand"), 1, { visit: VISIT });
  const h = structuredClone(h0), q = { x: 30, z: 21 };
  h.versions[vi("errand")].rooms.scriptorium[seedFaults ? "fixed_loots" : "fixed_loot"] = [q];
  const b = forge(applyVersion(h, "errand"), 1, { visit: VISIT }), sc = inRoom(b.loot, "scriptorium");
  const rest = (p) => JSON.stringify([p.enemies, p.loot.filter((x) => x.room !== "scriptorium")]);
  ok(sc.length === 3 && near(sc[0], q) && rest(a) === rest(b), `fixed loot in the scriptorium: ${sc.length} loots, the first at ${sc[0]?.x}, ${sc[0]?.z}; the rest ${rest(a) === rest(b) ? "the same" : "changed"}`);
}
// ── Node: what is fixed in a room that the version closes ──
{
  const v = structuredClone(h0.versions[vi("hard")]), s = seedFaults ? "refectory" : "infirmary";
  v.rooms[s] = { ...v.rooms[s], fixed_enemies: [{ x: 0, z: 0 }] };
  const f = versionFaults(h0, v);
  ok(f.some((t) => t.includes(`rooms.${s}`) && t.includes("closes")), `a fixed enemy in ${s} (closed in hard): ${f.join("; ") || "no faults"}`);
}

// ── browser, with a copy of the sheets ──
const copy = mkdtempSync(join(TMP, "forge_edit_version_"));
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
  const enemies = (s) => ev((x) => window.viewer.plan.enemies.map((e, i) => ({ ...e, i })).filter((e) => e.room === x), s);
  const changes = () => ev(() => window.viewer.edit.changes());
  const look = (x, y, z) => ev(([a, b, c]) => { const v = window.viewer; v.annotations(false); v.roofs(false); v.camera3d([a, b + 16, c + 3], [a, b, c]); }, [x, y, z]); // from high up, so no wall stands between the camera and what is dragged

  // version hard, visit 1; drag an enemy of the refectory 1.5 m east with the mouse (seeded: without "Edit")
  await ev(() => window.viewer.version("hard", 0));
  await ev((b) => window.viewer.edit.set(b), !seedFaults);
  const r0 = await enemies("refectory"), e0 = r0.find((e) => /fight/.test(e.rule) && e.x < 18);
  await look(e0.x, e0.y, e0.z);
  const [a, b] = await ev(([x, y, z]) => [window.viewer.toScreen([x, y + 1, z]), window.viewer.toScreen([x + 1.5, y + 1, z])], [e0.x, e0.y, e0.z]);
  const box = await page.locator("#view canvas").first().boundingBox();
  await page.mouse.move(box.x + a[0], box.y + a[1]); await page.mouse.down();
  for (let k = 1; k <= 10; k += 1) await page.mouse.move(box.x + a[0] + ((b[0] - a[0]) * k) / 10, box.y + a[1] + ((b[1] - a[1]) * k) / 10);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const r1 = await enemies("refectory"), f1 = r1.find((e) => /fixed_enemies\[0\]/.test(e.rule)), c1 = await changes();
  const route1 = c1[0]?.ops?.[0]?.route?.join(".");
  ok(f1 && f1.x - e0.x > 1 && Math.abs(f1.z - e0.z) < 0.3 && r1.length === r0.length && c1.length === 1 && route1 === `versions.${vi("hard")}.rooms.refectory.fixed_enemies`,
    `dragging an enemy of the refectory: from ${e0.x.toFixed(2)}, ${e0.z.toFixed(2)} to ${f1 ? `${f1.x}, ${f1.z}` : "-"}; ${r1.length} enemies (before ${r0.length}); ${c1[0]?.text ?? "no change"} → ${route1 ?? "-"}`);
  if (seedFaults) await ev(() => window.viewer.edit.set(true));
  if (!seedFaults) { mkdirSync(join(TMP, "shots"), { recursive: true }); await ev(() => window.viewer.select(null)); await page.screenshot({ path: join(TMP, "shots", "edit_version_hard.png") }); }

  // with what was edited, in Node: the fixed one in the base and the 4 visits of hard; the other versions as they were
  {
    const ops = c1.flatMap((c) => c.ops), h = applyToSheet(structuredClone(h0), seedFaults ? [] : ops), r = forgeVersion(h, "hard", 1);
    const plans = [r.plan, ...r.visits.map((x) => x.plan)], n = h0.fights?.enemies?.large ?? null;
    const good = plans.filter((p) => { const ref = inRoom(p.enemies, "refectory"), f = ref.find((e) => /fixed_enemies\[0\]/.test(e.rule)); return f && f1 && near(f, f1) && ref.length === r1.length; });
    const others = ["normal", "errand"].every((id) => JSON.stringify(h.versions[vi(id)]) === JSON.stringify(h0.versions[vi(id)]));
    ok(good.length === plans.length && others, `the fixed one in ${good.length} of ${plans.length} plans of hard (base and visits), with ${r1.length} enemies in the refectory${n ? ` (big fight: ${n})` : ""}; normal and errand ${others ? "untouched" : "TOUCHED"}`);
  }

  // the church's boss: 1.5 m east and E (seeded: an enemy of the refectory is moved instead of the boss)
  const j0 = (await enemies("church")).find((e) => e.boss);
  const mov = seedFaults ? (await enemies("refectory")).find((e) => /fight/.test(e.rule)) : j0;
  await ev(([i, x, z]) => window.viewer.edit.move("enemy", i, x, z), [mov.i, mov.x + 1.5, mov.z]);
  const j1 = (await enemies("church")).find((e) => e.boss);
  await ev((i) => window.viewer.select("enemy", i), j1.i);
  await page.keyboard.press("KeyE"); await page.waitForTimeout(200);
  const j2 = (await enemies("church")).find((e) => e.boss), cj = (await changes()).slice(-2).flatMap((c) => c.ops).map((o) => o.route.join("."));
  const rj = `versions.${vi("hard")}.bosses.0`;
  ok(Math.abs(j1.x - j0.x - 1.5) < 0.06 && ((j2.heading - j1.heading + 360) % 360) === 15 && [`${rj}.x`, `${rj}.z`, `${rj}.heading`].every((x) => cj.includes(x)),
    `the boss: x ${j0.x.toFixed(2)} → ${j1.x.toFixed(2)}, heading ${j1.heading} → ${j2.heading}; ${cj.join(", ")}`);

  // with a version, the plan is not dragged (seeded: with "—")
  if (seedFaults) await ev(() => window.viewer.version(null));
  const ep = await ev(() => window.viewer.edit.editable("door", "door_2"));
  ok(ep === null, `the door doors[2] with the version ${seedFaults ? "\"—\"" : "hard"}: ${ep ? "it is dragged" : "it is not dragged"}`);

  // version errand: a scriptorium loot 1 m towards the room's centre (seeded: with "—", it cannot be)
  await ev((s) => window.viewer.version(s ? null : "errand", s ? null : 0), seedFaults);
  const b0 = await ev(() => window.viewer.plan.loot.map((x, i) => ({ ...x, i })).filter((x) => x.room === "scriptorium"));
  // (with "—" the scriptorium may have no loot: then it is tried with that of another room)
  const bm = b0[0] ?? { ...(await ev(() => window.viewer.plan.loot[0])), i: 0 }, sc = await ev((id) => window.viewer.plan.rooms.find((s) => s.id === id).box, bm.room), dx = Math.sign((sc[0] + sc[2]) / 2 - bm.x);
  await ev(([i, x, z]) => window.viewer.edit.move("loot", i, x, z), [bm.i, bm.x + dx, bm.z]);
  const b1 = await ev(() => window.viewer.plan.loot.filter((x) => x.room === "scriptorium")), cb = (await changes()).at(-1);
  const fb = b1.find((x) => /fixed_loot\[0\]/.test(x.rule));
  ok(fb && Math.abs(fb.x - (bm.x + dx)) < 0.06 && b1.length === b0.length && cb?.ops?.[0]?.route?.join(".") === `versions.${vi("errand")}.rooms.scriptorium.fixed_loot`,
    `scriptorium loot in errand: ${fb ? `fixed at ${fb.x}, ${fb.z}` : "not fixed"}; ${b1.length} loots (before ${b0.length}); ${cb?.text ?? "-"}`);
  if (!seedFaults) { await look(bm.x + dx, bm.y, bm.z); await ev(() => window.viewer.select(null)); await page.screenshot({ path: join(TMP, "shots", "edit_version_errand.png") }); }

  // Undo: the loot is the seed's again (seeded: not undone)
  const n0 = (await changes()).length;
  if (!seedFaults) { await ev(() => window.viewer.edit.set(true)); await page.click("#b-undo"); }
  await page.waitForTimeout(300);
  const d1 = await ev(() => ({ n: window.viewer.edit.changes().length, fixed: window.viewer.plan.loot.filter((x) => /fixed_loot/.test(x.rule)).length }));
  ok(d1.n === n0 - 1 && d1.fixed === 0, `Undo: ${n0} → ${d1.n} changes; fixed loots: ${d1.fixed}`);

  // write into the copy (seeded: into a sheet that is not there)
  const ops2 = (await changes()).flatMap((c) => c.ops);
  const r = await ev(() => window.viewer.edit.write());
  const written = seedFaults ? original : readFileSync(join(copy, "monastery.json"), "utf8"), he = JSON.parse(written);
  const onlyVersions = JSON.stringify({ ...he, versions: null }) === JSON.stringify({ ...h0, versions: null });
  ok(r.ok && onlyVersions && JSON.stringify(he) === JSON.stringify(applyToSheet(structuredClone(h0), ops2)),
    `"Write to the sheet": ${r.ok ? `${r.changes} changes, ${onlyVersions ? "only in \"versions\"" : "OUTSIDE \"versions\""}` : `no (${r.motif})`}`);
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
