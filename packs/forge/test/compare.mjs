// Test of the sheet against its map (packs/forge/compare.mjs), on the GoldSrc test sheet:
//   - the export as it is (the .map, in memory) agrees with the sheet: no fault;
//   - the export broken on purpose, one thing at a time, and each break said: the stair's door walled shut (the door
//     does not pass, the loft is not reached), the loft lifted 24 units (its floor higher, its door's sill off, the loft
//     not reached), a monster taken out (missing), a light moved 40 units (moved), a monster put in a wall (in solid);
//   - with VHLT (VHLT_DIR, or --vhlt <folder>) and the game's folders (--game <mod> --game <valve>: the .wad files the
//     sheet's textures are in): the map compiled, the .bsp agreeing, and a map with a hole in its sky box compiled and
//     said to leak. Without them that part is said and passed over.
//   node packs/forge/test/compare.mjs [--vhlt <folder>] [--game <folder> ...]        ends with PASS or FAIL
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forge, loadSheet } from "../sheets.mjs";
import { planToMap } from "../export-map.mjs";
import { compare, readPlace } from "../compare.mjs";
import { writeMap, readMap, box, shapeOf } from "../../../make/maps/source.mjs";
import { compileMap, findCompilers } from "../../../make/maps/compile.mjs";

let faults = 0;
const ok = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };
const plan = forge(loadSheet("goldsrc-test"), 1), U = (m) => Math.round(m * plan.profile.scale);
/** The export, written and read back as the compiler would read it. */
const exported = () => readMap(writeMap(planToMap(plan, {}).map));
const said = (r, re) => r.faults.some((f) => re.test(f));
const points = (b) => b.faces.flatMap((f) => f.points), extent = (b) => shapeOf(b); // a face's three points are not its corners

// 1) as exported
const good = compare(plan, exported());
ok(good.ok, `the export agrees with the sheet${good.ok ? "" : `: ${good.faults.join(" / ")}`}`);

// 2) the stair's door to the loft walled shut: a brush in its gap
{
  const map = exported(), d = plan.doors[1], x = U(d.x), y = -U(d.z), z = U(d.y), w = U(d.width) / 2;
  map.brushes.push(box([x - 8, y - w, z], [x + 8, y + w, z + U(d.height)], "mr_ashlar"));
  const r = compare(plan, map);
  ok(said(r, /doors\[1\].*does not pass/), "a walled door: it does not pass");
  ok(said(r, /rooms\.loft: not reached/), "a walled door: the loft is not reached");
}
// 3) the loft lifted 24 units: every world brush east of the stair (its floor, walls and ceiling)
{
  const map = exported(), east = U(plan.rooms.find((s) => s.id === "loft").box[0]) - 8;
  for (const b of map.brushes) if (extent(b).min[0] >= east && extent(b).max[0] < 2000) for (const p of points(b)) p[2] += 24;
  const r = compare(plan, map);
  ok(said(r, /rooms\.loft: its floor is 24 units higher/), `a lifted room: its floor 24 higher (${r.faults.filter((f) => f.includes("loft")).join(" / ")})`);
  ok(said(r, /rooms\.loft: not reached/), "a lifted room: the loft is not reached over a step of 24");
}
// 4) entities: a monster taken out, a light moved 40 units, a monster put in the loft's east wall
{
  const map = exported(), monsters = map.entities.filter((e) => e.msscript_monster);
  map.entities.splice(map.entities.indexOf(monsters[0]), 1);
  const light = map.entities.find((e) => e.classname === "light"), o = light.origin.split(" ").map(Number);
  light.origin = `${o[0] + 40} ${o[1]} ${o[2]}`;
  const r = compare(plan, map);
  ok(said(r, /info_target at .*missing from the map/), "a monster taken out: missing");
  ok(said(r, /^light at .*moved 40 units/), "a light moved: moved 40 units");
  const walled = exported(), m = walled.entities.find((e) => e.msscript_monster), mo = m.origin.split(" ").map(Number);
  m.origin = `${U(plan.rooms.find((s) => s.id === "loft").box[2])} ${mo[1]} ${mo[2]}`;
  const r2 = compare(plan, walled);
  ok(said(r2, /msscript|info_target.*(stands in solid|does not fit)/) || said(r2, /stands in solid/), `a monster in a wall: in solid (${r2.faults.slice(0, 3).join(" / ")})`);
}

// 4b) a mod's trigger box (a class the kit does not know, made of the trigger texture) over the hall stops nothing;
//     the same box made of stone is the hall filled
{
  const hall = plan.rooms.find((s) => s.id === "hall"), [x0, z0, x1, z1] = hall.box.map(U), h = U(hall.height);
  const boxed = (texture) => { const map = exported(); map.entities.push({ classname: "func_mod_zone", brushes: [box([x0 + 16, -z1 + 16, 1], [x1 - 16, -z0 - 16, h - 1], texture)] }); return compare(plan, map); };
  ok(boxed("aaatrigger").ok, "a mod's trigger box over the hall: no fault");
  ok(said(boxed("mr_ashlar"), /rooms\.hall: (missing|.*solid)/), "the same box in stone: the hall filled");
}

// 5) compiled, with VHLT: the .bsp agrees; a hole in the sky box leaks
const at = process.argv.indexOf("--vhlt"), vhlt = at >= 0 ? process.argv[at + 1] : undefined, wads = {};
for (const [i, a] of process.argv.entries()) if (a === "--game") for (const w of readdirSync(process.argv[i + 1]).filter((f) => /\.wad$/i.test(f))) wads[w.toLowerCase()] ??= join(process.argv[i + 1], w).replace(/\\/g, "/");
const compilers = findCompilers({ folder: vhlt }).found && Object.keys(wads).length;
if (!compilers) console.log("  (no VHLT or no --game folders: VHLT_DIR or --vhlt <folder>, and --game <mod> --game <valve>; the compiled part is passed over)");
else {
  const dir = mkdtempSync(join(tmpdir(), "forge-compare-"));
  try {
    const withWads = () => planToMap(plan, { wads }), compiled = (name, made) => { const f = join(dir, `${name}.map`); writeFileSync(f, writeMap(made.map)); return compileMap(f, { compilers: { folder: vhlt }, wads: made.wads.map((n) => wads[n]), fast: true, light: false, threads: 2 }).bsp; };
    const bsp = compiled("good", withWads());
    const r = bsp ? compare(plan, readPlace(bsp), { file: bsp }) : null;
    ok(r?.ok, `compiled, the .bsp agrees${r && !r.ok ? `: ${r.faults.join(" / ")}` : ""}`);
    const holed = withWads(), top = Math.max(...holed.map.brushes.map((b) => extent(b).max[2]));
    // the sky box's lid and the hall's ceiling taken away: the hall is open to the void (its own walls sealed it alone)
    const hall = U(plan.rooms.find((s) => s.id === "hall").height);
    holed.map.brushes = holed.map.brushes.filter((b) => { const { min, max } = extent(b); return !(min[2] >= top - 16 || (min[2] === hall && max[0] <= U(plan.rooms.find((s) => s.id === "hall").box[2]) + 8)); });
    const leaked = compiled("holed", holed);
    const r2 = leaked ? compare(plan, readPlace(leaked), { file: leaked }) : null;
    ok(!leaked || said(r2, /leaked/), `a hole in the sky box: ${leaked ? (said(r2, /leaked/) ? "the leak is said" : "no leak said") : "the compiler wrote no .bsp (a leak stops it)"}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

console.log(faults ? `FAIL: ${faults} checks failed` : "PASS: compare.mjs agrees with the export and finds each break");
process.exit(faults ? 1 : 0);
