// Test of what the forge's format can do since 2026-12-03, in the sampler (packs/forge/sheets/sampler.json): secret
// door, trapdoor between stacked rooms (loft, three-storey lookout), rooms underground (cellar at y0 -4 with its way
// down).
// In Node:
//   - the sampler passes all the checks;
//   - secrets: no exit or room of the path asks for a secret door; the cellar's leads to the hideout;
//   - the trapdoor house-loft is in the loft's floor, and the walk climbs by the ladders to the loft and to the top of the lookout;
//   - the underground cellar is covered (roofing) without a roof;
//   - with surroundings, the terrain is cut over the way down (terrainHoles) and not over the cellar;
//   - a version cannot change a trapdoor but can make a door secret.
// Not ported from the original: its browser part (the viewer's "Storey" selector, the trapdoor drawn, walking through
// the secret door, the glb export's extras), because it needs the viewer and a browser.
//   node test/format.mjs [--seed-faults]
// --seed-faults: in Node, each check with its sheet spoiled (the tower's door secret, the loft 0.6 m from the
// house's ceiling, the cellar with its ceiling at ground level, the terrain below the way down). Each check has to
// fail. Ends with PASS or FAIL.
import { forge, loadSheet } from "../sheets.mjs";
import { check } from "../checks.mjs";
import { walk } from "../walk.mjs";
import { terrainHoles } from "../surroundings.mjs";
import { versionFaults } from "../versions.mjs";

const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  const good = seedFaults ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults ? `(seeded, it has to fail) ${text}` : text}`);
};
const fixed = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };

const sheet = () => loadSheet("sampler");
const door = (h, a, b) => h.doors.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
const result = (plan, id) => check(plan).find((r) => r.id === id);

// ── Node ──
const plan = forge(sheet(), 1);
const bad = check(plan).filter((r) => !r.ok);
fixed(bad.length === 0, `the sampler passes all the checks${bad.length ? ` (not: ${bad.map((r) => `${r.id}: ${r.faults[0]?.text ?? r.faults[0]}`).join("; ")})` : ""}`);

// secrets (seeded: the door from the square to the tower, which is the path, made secret)
const hs = sheet();
if (seedFaults) door(hs, "square", "tower").type = "secret";
const sec = result(forge(hs, 1), "secrets");
const toHideout = plan.doors.find((p) => p.b === "hideout");
ok(sec.ok && toHideout?.type === "secret", `secrets: the path and the exits without a secret door (${sec.faults[0] ?? "good"}); the cellar leads to the hideout by a secret one`);

// trapdoors and ladders (seeded: the loft 0.6 m above the house's ceiling)
const ht = sheet();
if (seedFaults) ht.rooms.find((s) => s.id === "attic").y0 = 4.6;
const pt = forge(ht, 1), tr = pt.doors.find((p) => p.a === "house" && p.b === "attic"), w = walk(pt);
ok(!tr.error && tr.axis === "y" && tr.y === 4.2 && tr.fromY === 0 && tr.x > 0 && tr.x < 10 && tr.z > 6 && tr.z < 16,
  `the trapdoor house–loft is in the loft's floor (axis ${tr.axis}, y ${tr.y}, at ${tr.x?.toFixed(1)}, ${tr.z?.toFixed(1)}${tr.error ? `; ${tr.error}` : ""})`);
ok(["attic", "watchtower_mid", "watchtower_high"].every((id) => w.reached.has(id)), `the walk climbs by the ladders: ${["attic", "watchtower_mid", "watchtower_high"].map((id) => `${id} ${w.reached.has(id) ? "yes" : "no"}`).join(", ")}`);

// underground (seeded: the cellar with its ceiling at ground level)
const hb = sheet();
if (seedFaults) hb.rooms.find((s) => s.id === "cellar").height = 4;
const cover = result(forge(hb, 1), "roofing");
ok(cover.ok, `the cellar (y0 -4) is covered by the earth without a roof${cover.ok ? "" : `: ${cover.faults[0]}`}`);

// the terrain is cut over the way down (seeded: the terrain below the way down)
const he = sheet();
he.surroundings = { seed: 1, margin: 20, level: seedFaults ? -5 : -0.1, forest: { density: 0 } };
const holes = terrainHoles(forge(he, 1)), inside = (x, z) => holes.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);
ok(inside(11.2, 15) && !inside(9, 23), `the terrain is cut over the way down and not over the cellar (${holes.length} holes)`);

// versions: the trapdoor is floor plan; a door can become secret
const withV = (doors) => versionFaults(sheet(), { id: "v", doors });
fixed(withV({ "house-attic": "open" }).some((t) => /trapdoor/.test(t)) && withV({ "square-house": "secret" }).length === 0, "a version does not change a trapdoor and does make a door secret");

console.log(faults ? `FAIL: ${faults} checks failed` : seedFaults ? "PASS: every seeded fault is seen" : "PASS: the sampler's format (secret door, trapdoors, underground rooms) holds");
process.exit(faults ? 1 : 0);
