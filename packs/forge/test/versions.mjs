// Test of a place's versions (packs/forge/versions.mjs) with the monastery and its provisional versions:
//   - "normal" with seed 1 has the masonry and the doors of the usual forge;
//   - "hard": the sunken door is not crossed, its closed rooms are not entered, the boss is in the church in each visit;
//   - the shape pieces are the same in all the versions (the masonry does not change);
//   - the visits of a version have the same props and different enemies;
//   - a version that bricks up the entrance's only door passes with no seed (the sheet is at fault);
//   - faults of the sheet without forging: a door that does not exist, a room changed in its floor plan, an entrance
//     that is not in "entrances", a boss in the entrance room;
//   - the same request gives the same.
//   node test/versions.mjs [--seed-faults]
// --seed-faults: each check with its fault put in (the "hard" door not sunken, the bad version with the door open,
// names that do exist, no boss, pieces and visits forged without fixing their seed): all of them have to fail.
// Ends with PASS or FAIL.
import { loadSheet } from "../sheets.mjs";
import { forge, passageGraph } from "../forge.mjs";
import { check } from "../checks.mjs";
import { applyVersion, versionFaults, forgeVersion, forgeVersions, versionList } from "../versions.mjs";

const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  const good = seedFaults ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults ? `(seeded, it has to fail) ${text}` : text}`);
};
const fixed = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };
const sheet = () => loadSheet("monastery");
const VISITS = 3;

// 0) the sheet has the versions the test uses
const ids = versionList(sheet()).map((v) => v.id);
fixed(["normal", "hard", "errand"].every((x) => ids.includes(x)), `versions of the monastery: ${ids.join(", ")}`);

// 1) "normal" with seed 1 is the usual forge (the floor plan, the props, the enemies)
const all = forgeVersions(sheet(), 1, { visits: VISITS });
fixed(all.ok, `all the versions pass${all.faults.length ? `: ${all.faults.join("; ")}` : ""}`);
const normal = all.versions.find((v) => v.id === "normal");
const usual = forge(sheet(), 1);
const piecesOf = (p) => JSON.stringify(p.pieces);
fixed(normal.retry.used === 1 && piecesOf(normal.plan) === piecesOf(usual) && JSON.stringify(normal.plan.doors) === JSON.stringify(usual.doors), "\"normal\" with seed 1 has the usual masonry and doors");

// 2) "hard": the sunken door is not crossed, the closed rooms, the boss in each visit
const hHard = sheet();
if (seedFaults) delete hHard.versions.find((v) => v.id === "hard").doors;
const hard = forgeVersion(hHard, "hard", 1, { visits: VISITS });
const hardDoor = hard.plan.doors.find((p) => [p.a, p.b].sort().join() === "cloister,passage");
const g = passageGraph(hard.plan);
ok(hardDoor.type === "collapsed" && !g.get("cloister").some((x) => x.a === "passage"), `"hard": the door cloister–passage is ${hardDoor.type} and ${g.get("cloister").some((x) => x.a === "passage") ? "is crossed" : "is not crossed"}`);
const hBoss = sheet();
if (seedFaults) delete hBoss.versions.find((v) => v.id === "hard").bosses;
const withBoss = seedFaults ? forgeVersion(hBoss, "hard", 1, { visits: VISITS }) : hard;
ok(withBoss.visits.every((x) => x.plan.enemies.filter((e) => e.boss).length === 1 && x.plan.enemies.find((e) => e.boss)?.room === "church"), "\"hard\": a boss in the church in each visit");
fixed(hard.plan.rooms.filter((s) => s.closed).map((s) => s.id).sort().join() === "antechapel,catacombs,cemetery,chapel,crypt,infirmary,ossuary,passage", `"hard": closed rooms ${hard.plan.rooms.filter((s) => s.closed).map((s) => s.id).join(", ")}`);

// 3) the masonry is the same in all the versions; the visits change enemies, not props
const pieces = (p) => JSON.stringify(p.pieces.map(({ rule: _r, ...q }) => q));
const commission = all.versions.find((v) => v.id === "errand");
const looseCommission = seedFaults ? forge(applyVersion(sheet(), "errand"), commission.plan.seed) : commission.plan; // without fixing the pieces
fixed(commission.plan.seed !== 1, `"errand" has its own seed (${commission.plan.seed}), not the requested one`);
ok(pieces(looseCommission) === pieces(normal.plan), "the shape pieces of \"errand\" are those of \"normal\"");
const props = (p) => JSON.stringify(p.props);
const visits = seedFaults ? [1, 2].map((s) => forge(applyVersion(sheet(), "hard"), s)) : hard.visits.map((x) => x.plan);
ok(visits.every((p) => props(p) === props(hard.plan)), "the visits of \"hard\" have the version's props");
const enemies = new Set(hard.visits.map((x) => JSON.stringify(x.plan.enemies.map((e) => [e.x, e.z]))));
fixed(enemies.size === hard.visits.length, `the visits of "hard" have different enemies (${enemies.size} of ${hard.visits.length})`);

// 4) a version that bricks up the entrance's only door: no seed passes
const hBad = sheet();
hBad.versions.push({ id: "bad_one", doors: { "path-gatehouse": seedFaults ? "open" : "walled_up" } });
const bad = forgeVersion(hBad, "bad_one", 1, { visits: 1, attempts: 3 });
ok(!bad.ok && bad.retry.fromSheet && bad.retry.common.includes("reach"), `bricking up path–gatehouse: ${bad.ok ? "passes" : `does not pass (${bad.retry.common.join(", ")})`}`);

// 5) faults of the sheet without forging
const h5 = sheet();
const f1 = versionFaults(h5, { id: "x", doors: { [seedFaults ? "cloister-passage" : "cloister-kitchen"]: "walled_up" } });
ok(f1.some((t) => t.includes("cloister-kitchen")), `door that does not exist: ${f1.join("; ") || "nothing"}`);
const f2 = versionFaults(h5, { id: "x", rooms: { refectory: seedFaults ? { loot: 1 } : { box: [0, 0, 1, 1] } } });
ok(f2.some((t) => t.includes("floor plan")), `floor plan touched: ${f2.join("; ") || "nothing"}`);
const f3 = versionFaults(h5, { id: "x", entrance: seedFaults ? "path" : "crypt" });
ok(f3.some((t) => t.includes("entrances")), `entrance outside "entrances": ${f3.join("; ") || "nothing"}`);
const hJ = sheet();
hJ.versions.push({ id: "j", bosses: [{ room: seedFaults ? "chapter_house" : "path" }] });
const bossOutside = check(forge(applyVersion(hJ, "j"), 1)).find((r) => r.id === "bosses");
ok(!bossOutside.ok, `boss in the entrance room: ${bossOutside.faults.join("; ") || "passes"}`);
let error = "";
try { applyVersion(sheet(), "does_not_exist"); } catch (e) { error = e.message; }
fixed(error.includes("there is no version"), `version that does not exist: ${error}`);

// 6) the same request gives the same
const again = forgeVersion(hHard, "hard", 1, { visits: VISITS });
fixed(JSON.stringify(again.visits.map((x) => x.plan)) === JSON.stringify(hard.visits.map((x) => x.plan)), "\"hard\" twice gives the same");

console.log(faults ? `FAIL: ${faults} checks failed` : seedFaults ? "PASS: every seeded fault is seen" : "PASS: the place's versions hold");
process.exit(faults ? 1 : 0);
