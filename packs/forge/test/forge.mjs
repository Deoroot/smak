// Test of the forge (packs/forge): the monastery forged with 20 seeds passes all its checks, the same seed gives the
// same plan, and different seeds change what is regenerated (enemies, loot, clutter) but not the floor plan.
// The sampler (one room per shape) also passes everything, and each round shape gives pieces with an outline.
// Materials: everything the viewer paints has a material that exists; each painted texture is 64 px, with 32 colours
// at most and always the same; the sampler shows them all.
// Lights: each one with its object; the falloff is Godot's; a wall cuts the light; a torch in a door's opening is flagged.
// Walk: a body walks to every open room (those of the upper storey by the straight stair, which is made of pieces).
//   node test/forge.mjs
// --seed-faults: deliberately breaks the sheet or the plan, once per check (a room without a function, two rooms one
//   inside the other, a door without a wall, a room without access, the path cut, a loop cut, the church without a bar,
//   the church so tall it covers the bell tower, fights too far apart, a prop outside its room, an eave that goes
//   through the bell tower, pillars that close the cloister's galleries, an enemy stuck in a pilaster of the church,
//   the dormitory without a roof, the kitchen's chimney not showing, a spiral stair in the bell tower with 0.4 m
//   steps, a wall of a material that does not exist, candles on a prop that is not there, the chapter room, the day
//   stair and the scriptorium without lights; of the surroundings: the terrain 1 m under the rooms, a stretch of the
//   trail with a 1.5 m step, a tree on the trail and the treeline open to the north; of the walk: a 0.5 m threshold,
//   a door narrower than the body, one step fewer in the day stair, a wardrobe in front of the infirmary's door, the
//   upper gallery's window with the sill at 0.7 m and the bell tower with the spiral's corners hollow; of the use of
//   props: a 12 m table between the kitchen's doors, an infirmary bed with two more stuck to its sides, the hearth
//   turned towards the wall and the cloister's barricade turned towards its door; of the level exits: the village one
//   over the place where the player starts, the crypt one on a side that does not exist, one of type "fly" and the
//   sheet without level_exits; of the groups: a refectory enemy in the church's group, the church with two leaders
//   and the chapter room with none) and gives PASS only if the check of each one sees it; the ones that know where, with their place.
//   Writes nothing.
// Not ported from the original: the check that the sheet's ambient light is the one of the game's visual profile
// (assets/profiles/<profile>/surroundings.tres, a file of the game, not of the forge).
// Ends with PASS or FAIL (exit code 0 or 1).

import { forge, loadSheet } from "../sheets.mjs";
import { CHECKS, check, lineOfSight } from "../checks.mjs";
import { pieceBox, pieceOutline, STRAIGHT_RISER } from "../shapes.mjs";
import { EAVES } from "../shapes-roof.mjs";
import { MATERIALS, SIDE, roomMaterial, pieceMaterial, ROOM_PARTS } from "../materials.mjs";
import { paint } from "../paint.mjs";
import { SOURCES, contribution, lightAt } from "../lights.mjs";
import { readFileSync } from "node:fs";
import { walk } from "../walk.mjs";

