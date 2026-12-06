// The forge pack (packs/forge, docs/FORGE.md): a place forged from a sheet and checked; a sheet in GoldSrc units
// turned into metres and back; the GoldSrc checks each made to fail by a seeded fault; the plan written as a .map whose
// brushes and entities are the place's, looked over by the kit's checkPlan. No browser here: the viewer's own tests
// are in packs/forge/test (they need the pack's npm install).
import { maps } from "../src/index.mjs";
import { forge, loadSheet } from "../packs/forge/sheets.mjs";
import { check } from "../packs/forge/checks.mjs";
import { planToMap } from "../packs/forge/export-map.mjs";
import { compare } from "../packs/forge/compare.mjs";
import { writeMap, readMap } from "../make/maps/source.mjs";
import { SCALE, GOLDSRC } from "../packs/forge/goldsrc.mjs";
import { test, sure } from "./helper.mjs";

const failing = (plan) => check(plan).filter((c) => !c.ok).map((c) => c.id);
const sheet = () => loadSheet("goldsrc-test");

test("forge: the sampler and the GoldSrc test sheet forged, every check passing", () => {
  for (const name of ["sampler", "goldsrc-test"]) {
    const bad = failing(forge(loadSheet(name), 1));
    sure(!bad.length, `${name}: ${bad.join(", ")}`);
  }
});

test("goldsrc: a units sheet in metres, its lengths back as whole units; the profile's numbers on the plan", () => {
  const plan = forge(sheet(), 1), hall = plan.rooms.find((s) => s.id === "hall");
  sure(hall.box.map((m) => Math.round(m * SCALE)).join() === "0,0,512,384", hall.box.join());
  sure(Math.abs(hall.height * SCALE - 192) < 1e-6, String(hall.height));
  sure(Math.round(plan.profile.body.height * SCALE) === GOLDSRC.player.height && Math.round(plan.profile.body.step * SCALE) === GOLDSRC.player.step, JSON.stringify(plan.profile.body));
  // a sheet without the profile is forged in metres as before: no profile on its plan
  sure(!forge(loadSheet("sampler"), 1).profile, "sampler has a profile");
});

test("goldsrc checks: a narrow door, a narrow room, a low room and a steep stair each fail by name", () => {
  const seeded = (change) => { const s = sheet(); change(s); return failing(forge(s, 1)); };
  sure(seeded((s) => { s.doors[0].width = 40; }).includes("door_size"), "door_size");
  sure(seeded((s) => { s.rooms[1].box = [512, 160, 768, 216]; }).includes("corridor"), "corridor");
  sure(seeded((s) => { s.rooms[0].height = 72; }).includes("headroom"), "headroom");
  sure(seeded((s) => { s.rooms[1].climb.riser = 24; }).includes("stairs"), "stairs");
});

test("export: the plan as a Valve 220 map, its entities the game's, whole units, checkPlan with no error", () => {
  const plan = forge(sheet(), 1);
  const { map, facts, warnings, wads, extent } = planToMap(plan);
  sure(wads.join() === "halflife.wad,meridian.wad,specialists.wad", wads.join());
  const classes = map.entities.map((e) => e.classname);
  for (const c of ["info_player_deathmatch", "info_player_start", "info_ms_charselect", "info_ms_checkpoint", "info_target", "light"]) sure(classes.includes(c), `no ${c}: ${classes.join()}`);
  sure(classes.filter((c) => c === "info_player_deathmatch").length === 4, "four starts");
  const cp = map.entities.find((e) => e.classname === "info_ms_checkpoint");
  sure(cp.radius === 96 || cp.radius === "96", JSON.stringify(cp));
  sure(map.entities.filter((e) => e.msscript_monster).length === 2 && map.entities.some((e) => e.msscript_item === "health_apple"), "monsters and loot");
  sure(map.worldspawn.wad && map.worldspawn.skyname === "3dm_stuka", JSON.stringify(map.worldspawn));
  // the sheet's whole units come back whole: the rooms from 0 to 1152 east, the sky box 64 out and 16 thick
  sure(extent.lo.join() === "-72,-456,-80" && extent.hi.join() === "1272,120,384", JSON.stringify(extent));
  const looked = maps.checkPlan(map, {});
  sure(!looked.errors.length, looked.errors.join(" | "));
  sure(facts.length && !warnings.length, warnings.join(" | "));
});

