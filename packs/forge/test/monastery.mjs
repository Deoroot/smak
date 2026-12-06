// Test of the monastery's extension (2026-12-03; packs/forge/sheets/monastery.json): three-storey lookout tower, inn
// with hideout, forge, cellar, chapel with ante-chapel, library (upper), cemetery, ossuary and catacombs. Node only
// (the viewer is tested elsewhere).
//   - the monastery passes all the checks;
//   - each new room on its storey: the tower at 0 / 4.2 / 8.4, the library over the chapel, cellar and catacombs at -4;
//   - the walk reaches the top of the tower (by the trapdoors), the cellar, the catacombs and the library;
//   - the hideout is reached only by the secret door;
//   - cellar and catacombs, covered by the earth (the plain goes on over them: surroundings.mjs, underground);
//   - the main path is the old one and no new room is on it or in a loop;
//   - all the versions pass (the hard one closes the infirmary's whole wing);
//   - the loose props do not leave their room in a bad state (forge.mjs, watching the room): with the infirmary and the
//     path over-filled (7 loose beds, 6 carts), 10 seeds without faults of use, clear passage or covered figures.
//   node test/monastery.mjs [--seed-faults]
// --seed-faults: each check with its sheet spoiled (the library at 5.2 m, the viewpoint at 9 m, the hideout's door
// open, the catacombs with the ceiling at ground level, the library on the path, the hard one without closing the
// wing, the loose props not looking at the room: forge(..., { watch: false })). Each one has to fail. Ends with PASS or FAIL.
import { forge, loadSheet } from "../sheets.mjs";
import { check } from "../checks.mjs";
import { walk } from "../walk.mjs";
import { forgeVersions } from "../versions.mjs";