const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  if (!cond) faults += 1;
  console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`);
};
const sheet = () => loadSheet("monastery"); // a new copy each time
const room = (l, id) => l.rooms.find((s) => s.id === id);
const withoutDoor = (l, a, b) => { l.doors = l.doors.filter((p) => !((p.a === a && p.b === b) || (p.a === b && p.b === a))); return l; };

if (!seedFaults) {
  for (let seed = 1; seed <= 20; seed += 1) {
    const bad = check(forge(sheet(), seed)).filter((c) => !c.ok);
    ok(bad.length === 0, `seed ${seed}: ${bad.length ? bad.map((c) => `${c.id} (${c.faults[0]})`).join("; ") : "all in order"}`);
  }
  const a = forge(sheet(), 7), b = forge(sheet(), 7), c = forge(sheet(), 8);
  ok(JSON.stringify(a) === JSON.stringify(b), "the same seed gives the same plan");
  ok(JSON.stringify(a.enemies) !== JSON.stringify(c.enemies), "another seed changes the enemies");
  ok(JSON.stringify(a.rooms) === JSON.stringify(c.rooms) && JSON.stringify(a.doors) === JSON.stringify(c.doors), "the floor plan and the doors do not change with the seed");
  const m = a.measures;
  // up to 4000: the extended monastery (2026-12-03) goes past the references (its new branches add ~1000 m²)
  ok(m.indoor_floor_m2 > 1000 && m.indoor_floor_m2 < 4000, `interior floor ${m.indoor_floor_m2} m² (Shadow Tower ~1560 per zone, Arx ~2146)`);
  ok(a.props.every((p) => p.rule?.startsWith("rooms.")) && a.enemies.every((e) => e.rule) && a.doors.every((p) => p.rule) && a.pieces.every((p) => /^(rooms|doors)[.[]/.test(p.rule ?? "")), "everything forged says which rule it comes from");
  ok(a.enemies.every((e) => e.pose && Number.isFinite(e.heading)) && a.figures.some((f) => f.faction === "player") && a.enemies.some((e) => e.pose === "asleep"), `enemies with pose and heading, and ${a.figures.length} figures of the sheet`);
  // the core and what matters run in the browser: nothing from Node
  const withNode = ["forge.mjs", "shapes.mjs", "shapes-round.mjs", "materials.mjs", "lights.mjs", "surroundings.mjs", "walk.mjs", "use.mjs", "viewer/textures.js"].filter((f) => /from\s+["']node:/.test(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")));
  ok(withNode.length === 0, `the core imports nothing from Node${withNode.length ? ` (it does: ${withNode.join(", ")})` : ""}`);
  ok(!/^import .*from\s+["']node:/m.test(readFileSync(new URL("../checks.mjs", import.meta.url), "utf8")), "checks.mjs loads Node only inside its command line");
  // the surroundings: fixed (they do not change with the seed), bigger than the compound, with trail, forest and treeline; the sampler has none
  const e = a.surroundings;
  ok(e && JSON.stringify(e) === JSON.stringify(c.surroundings), "the surroundings do not change with the forge's seed");
  ok(e.box[2] - e.box[0] > 150 && e.path.points.length > 10 && e.trees.filter((t) => t.treeline).length > 300 && e.trees.some((t) => !t.treeline),
    `surroundings of ${e.box[2] - e.box[0]} x ${e.box[3] - e.box[1]} m: trail of ${e.path.points.length} points to ${e.path.end}, ${e.trees.length} trees (${e.trees.filter((t) => t.treeline).length} in the treeline)`);
  ok(forge(loadSheet("sampler"), 1).surroundings === null, "without \"surroundings\" in the sheet (the sampler), there are no surroundings");
  ok(a.pieces.length > 100 && ["arcade", "pillars", "vault", "apse", "roof", "buttresses", "openings", "breach"].every((f) => a.pieces.some((p) => p.shape === f)), `the 8 shapes give pieces (${a.pieces.length})`);
  // the sampler: all the checks, and each round shape with outline pieces and a real box
  for (let seed = 1; seed <= 5; seed += 1) {
    const bad = check(forge(loadSheet("sampler"), seed)).filter((c) => !c.ok);
    ok(bad.length === 0, `sampler, seed ${seed}: ${bad.length ? bad.map((c) => `${c.id} (${c.faults[0]})`).join("; ") : "all in order"}`);
  }
  const mu = forge(loadSheet("sampler"), 1);
  const round = ["dome", "cone", "well", "spiral_stair", "round_floorplan", "crown"];
  ok(round.every((f) => mu.pieces.some((p) => p.shape === f)) && ["half_dome", "shaft", "tread", "landing", "pier", "curb"].every((k) => [...mu.pieces, ...a.pieces].some((p) => p.part === k)),
    `the round shapes give pieces (${round.map((f) => `${f} ${mu.pieces.filter((p) => p.shape === f).length}`).join(", ")})`);
  const broken = mu.pieces.filter((p) => { const b = pieceBox(p); return pieceOutline(p).length < 3 || ![b.x0, b.x1, b.y0, b.y1, b.z0, b.z1].every(Number.isFinite) || b.y1 - b.y0 < 0.01; });
  ok(broken.length === 0, `each piece of the sampler has an outline and a box${broken.length ? ` (not: ${broken[0].rule})` : ""}`);
  ok(a.pieces.some((p) => p.room === "bell_tower" && p.part === "tread") && a.pieces.some((p) => p.room === "church" && p.part === "half_dome") && a.pieces.some((p) => p.room === "cloister" && p.part === "shaft"),
    "the monastery has a spiral stair in the bell tower, a half dome in the apse and columns in the cloister");
  // roofs: the three types of roof come out in the sheets and each piece fits in its room plus the eave (and the half wall
  // of the gables); the kitchen has its chimney
  const roofPieces = [...a.pieces, ...mu.pieces].filter((p) => p.shape === "roof"), roomsOf = new Map([...a.rooms, ...mu.rooms].map((s) => [s.id, s]));
  const loose = roofPieces.filter((p) => { const b = pieceBox(p), [x0, z0, x1, z1] = roomsOf.get(p.room).box, h = EAVES + 0.2 + 1e-6; return b.x0 < x0 - h || b.x1 > x1 + h || b.z0 < z0 - h || b.z1 > z1 + h; });
  const types = new Set([sheet(), loadSheet("sampler")].flatMap((l) => l.rooms.flatMap((s) => (s.shapes ?? []).filter((f) => f.shape === "roof").map((f) => f.type ?? "gabled"))));
  ok(loose.length === 0 && ["gabled", "hipped", "shed_roof"].every((t) => types.has(t)), `roofs ${[...types].join(", ")}: ${roofPieces.length} pieces, each one in its room plus ${EAVES} m of eave${loose.length ? ` (not: ${loose[0].rule})` : ""}`);
  ok(a.pieces.some((p) => p.shape === "chimney" && p.room === "kitchen"), "the kitchen has a chimney");
  // materials: what is painted exists, the textures keep the style, the sampler shows them all
  const used = (pl) => [...pl.rooms.flatMap((s) => ROOM_PARTS.map((k) => roomMaterial(s, k))), ...pl.pieces.filter((q) => !q.opening).map((q) => pieceMaterial(q, pl.rooms.find((s) => s.id === q.room)))];
  const noMat = [...used(a), ...used(mu)].filter((n) => !Object.hasOwn(MATERIALS, n));
  ok(noMat.length === 0, `every room and piece has a material that exists${noMat.length ? ` (not: ${[...new Set(noMat)].join(", ")})` : ""}`);
  const badTex = Object.keys(MATERIALS).filter((n) => {
    const t = paint(n), cs = new Set();
    for (let i = 0; i < t.data.length; i += 4) cs.add((t.data[i] << 16) | (t.data[i + 1] << 8) | t.data[i + 2]);
    return t.side !== SIDE || SIDE !== 64 || t.data.length !== 64 * 64 * 4 || cs.size > 32 || cs.size < 3 || paint(n).data.join() !== t.data.join();
  });
  ok(badTex.length === 0, `the ${Object.keys(MATERIALS).length} painted textures: 64 px, from 3 to 32 colours, always the same${badTex.length ? ` (not: ${badTex.join(", ")})` : ""}`);
  const missing = Object.keys(MATERIALS).filter((n) => !used(mu).includes(n));
  ok(missing.length === 0, `the sampler shows the ${Object.keys(MATERIALS).length} materials${missing.length ? ` (missing ${missing.join(", ")})` : ""}`);
  // lights: each with its object, the sources in use, Godot's falloff, walls cut them
  const withObject = a.lights.filter((l) => !l.error && (l.object || l.source === "dim"));
  ok(a.lights.length >= 10 && withObject.length === a.lights.length, `the monastery has ${a.lights.length} lights, each with its object`);
  const usedSources = new Set([...a.lights, ...mu.lights, ...forge(loadSheet("goldsrc-test"), 1).lights].map((l) => l.source));
  const unused = Object.keys(SOURCES).filter((f) => !usedSources.has(f) && f !== "hearth"); // the hearth, when the kitchen has its own
  ok(unused.length === 0, `the monastery, the sampler and the GoldSrc test use the sources (${[...usedSources].join(", ")})${unused.length ? `; unused: ${unused.join(", ")}` : ""}`);
  const t = { ...SOURCES.torch, color: [1, 1, 1] }, godot = (d) => 2.4 * (1 - (d / 7.5) ** 4) ** 2 / d;
  ok([1, 2.5, 5, 7].every((d) => Math.abs(contribution(t, d) - godot(d)) < 1e-9) && contribution(t, 7.5) === 0, "the falloff is Godot's: energy × (1 - (d/range)^4)^2 / d, and nothing from the range on");
  const sees = (p, q) => lineOfSight(a, p, q).ve, only = (l) => ({ ...a, lights: [l] });
  const tc = a.lights.find((l) => l.room === "chapter_house" && l.source === "torch");
  const insideChapter = lightAt(only(tc), [tc.x, 1, tc.z + 2], "chapter_house", sees), behindWall = lightAt(only(tc), [tc.x, 1, tc.z - 1.2], "church", sees);
  ok(insideChapter > a.light.ambient + 0.2 && Math.abs(behindWall - a.light.ambient) < 1e-9, `a wall cuts the light: the chapter room's torch gives ${insideChapter.toFixed(2)} at 2 m and nothing in the church, on the other side of the wall`);
  // walk: the body reaches all the open rooms, also those of the upper storey (by the straight stair, made of pieces)
  for (const seed of [1, 2, 3]) {
    const pl = forge(sheet(), seed), w = walk(pl), open = pl.rooms.filter((s) => !s.closed);
    ok(open.every((s) => w.reached.has(s.id)), `seed ${seed}: walking one reaches ${w.reached.size} of ${open.length} open rooms${open.some((s) => !w.reached.has(s.id)) ? ` (not ${open.filter((s) => !w.reached.has(s.id)).map((s) => s.id).join(", ")})` : ""}`);
  }
  const straight = a.pieces.filter((p) => p.shape === "straight_stair" && p.room === "day_stair").sort((u, v) => u.tread - v.tread);
  const maxRise = Math.max(...straight.map((p, i) => p.y1 - (i ? straight[i - 1].y1 : 0)));
  ok(straight.length > 10 && maxRise <= STRAIGHT_RISER + 1e-6 && Math.abs(straight.at(-1).y1 - 4.5) < 1e-6, `the day stair has ${straight.length} steps of ${maxRise.toFixed(3)} m up to 4.5`);
  const inDoor = sheet(); room(inDoor, "chapter_house").lights.push({ source: "torch", side: "w", at: 0.5 });
  const rp = CHECKS.lights(forge(inDoor));
  ok(!rp.ok && rp.faults[0].includes("opening"), `a torch in a door's opening is flagged: ${rp.faults[0] ?? "it is not"}`);
} else {
  // each fault: [check that must catch it, what is broken, how]
  const FAULTS = [
    ["declared", "the church without a function", () => { const l = sheet(); room(l, "church").purpose = ""; return forge(l); }],
    ["overlap", "the scriptorium lowered to the floor, inside the passage", () => { const l = sheet(); room(l, "scriptorium").y0 = 0; return forge(l); }],
    ["doors", "the infirmary a metre away from the passage", () => { const l = sheet(); const s = room(l, "infirmary"); s.box = [35, s.box[1], 47, s.box[3]]; return forge(l); }],
    ["reach", "without the door from the passage to the infirmary", () => forge(withoutDoor(sheet(), "passage", "infirmary"))],
    ["path", "without the door from the ante-dormitory to the dormitory", () => forge(withoutDoor(sheet(), "landing", "dormitory"))],
    ["loops", "without the door from the refectory to the kitchen", () => forge(withoutDoor(sheet(), "refectory", "kitchen"))],
    ["secrets", "the door from the road to the gatehouse is secret", () => { const l = sheet(); const [x, y] = l.path; l.doors.find((q) => (q.a === x && q.b === y) || (q.a === y && q.b === x)).type = "secret"; return forge(l); }],
    ["bosses", "a boss in the entrance room (the road)", () => { const l = sheet(); l.rooms.find((q) => q.id === l.entrance).boss = "provisional"; return forge(l); }],
    ["shortcut", "the church's door without a bar", () => { const l = sheet(); const p = l.doors.find((q) => q.type === "barred"); p.type = "open"; delete p.from; return forge(l); }],
    ["sightlines", "the church 30 m high (it covers the bell tower from the cloister)", () => { const l = sheet(); room(l, "church").height = 30; return forge(l); }],
    ["rhythm", "fights at most 15 m apart", () => { const l = sheet(); l.fights.separation = [10, 15]; return forge(l); }],
    ["inside", "a prop 100 m outside its room", () => { const p = forge(sheet()); p.props[0].x += 100; return p; }],
    ["pieces", "the church's roof with a 0.3 m eave (it goes through the bell tower)", () => { const l = sheet(); room(l, "church").shapes.find((f) => f.shape === "roof").overhang = 0.3; return forge(l); }],
    ["figures", "an enemy of the church stuck in a pilaster", () => {
      const p = forge(sheet()); const b = pieceBox(p.pieces.find((q) => q.shape === "pillars" && !q.opening)); const e = p.enemies.find((q) => q.room === "church");
      e.x = (b.x0 + b.x1) / 2; e.z = (b.z0 + b.z1) / 2; return p;
    }],
    ["stairs", "the bell tower's spiral with 0.4 m steps", () => { const l = sheet(); room(l, "bell_tower").shapes.find((f) => f.shape === "spiral_stair").riser = 0.4; return forge(l); }],
    ["lights", "candles on a pulpit that the church does not have", () => { const l = sheet(); room(l, "church").lights.push({ source: "candle", on: "pulpit" }); return forge(l); }],
    ["darkness", "the chapter room, the day stair and the scriptorium without lights", () => { const l = sheet(); for (const id of ["chapter_house", "day_stair", "scriptorium"]) room(l, id).lights = []; return forge(l); }],
    ["materials", "the dormitory with a wall of \"pink_marble\"", () => { const l = sheet(); room(l, "dormitory").mat.wall = "pink_marble"; return forge(l); }],
    ["footing", "the surroundings' plain 1 m under the rooms (they float)", () => { const p = forge(sheet()); p.surroundings.level = -1; return p; }],
    ["trail", "a stretch of the trail with a 1.5 m step", () => { const p = forge(sheet()); p.surroundings.path.points[6][1] += 1.5; return p; }],
    ["trees", "a tree planted in the middle of the trail", () => { const p = forge(sheet()); const [x, , z] = p.surroundings.path.points[8]; p.surroundings.trees.push({ x, z, r: 0.3, height: 8 }); return p; }],
    ["treeline", "the treeline open 20 m to the north", () => { const p = forge(sheet()); const z0 = p.surroundings.box[1]; p.surroundings.trees = p.surroundings.trees.filter((t) => !(t.treeline && t.z < z0 + 10 && Math.abs(t.x) < 10)); return p; }],
    ["roofing", "the dormitory without a roof", () => { const l = sheet(); const s = room(l, "dormitory"); s.shapes = s.shapes.filter((f) => f.shape !== "roof"); return forge(l); }],
    ["roofing", "the kitchen's chimney 0.2 m above the roof", () => { const l = sheet(); room(l, "kitchen").shapes.find((f) => f.shape === "chimney").on = 0.2; return forge(l); }],
    ["clear_passage", "the cloister's arcade with 4 m pillars (they close the galleries)", () => { const l = sheet(); room(l, "cloister").shapes.find((f) => f.shape === "arcade").pillar = 4; return forge(l); }],
    ["clear_passage", "a 12 m table across the kitchen, between its two doors", () => {
      const p = forge(sheet()); const [x0, z0, x1, z1] = room(p, "kitchen").box;
      p.props.push({ type: "table", x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2, w: 0.9, h: 0.8, d: 12, turn: 0, room: "kitchen", rule: "rooms.kitchen.props[fault] table" }); return p;
    }],
    ["use", "an infirmary bed with two more stuck to its sides", () => {
      const p = forge(sheet()); const [c0, c1, c2] = p.props.filter((q) => q.room === "infirmary" && q.type === "bed" && !q.fallen);
      Object.assign(c1, { x: c0.x, z: c0.z + c0.d + 0.1, turn: c0.turn }); Object.assign(c2, { x: c0.x, z: c0.z - c0.d - 0.1, turn: c0.turn }); return p;
    }],
    ["use", "the kitchen's hearth turned towards the wall", () => { const p = forge(sheet()); const h = p.props.find((q) => q.type === "hearth"); h.front = (h.front + 180) % 360; h.turn += 180; return p; }],
    ["use", "the cloister's barricade turned towards its door", () => {
      const p = forge(sheet()); for (const q of p.props.filter((x) => x.room === "cloister" && x.against && !x.thrown)) { q.front = (q.front + 180) % 360; q.turn += 180; } return p;
    }],
    ["walk", "the door from the night stair to the church with the threshold at 0.5 m", () => { const p = forge(sheet()); p.doors.find((q) => q.a === "night_stair" && q.b === "church").y = 0.5; return p; }],
    ["walk", "the door from the passage to the infirmary 0.4 m wide", () => { const p = forge(sheet()); p.doors.find((q) => q.a === "passage" && q.b === "infirmary").width = 0.4; return p; }],
    ["walk", "the day stair without its step 10", () => { const p = forge(sheet()); p.pieces = p.pieces.filter((q) => !(q.room === "day_stair" && q.tread === 10)); return p; }],
    ["walk", "a 2 m wardrobe in front of the infirmary's door", () => { const p = forge(sheet()); p.props.push({ type: "cupboard", x: 35.5, y: 0, z: 21, w: 0.8, h: 2, d: 2.6, turn: 0, room: "passage", rule: "rooms.passage.props[fault]" }); return p; }],
    ["parapet", "the upper gallery's window with the sill at 0.7 m", () => { const l = sheet(); l.doors.find((q) => q.type === "window" && q.a === "upper_gallery").y = 5.2; return forge(l); }],
    ["level_exits", "the village exit put over the place where the player starts", () => {
      const p = forge(sheet()); const j = p.figures.find((q) => q.faction === "player"); p.level_exits[0].box = [j.x - 2, j.z - 2, j.x + 2, j.z + 2, j.y - 1, j.y + 3]; return p;
    }],
    ["level_exits", "the crypt exit stuck to a side \"upper\" that does not exist", () => { const l = sheet(); l.level_exits[1].side = "upper"; return forge(l); }],
    ["level_exits", "the village exit, of type \"fly\"", () => { const l = sheet(); l.level_exits[0].type = "fly"; return forge(l); }],
    ["level_exits", "the sheet with exits and without level_exits", () => { const l = sheet(); delete l.level_exits; return forge(l); }],
    ["groups", "a refectory enemy put in the church's group", () => { const p = forge(sheet()); p.enemies.find((q) => q.room === "refectory").group = "church"; return p; }],
    ["groups", "the church with two leaders", () => { const p = forge(sheet()); for (const e of p.enemies.filter((q) => q.group === "church").slice(0, 2)) e.leader = true; return p; }],
    ["groups", "the chapter room without a leader", () => { const p = forge(sheet()); for (const e of p.enemies.filter((q) => q.group === "chapter_house")) delete e.leader; return p; }],
    ["parapet", "the bell tower's spiral with hollow corners", () => { const l = sheet(); room(l, "bell_tower").shapes.find((f) => f.shape === "spiral_stair").nooks = false; return forge(l); }],
  ];
  /** The checks that say where they fail (the viewer's marks). */
  const WITH_PLACE = new Set(["inside", "figures", "stairs", "lights", "clear_passage", "use", "walk", "parapet", "groups"]);
  const withFault = new Set(FAULTS.map(([id]) => id));
  ok(Object.keys(CHECKS).every((id) => withFault.has(id)), `each check has its fault (${withFault.size} of ${Object.keys(CHECKS).length})`);
  for (const [id, what, make] of FAULTS) {
    let r;
    try { r = CHECKS[id](make()); } catch (e) { r = { ok: true, faults: [`the forge fell: ${e.message}`] }; }
    ok(!r.ok, `${id} sees "${what}"${r.ok ? "" : `: ${r.faults[0]}`}`);
    if (!r.ok && WITH_PLACE.has(id)) ok(r.where?.length > 0 && r.where.every((d) => [d.x, d.y, d.z].every(Number.isFinite)), `  and says where: ${r.where?.length ?? 0} marks${r.where?.[0] ? `, the first at (${r.where[0].x.toFixed(1)}, ${r.where[0].y.toFixed(1)}, ${r.where[0].z.toFixed(1)})` : ""}`);
  }
}
console.log(faults ? `FAIL: ${faults} checks failed` : seedFaults ? "PASS: every seeded fault is seen by its check" : "PASS: the forge keeps its checks, its seeds and its walk");
process.exit(faults ? 1 : 0);