test("the strike: a sealed sky, a gate, an arena with its waves, a boss with its chest; the limits are errors", () => {
  const strike = () => {
    const s = sheet();
    s.rooms[0].sky = true;
    // a rock wall west, a crate of the sheet's own material, a sodium lamp
    s.materials = { crate_paint: { pattern: "boards", inks: ["#5a6a4a", "#2e3626", "#6a7a56"], course: 16, length: [32, 32], grain: 0.05, noise: 0.06, tone: 0.1 } };
    s.rooms[0].shapes = [{ shape: "rocks", sides: ["w"], depth: 48, spacing: 96, reach: 0.5 }, { shape: "blocks", boxes: [{ box: [256, 256, 320, 320], height: 32, mat: "crate_paint" }] }];
    s.rooms[0].lights.push({ source: "sodium", x: 256, z: 128 });
    s.doors[1] = { ...s.doors[1], type: "gate", name: "loft_gate", starts_open: true };
    Object.assign(s.goldsrc, {
      sky_box: false, sun: { color: [255, 214, 176], brightness: 230, pitch: -55, yaw: 35 },
      materials: { "*gate": { name: "door005", wad: "specialists.wad", scale: 2 }, crate_paint: { name: "crete28", wad: "specialists.wad" } },
      bodies: { "monsters/giantrat": [32, 28] },
      arenas: [{ room: "loft", name: "arena_loft", inset: 32, doors: ["loft_gate"], wave_gap: 3, message: "The loft locks" }],
      waves: [{ arena: "arena_loft", wave: 1, monster: "monsters/giantrat", count: 2, x: 960, z: 192, spread: 48 }],
      bosses: [{ room: "loft", name: "boss_loft", monster: "monsters/giantrat", title: "Rat king", x: 1024, z: 256, final: 1, chest: { x: 960, z: 96 } }],
      models: [{ model: "models/dish.mdl", x: 900, z: 300, heading: 90, clip: [-32, -32, 32, 32, 64] }],
    });
    return s;
  };
  const plan = forge(strike(), 1), { map, warnings, errors } = planToMap(plan);
  sure(!failing(plan).length, failing(plan).join());
  sure(!warnings.length && !errors.length, [...warnings, ...errors].join(" | "));
  const rocks = plan.pieces.filter((p) => p.part === "rock"), crate = plan.pieces.find((p) => p.part === "block");
  sure(rocks.length >= 3 && rocks.every((p) => p.type === "solid") && crate?.mat === "crate_paint", `${rocks.length} rocks, the crate ${JSON.stringify(crate)}`);
  sure(plan.lights.some((l) => l.source === "sodium" && !l.error), "the sodium lamp");
  sure(map.entities.some((e) => e.classname === "func_detail" && e.brushes.some((b) => b.faces.some((f) => f.texture === "crete28"))), "the crate's texture");
  // a material neither the forge's nor the sheet's is a fault of "materials"
  const unknown = strike(); unknown.rooms[0].shapes[1].boxes[0].mat = "marble";
  sure(failing(forge(unknown, 1)).includes("materials"), "an unknown material");
  // sealed: no box of sky round all, one lid of sky over the hall
  const skies = map.brushes.filter((b) => b.faces.every((f) => f.texture === "sky"));
  sure(skies.length === 1, `${skies.length} brushes of sky`);
  const by = (c) => map.entities.filter((e) => e.classname === c);
  const gate = by("func_door").find((e) => e.targetname === "loft_gate");
  sure(gate && Number(gate.spawnflags) === 33 && Number(gate.angle) === -1, JSON.stringify(gate && { ...gate, brushes: undefined }));
  sure(gate.brushes[0].faces[0].texture === "door005" && gate.brushes[0].faces[0].scale.join() === "2,2", "the gate's texture");
  const arena = by("func_ms_arena")[0];
  sure(arena && arena.targetname === "arena_loft" && arena.doors === "loft_gate" && arena.brushes[0].faces[0].texture === "aaatrigger", JSON.stringify(arena && { ...arena, brushes: undefined }));
  const wave = by("info_ms_wave")[0], boss = by("info_ms_boss")[0], chest = by("info_ms_strike_chest")[0];
  sure(wave && wave.arena === "arena_loft" && wave.origin === "960 -192 112", JSON.stringify(wave));
  sure(boss && boss.targetname === "boss_loft" && boss.name === "Rat king" && String(boss.final) === "1" && chest && chest.boss === "boss_loft", JSON.stringify([boss, chest]));
  const dish = by("ts_model")[0], clip = map.entities.filter((e) => e.classname === "func_detail").flatMap((e) => e.brushes).filter((b) => b.faces.every((f) => f.texture === "clip"));
  sure(dish && dish.model === "models/dish.mdl" && dish.origin === "900 -300 96" && clip.some((b) => b.faces.length === 6), JSON.stringify([dish, clip.length]));
  const sun = by("light_environment")[0];
  sure(sun && sun._light === "255 214 176 230" && String(sun.pitch) === "-55", JSON.stringify(sun));
  // a monster too big for the loft's doors fails door_size by name
  const big = strike(); big.goldsrc.bodies["monsters/giantrat"] = [200, 28];
  sure(check(forge(big, 1)).find((c) => c.id === "door_size").faults.some((t) => t.includes("monsters/giantrat")), "the body through the door");
  // the limits measured: past +-8000 units, and 3000 entities or more, are errors
  const far = strike(); far.rooms.forEach((r) => { r.box = [r.box[0] + 7600, r.box[1], r.box[2] + 7600, r.box[3]]; });
  far.figures[0].x += 7600; far.goldsrc.checkpoints[0].x += 7600; for (const w of [...far.goldsrc.waves, ...far.goldsrc.bosses, far.goldsrc.bosses[0].chest]) w.x += 7600;
  sure(planToMap(forge(far, 1)).errors.some((t) => t.includes("8000")), "the extent");
  const many = strike(); many.goldsrc.waves = Array.from({ length: 3000 }, () => ({ ...many.goldsrc.waves[0] }));
  sure(planToMap(forge(many, 1)).errors.some((t) => t.includes("3000")), "the entities");
});