const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  const good = seedFaults ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults ? `(seeded, it has to fail) ${text}` : text}`);
};
const fixed = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };

const NEW = ["watch_tower", "watch_mid", "watch_high", "guesthouse", "hideout_guesthouse", "forge", "cellar_descent", "cellar",
  "chapel", "antechapel", "library", "cemetery", "ossuary", "catacombs"];
const PATH = ["path", "gatehouse", "gatehouse_court", "cloister", "chapter_house", "day_stair", "scriptorium", "upper_gallery",
  "landing", "dormitory", "night_stair", "church", "cloister"];
const sheet = () => loadSheet("monastery");
const room = (h, id) => h.rooms.find((s) => s.id === id);
const result = (plan, id) => check(plan).find((r) => r.id === id);

const plan = forge(sheet(), 1);
const bad = check(plan).filter((r) => !r.ok);
fixed(bad.length === 0, `the monastery passes all the checks${bad.length ? ` (not: ${bad.map((r) => `${r.id}: ${r.faults[0]?.text ?? r.faults[0]}`).join("; ")})` : ""}`);
fixed(NEW.every((id) => plan.rooms.some((s) => s.id === id)), `the ${NEW.length} new rooms are there`);

// storeys (seeded: the library 0.7 m higher, it no longer rests on the chapel)
const hp = sheet();
if (seedFaults) room(hp, "library").y0 = 5.2;
const pp = forge(hp, 1), y0 = (id) => pp.rooms.find((s) => s.id === id).y0;
const chapel = pp.rooms.find((s) => s.id === "chapel"), gap = y0("library") - (chapel.y0 + chapel.height);
ok(y0("watch_tower") === 0 && y0("watch_mid") === 4.2 && y0("watch_high") === 8.4 && gap >= 0 && gap <= 0.3 && y0("cellar") === -4 && y0("catacombs") === -4,
  `each room on its storey: tower ${y0("watch_tower")} / ${y0("watch_mid")} / ${y0("watch_high")}, library ${gap.toFixed(2)} m over the chapel, cellar ${y0("cellar")}, catacombs ${y0("catacombs")}`);

// the walk (seeded: the viewpoint 0.6 m higher: the trapdoor no longer fits)
const hw = sheet();
if (seedFaults) room(hw, "watch_high").y0 = 9;
const w = walk(forge(hw, 1)), reaches = ["watch_high", "cellar", "catacombs", "library", "hideout_guesthouse"];
ok(reaches.every((id) => w.reached.has(id)), `the walk reaches: ${reaches.map((id) => `${id} ${w.reached.has(id) ? "yes" : "no"}`).join(", ")}`);

// the hideout, only by the secret door (seeded: its door, open)
const hs = sheet();
if (seedFaults) hs.doors.find((p) => p.b === "hideout_guesthouse").type = "open";
const ps = forge(hs, 1), PASS = new Set(["open", "arch", "broken", "trapdoor", "barred", "secret"]);
const reached = (withSecrets) => {
  const seen = new Set(["path"]), queue = ["path"];
  while (queue.length) {
    const a = queue.shift();
    for (const p of ps.doors) {
      if (!PASS.has(p.type) || (!withSecrets && p.type === "secret")) continue;
      const b = p.a === a ? p.b : p.b === a ? p.a : null;
      if (b && !seen.has(b)) { seen.add(b); queue.push(b); }
    }
  }
  return seen;
};
ok(!reached(false).has("hideout_guesthouse") && reached(true).has("hideout_guesthouse") && result(ps, "secrets").ok,
  `the hideout is reached only by the secret door (${ps.doors.find((p) => p.b === "hideout_guesthouse").type})`);

// underground (seeded: the catacombs with the ceiling at ground level)
const hb = sheet();
if (seedFaults) room(hb, "catacombs").height = 4;
const cover = result(forge(hb, 1), "roofing");
ok(cover.ok, `cellar and catacombs, covered by the earth${cover.ok ? "" : `: ${cover.faults[0]}`}`);

// the main path, the old one (seeded: the library put on the path)
const hc = sheet();
if (seedFaults) hc.path.splice(7, 0, "library");
const inLoop = NEW.filter((id) => (hc.loops ?? []).some((l) => l.includes(id)) || hc.path.includes(id));
ok(JSON.stringify(hc.path) === JSON.stringify(PATH) && inLoop.length === 0, `the path is the old one and the new rooms are branches${inLoop.length ? ` (not: ${inLoop.join(", ")})` : ""}`);

// versions (seeded: the hard one sinks the passage without closing the infirmary's wing)
const hv = sheet();
if (seedFaults) { const d = hv.versions.find((v) => v.id === "hard"); d.rooms = { passage: d.rooms.passage, infirmary: d.rooms.infirmary, refectory: d.rooms.refectory }; }
const rv = forgeVersions(hv, 1);
const hard = rv.versions.find((v) => v.id === "hard");
ok(rv.ok, `all the versions pass (${rv.versions.map((v) => `${v.id} ${v.results.every((r) => r.ok) && v.visits.every((x) => x.results.every((r) => r.ok)) ? "yes" : "no"}`).join(", ")}${hard?.retry?.common?.length ? `; hard: ${hard.retry.common.join(", ")}` : ""})`);

// the loose props (seeded: not looking at how they leave the room, as before)
const full = [];
for (let s = 1; s <= 10; s += 1) {
  const h = sheet();
  room(h, "infirmary").props.find((g) => g.gen === "scattered").n = 7;
  room(h, "path").props.find((g) => g.gen === "scattered").n = 6;
  const r = check(forge(h, s, { watch: !seedFaults })).filter((x) => !x.ok && ["use", "clear_passage", "figures"].includes(x.id));
  if (r.length) full.push(`seed ${s}: ${r.map((x) => x.id).join(", ")}`);
}
ok(full.length === 0, `with the infirmary and the path over-filled, the loose props do not cover passage, use or figures${full.length ? ` (not: ${full.join("; ")})` : ""}`);

console.log(faults ? `FAIL: ${faults} checks failed` : seedFaults ? "PASS: every seeded fault is seen" : "PASS: the monastery's extension holds");
process.exit(faults ? 1 : 0);
