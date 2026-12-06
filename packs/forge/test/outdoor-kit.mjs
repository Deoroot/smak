// Test of what the forge compiles for GoldSrc since FG3 (docs/FORGE.md, "What a place is made of"): each part against
// its own case and a case broken on purpose.
//   - compare on the GoldSrc test sheet: the stair's treads between the walls' faces and the walk's floor ending at the
//     walls' faces leave no door note and no room's edge note (the stair's risers aside); without either, the notes return;
//   - texture fitting (fit.mjs): whole tiles over every wall from the room's corner and the tile's foot on the floor, a
//     band one tile high, a crate's face one picture; slanted faces aligned to the face; without the sizes, world-aligned;
//   - outdoor (shapes-outdoor.mjs): the ground under its slope limit and stood on exactly, the cliffs' slabs clear of the
//     doors, sky over their lowest crest and over a building against the yard, boulders out of the lane (and in it when
//     the lane is 0), the `slope` check failing a ground too steep;
//   - the prop kit (kit.mjs): every type built, nothing in a doorway, the catwalk's deck walked up to by its stair, the
//     showcase (sheets/outpost-yard.json) passing every check;
//   - light (lighting.mjs): the fill's fixtures in an unlit room, along a tunnel's walls, a mood's colour, `lit: false`;
//     the path darker without the fill;
//   - water: a func_water of a "!" texture, said when there is none; static models: clip "auto" from the model's box and
//     a model placed by a wall; the bin's `compare` command.
//   node packs/forge/test/outdoor-kit.mjs          ends with PASS or FAIL
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet } from "../sheets.mjs";
import { check } from "../checks.mjs";
import { planToMap } from "../export-map.mjs";
import { compare } from "../compare.mjs";
import { walk } from "../walk.mjs";
import { wallFit, boxFit, floorFit } from "../fit.mjs";
import { laneOf, inLane, byDoor, groundAt } from "../shapes-outdoor.mjs";
import { measureDarkness } from "../lights.mjs";
import { MOODS } from "../lighting.mjs";
import { writeMap, readMap, shapeOf } from "../../../make/maps/source.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
let faults = 0;
const onTile = (v, n) => Math.abs(v / n - Math.round(v / n)) * n < 1e-4;
const ok = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };
const failing = (plan) => check(plan).filter((c) => !c.ok).map((c) => c.id);
const roundTrip = (plan, options = {}) => readMap(writeMap(planToMap(plan, options).map));