test("forge: the showcase's outdoor shapes, prop kit and light (packs/forge/test/outdoor-kit.mjs has the rest)", () => {
  const plan = forge(loadSheet("outpost-yard"), 1), bad = failing(plan);
  sure(!bad.length, `outpost-yard fails ${bad.join(", ")}`);
  const parts = new Set(plan.pieces.map((p) => p.part));
  for (const part of ["ground", "rock", "deck", "tread", "crate", "pipe", "beam", "console", "tank", "barrier"]) sure(parts.has(part), `no ${part}`);
  sure(plan.lights.some((l) => l.room === "tunnel" && l.fixture), "no fixture in the tunnel");
  const steep = loadSheet("outpost-yard"); steep.rooms[0].shapes[0] = { shape: "ground", cell: 64, relief: 200, wavelength: 200, max_slope: 70 };
  sure(failing(forge(steep, 1)).includes("slope"), "a ground of 70 degrees passes the slope check");
});

test("co-op wiring: a checkpoint's heading, brightness by room and mood, fixtures under a low ceiling, triggers, buttons, a two-button gate, msscript entities, names checked", () => {
  const wired = () => {
    const s = sheet();
    s.rooms[1].box = [512, 128, 768, 256]; s.rooms[0].height = 144; s.rooms[0].brightness = 0.5; s.rooms[0].mood = "alarm";
    s.rooms[0].lights = [{ source: "sodium", x: 320, z: 192, y: 128 }];
    s.light = { ...s.light, fill: { spacing: 192 }, brightness: { cold: 2 } }; s.rooms[2].mood = "cold";
    s.doors[1] = { ...s.doors[1], type: "gate", name: "loft_gate", opened_by: "loft_switch", need: 2 };
    Object.assign(s.goldsrc, {
      checkpoints: [{ room: "loft", x: 832, z: 192, toward: "hall", when: "fired", target: "loft_spawn" }, { room: "hall", heading: 180 }],
      triggers: [{ room: "hall", name: "hall_enter", target: "loft_spawn" }, { box: [800, 32, 900, 128], once: false, target: "nobody" }],
      buttons: [{ room: "hall", side: "n", at: 0.25, target: "loft_switch" }, { room: "hall", side: "e", at: 0.25, target: "loft_switch", locked_by: "hall_enter" }],
      spawns: [{ name: "loft_spawn", x: 1024, z: 256, monster: "monsters/giantrat", count: 3, when: "fired", maxlive: 2, until: ["hold_a"], heading: 270 }],
      holds: [{ name: "hold_a", room: "loft", seconds: 60, radius: 160, target: "cache_a" }],
      caches: [{ name: "cache_a", room: "loft", x: 1100, z: 64, when: "fired", ammo: 1 }],
    });
    return s;
  };
  const plan = forge(wired(), 1), { map, warnings } = planToMap(plan), by = (c) => map.entities.filter((e) => e.classname === c);
  sure(!failing(plan).length, failing(plan).join());
  const [cp, cp2] = by("info_ms_checkpoint");
  sure(cp.angles === "0 180 0" && cp.when === "fired" && cp.target === "loft_spawn" && cp2.angles === "0 -90 0", JSON.stringify([cp, cp2])); // the hall is west: yaw 180
  const hall = plan.lights.filter((l) => l.room === "hall"), loft = plan.lights.filter((l) => l.room === "loft" && l.fixture);
  sure(hall.find((l) => l.source === "sodium").energy === 1.5 && loft.length && loft.every((l) => l.energy >= 4.4), JSON.stringify([hall, loft].map((q) => q.map((l) => l.energy)))); // sodium 3 x 0.5; a fixture 2.2 x 2 (cold)
  for (const l of plan.lights.filter((q) => q.fixture)) { const r = plan.rooms.find((q) => q.id === l.room), top = (r.y0 + r.height) * SCALE; sure(l.y * SCALE > top - 24 && l.y * SCALE < top && l.object.y * SCALE < top, `${l.rule} at ${l.y * SCALE}, ceiling ${top}`); }
  const fixture = plan.lights.find((l) => l.room === "hall" && l.fixture); sure(fixture && fixture.y * SCALE > 72 + 45, "a fixture under the hall's 144 ceiling, over a jump");
  const once = by("trigger_once")[0], many = by("trigger_multiple")[0];
  sure(once.targetname === "hall_enter" && once.brushes[0].faces[0].texture === "aaatrigger" && many, JSON.stringify(once && { ...once, brushes: undefined }));
  const [b1, b2] = by("func_button");
  sure(String(b1.angle) === "90" && String(b2.angle) === "0" && b2.master === "hall_enter" && String(b1.wait) === "-1", JSON.stringify([b1, b2].map((b) => ({ ...b, brushes: undefined }))));
  const counter = by("game_counter")[0];
  sure(counter && counter.targetname === "loft_switch" && counter.target === "loft_gate" && String(counter.health) === "2", JSON.stringify(counter));
  const spawn = by("info_ms_spawn")[0];
  sure(spawn.targetname === "loft_spawn" && spawn.maxlive === "2" && spawn.until === "hold_a" && spawn.angles === "0 -180 0" && spawn.origin === "1024 -256 112", JSON.stringify(spawn));
  sure(by("info_ms_hold")[0].seconds === "60" && by("info_ms_cache")[0].ammo === "1", "the hold and the cache, their keys verbatim");
  sure(warnings.length === 1 && /trigger_multiple: its target nobody names nothing/.test(warnings[0]), warnings.join(" | "));
  // a target that names nothing, and an arena's and a boss's `when`
  const s2 = wired(); s2.goldsrc.arenas = [{ room: "loft", name: "arena_loft", when: "fired", target: "loft_gate" }]; s2.goldsrc.bosses = [{ room: "loft", monster: "monsters/giantrat", when: "fired", target: "ghost" }];
  const two = planToMap(forge(s2, 1));
  sure(two.map.entities.find((e) => e.classname === "func_ms_arena").when === "fired" && two.warnings.some((w) => /info_ms_boss: its target ghost/.test(w)), two.warnings.join(" | "));
  // style targets: the map measured; out of range a warning, never a fault
  const plain = forge(sheet(), 1); plain.goldsrc.targets = { width: [1, 99999], sight: [5000, 9000], headroom: [1, 9999] };
  const held = compare(plain, readMap(writeMap(planToMap(plain).map)));
  sure(held.notes.some((n) => /^style: width \d+/.test(n)) && held.warnings.length === 1 && /sight/.test(held.warnings[0]), [...held.warnings, ...held.notes.filter((n) => n.startsWith("style"))].join(" | "));
});

test("one-way links: a door with one_way and from is passed from that side only, in the path and the loops", () => {
  const s = sheet(); s.doors[1] = { ...s.doors[1], one_way: true, from: "loft" };
  const fails = (change) => { const t = structuredClone(s); change(t); return failing(forge(t, 1)); };
  sure(fails(() => {}).includes("path"), "the path up the stair passes a door one way down");
  sure(!fails((t) => { t.path = ["loft", "stair", "hall"]; }).includes("path"), "the path down passes it");
});