// ── 1) compare on the GoldSrc test sheet ──
{
  const plan = forge(loadSheet("goldsrc-test"), 1), r = compare(plan, roundTrip(plan));
  ok(r.ok && !r.notes.some((n) => /doors\[/.test(n)), `the stair's door: no note of its sill or height (${r.notes.filter((n) => /doors/.test(n)).join(" / ") || "none"})`);
  ok(!r.notes.some((n) => /rooms\.(hall|loft):.*differ/.test(n)), `the hall and the loft: no edge note (${r.notes.filter((n) => /differ/.test(n)).length} notes of edges, the stair's risers)`);
  // broken: the treads from the walls' middles again, and the walk's floor to the box's edge again
  const s = loadSheet("goldsrc-test"); s.rooms[1].climb.inset = 0;
  const old = forge(s, 1), r2 = compare(old, roundTrip(old));
  ok(r2.notes.some((n) => /doors\[0\].*sill is at 16/.test(n)), "treads from the walls' middles: the sill of 16 is said again");
  const wide = forge(loadSheet("goldsrc-test"), 1); wide.profile = { ...wide.profile, wall: 0 };
  const r3 = compare(wide, roundTrip(wide));
  ok(r3.notes.some((n) => /rooms\.\w+:.*differ.*box's edge/.test(n)), "the walk's floor to the box's edge: an edge note again");
}

// ── 2) texture fitting ──
{
  const t = { name: "crete28", scale: 1 };
  const w = wallFit(t, [128, 128], { a0: 8, a1: 504, z0: 0, z1: 192 }); // 496 long: 4 tiles of 124
  ok(Math.abs(496 / (128 * w.scale[0]) - 4) < 1e-9 && w.scale[0] === w.scale[1], `a wall of 496: 4 whole tiles, the same scale both ways (${w.scale.join(", ")})`);
  ok(onTile(8 / w.scale[0] + w.offset[0], 128) && onTile(w.offset[1], 128), `the tile's edge at the corner and its foot on the floor (${w.offset.join(", ")})`);
  const band = wallFit({ name: "beam1c", scale: 1 }, [128, 128], { a0: 0, a1: 500, z0: 0, z1: 32, band: true });
  ok(Math.abs(band.scale[1] - 32 / 128) < 1e-9, `a band of 32 holds one tile high (${band.scale[1]})`);
  const crate = boxFit({ name: "xcrate5b" }, [96, 96], [0, 0, 0], [48, 48, 48], { whole: true });
  ok(crate.south.scale.every((v) => v === 0.5) && crate.top.scale.every((v) => v === 0.5), "a crate of 48: one picture of 96 on each face");
  ok(floorFit(t, [256, 256], { x0: 8, x1: 504, y0: -376, y1: -8 }).scale.every((v) => Math.abs(v - 496 / 512) < 0.3), "a floor: whole tiles near the table's scale");
  // the export with the sizes: every face of the hall's walls looking into it holds whole tiles from its corner
  const plan = forge(loadSheet("goldsrc-test"), 1), sizes = { mr_ashlar: [128, 128], mr_stone: [128, 128], wood4a: [256, 256], clip: [16, 16], sky: [16, 16] };
  const fitted = planToMap(plan, { sizes }).map, plain = planToMap(plan, {}).map;
  const hallFaces = (m) => m.brushes.flatMap((b) => b.faces).filter((f) => f.texture === "mr_ashlar" && f.u[0] === 1 && f.scale[0] !== 0);
  const whole = (f) => { const tiles = 496 / (128 * f.scale[0]); return Math.abs(tiles - Math.round(tiles)) < 1e-6 && onTile(8 / f.scale[0] + f.u[3], 128); };
  ok(hallFaces(fitted).some(whole), "exported with the sizes: the hall's walls hold whole tiles from its corner");
  ok(!hallFaces(plain).some(whole), "exported without them: world-aligned, not whole (the broken case)");
  // a slanted face (a boulder's) is aligned to the face: its u and v lie in it
  const rocky = loadSheet("goldsrc-test"); rocky.rooms[0].shapes = [{ shape: "rocks", sides: ["n"], depth: 48, spacing: 96, reach: 0.5 }];
  const rock = planToMap(forge(rocky, 1), { sizes }).map.entities.find((e) => e.classname === "func_detail").brushes[0];
  const slanted = shapeOf(rock).faces.map((f, i) => [f, rock.faces[i]]).filter(([f]) => Math.max(...f.normal.map(Math.abs)) < 0.99);
  ok(slanted.length && slanted.every(([f, src]) => Math.abs(f.normal[0] * src.u[0] + f.normal[1] * src.u[1] + f.normal[2] * src.u[2]) < 1e-6), `a boulder's ${slanted.length} slanted faces: u in the face (Valve 220 axes)`);
}

// ── 3) outdoor: ground, cliffs, boulders ──
const yard = forge(loadSheet("outpost-yard"), 1);
{
  const ground = yard.pieces.filter((p) => p.part === "ground"), steepest = Math.max(...ground.map((p) => (Math.atan(Math.hypot(p.top[0], p.top[1])) * 180) / Math.PI));
  ok(ground.length > 50 && steepest <= 20.01, `the yard's ground: ${ground.length} triangles, the steepest ${steepest.toFixed(1)} degrees (20 at most)`);
  const p = ground[40], [cx, cz] = [(p.vs[0][0] + p.vs[1][0] + p.vs[2][0]) / 3, (p.vs[0][2] + p.vs[1][2] + p.vs[2][2]) / 3];
  ok(Math.abs(groundAt(yard.pieces, "yard", cx, cz) - (p.top[0] * cx + p.top[1] * cz + p.top[2])) < 1e-9, "the ground's height at a point is its triangle's plane");
  const w = walk(yard), g = w.grids.get("yard"), heights = new Set(g.sup.flat().map((h) => Math.round(h * yard.profile.scale)));
  ok(heights.size > 15, `the walk stands on the ground where it is (${heights.size} heights in the yard)`);
  const cliffs = yard.pieces.filter((q) => q.shape === "cliffs"), s = yard.rooms.find((q) => q.id === "yard");
  ok(cliffs.length > 15 && cliffs.some((q) => q.overhang) && new Set(cliffs.map((q) => q.side)).size === 3, `${cliffs.length} slabs of cliff on three sides, with overhangs`);
  const box = (q) => ({ x0: Math.min(...q.vs.map((v) => v[0])), x1: Math.max(...q.vs.map((v) => v[0])), z0: Math.min(...q.vs.map((v) => v[2])), z1: Math.max(...q.vs.map((v) => v[2])) });
  ok(!cliffs.some((q) => byDoor(box(q), s, yard.doors, 0)), "no slab before a door");
  const { map } = planToMap(yard, {}), skies = map.brushes.filter((b) => b.faces.every((f) => f.texture === "sky"));
  const crest = Math.min(...cliffs.filter((q) => q.side === "n" && q.crest != null).map((q) => q.crest)) * yard.profile.scale;
  ok(skies.some((b) => { const sh = shapeOf(b); return sh.max[1] > -8 && sh.min[2] >= crest - 6 && sh.min[2] < crest; }), `sky over the north cliffs' lowest crest (${crest.toFixed(0)})`);
  ok(skies.some((b) => { const sh = shapeOf(b); return Math.abs(sh.min[0] - 1528) <= 8 && sh.min[2] === 320; }), "sky over the hall's roof on the yard's east side");
  const lane = laneOf(s, yard.doors), rocks = yard.pieces.filter((q) => q.room === "yard" && q.shape === "rocks");
  ok(rocks.length >= 3 && !rocks.some((q) => inLane(box(q), lane, 160 / yard.profile.scale)), `${rocks.length} boulders, none in the lane`);
  ok(new Set(rocks.map((q) => Math.round((box(q).x1 - box(q).x0) * 100))).size === rocks.length, "the boulders' sizes vary");
  const noLane = loadSheet("outpost-yard"); noLane.rooms[0].shapes[2] = { ...noLane.rooms[0].shapes[2], lane: 0, clear: 0, scatter: 12 };
  const strewn = forge(noLane, 1), rocks2 = strewn.pieces.filter((q) => q.room === "yard" && q.shape === "rocks");
  ok(rocks2.some((q) => inLane(box(q), laneOf(s, strewn.doors), 160 / yard.profile.scale)), "with a lane of 0, boulders fall in the lane (the broken case)");
  const steep = loadSheet("outpost-yard"); steep.rooms[0].shapes[0] = { shape: "ground", cell: 64, relief: 200, wavelength: 200, max_slope: 70 };
  ok(failing(forge(steep, 1)).includes("slope"), "a ground of 70 degrees fails the slope check");
}

// ── 4) the prop kit ──
{
  ok(!failing(yard).length, `the showcase passes every check${failing(yard).length ? `: ${failing(yard).join(", ")}` : ""}`);
  const parts = new Set(yard.pieces.filter((q) => q.shape === "kit").map((q) => q.part));
  for (const part of ["crate", "pipe", "bracket", "tray", "beam", "deck", "post", "rail", "tread", "console", "screen", "tank", "band", "barrier"]) ok(parts.has(part), `the kit made a ${part}`);
  const w = walk(yard), deck = yard.pieces.find((q) => q.part === "deck"), g = w.grids.get("hall");
  const onDeck = g.sup.some((hs, c) => hs.some((h, k) => Math.abs(h - deck.y1) < 1e-6 && w.seen.has(`hall:${c}:${k}`)));
  ok(onDeck, "the catwalk's deck is walked to, up its stair");
  const inDoor = yard.pieces.filter((q) => q.shape === "kit" && q.y0 < 2 && ["hall", "yard"].includes(q.room) && yard.doors.some((d) => (d.a === q.room || d.b === q.room) && byDoor({ x0: q.x0 ?? 0, x1: q.x1 ?? 0, z0: q.z0 ?? 0, z1: q.z1 ?? 0 }, { id: q.room }, [d], 0.1)));
  ok(!inDoor.length, `nothing of the kit in a doorway (${inDoor.length})`);
  const across = loadSheet("outpost-yard"); across.rooms[1].shapes.push({ shape: "kit", type: "barrier", place: "wall", side: "w", n: 6, length: 120, from_wall: 0 });
  const plan = forge(across, 1), barriers = plan.pieces.filter((q) => q.room === "hall" && q.part === "barrier");
  ok(barriers.length > 0 && barriers.length < 6, `a row of barriers along the wall with the door: the ones in the doorway are left out (${barriers.length} of 6)`);
}

// ── 5) light ──
{
  const tunnel = yard.lights.filter((l) => l.room === "tunnel" && l.fixture), sides = new Set(tunnel.map((l) => Math.sign(l.z - 544 / yard.profile.scale)));
  ok(tunnel.length >= 2 && sides.size === 2, `the tunnel: ${tunnel.length} fixtures on its walls, both sides`);
  ok(yard.lights.filter((l) => l.room === "control").every((l) => l.color.join() === MOODS.alarm.join()), "the control room's lights are the alarm's red");
  ok(yard.lights.filter((l) => l.room === "hall").every((l) => l.color.join() === MOODS.sodium.join()), "the hall's lights are sodium");
  ok(yard.lights.some((l) => l.source === "fixture" && !l.fixture && l.room === "hall"), "the kit's lamps give lights");
  const dark = loadSheet("outpost-yard"); delete dark.light.fill; dark.rooms[3].shapes = dark.rooms[3].shapes.filter((f) => f.type !== "lamp");
  const sees = () => true, lit = measureDarkness(yard, sees).percent, unlit = measureDarkness(forge(dark, 1), sees).percent;
  ok(lit < unlit, `the path is darker without the fill (${lit.toFixed(0)} % dark against ${unlit.toFixed(0)} %)`);
  const off = loadSheet("outpost-yard"); off.rooms[2].lit = false;
  ok(!forge(off, 1).lights.some((l) => l.room === "tunnel"), "a room with lit: false gets no fixture");
}

// ── 6) water, models, the bin's compare ──
{
  const wet = loadSheet("goldsrc-test"); wet.rooms[0].water = { depth: 24 };
  const said = planToMap(forge(wet, 1), {});
  ok(said.warnings.some((t) => /no texture for water/.test(t)) && !said.map.entities.some((e) => e.classname === "func_water"), "water with no \"*water\" texture: said, none made");
  wet.goldsrc.materials = { "*water": { name: "!waterblue", wad: "halflife.wad" } };
  const made = planToMap(forge(wet, 1), {}), water = made.map.entities.find((e) => e.classname === "func_water");
  ok(water && Number(water.skin) === -3 && water.brushes[0].faces[0].texture === "!waterblue" && shapeOf(water.brushes[0]).max[2] === 24, "a func_water of !waterblue, 24 deep");
  wet.goldsrc.materials["*water"].name = "mr_green";
  ok(planToMap(forge(wet, 1), {}).warnings.some((t) => /does not start with "!"/.test(t)), "a water texture without \"!\" is said");
  const auto = planToMap(yard, { modelBox: () => ({ min: [-20, -10, 0], max: [40, 10, 64] }) }).map;
  const model = auto.entities.find((e) => e.classname === "ts_model"), clips = auto.entities.filter((e) => e.classname === "func_detail").flatMap((e) => e.brushes).filter((b) => b.faces.every((f) => f.texture === "clip")).map(shapeOf);
  const [mx, my] = String(model.origin).split(" ").map(Number);
  ok(model && model.angles.includes("90") && clips.some((c) => c.max[2] - c.min[2] === 64 && Math.abs((c.max[0] - c.min[0]) - 20) <= 2 && c.min[0] < mx && c.max[0] > mx), `the model by the south wall faces north, its clip its box turned (${model?.origin}, ${model?.angles})`);
  ok(my > -1024 + 176 && my < -1024 + 220, `the model stands off the south wall by from_wall (${my})`);
  const none = planToMap(yard, {});
  ok(none.warnings.some((t) => /clip "auto" but/.test(t)), "clip \"auto\" with no model found: said");
  const dir = mkdtempSync(join(tmpdir(), "forge-fg3-")), file = join(dir, "t.map");
  try {
    const plan = forge(loadSheet("goldsrc-test"), 1);
    writeFileSync(file, writeMap(planToMap(plan, {}).map));
    const r = spawnSync(process.execPath, [join(HERE, "..", "bin.mjs"), "compare", "goldsrc-test", file], { encoding: "utf8" });
    ok(r.status === 0 && /^PASS/m.test(r.stdout), `bin.mjs compare: ${r.stdout.trim().split("\n").pop()}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

console.log(faults ? `FAIL: ${faults} checks failed` : "PASS: the fit, the outdoor shapes, the prop kit, the light, the water and the models hold");
process.exit(faults ? 1 : 0);
