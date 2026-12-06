// The captures of a compiled map beside its sheet (capture.mjs --bsp place.bsp [--game folder ...]), in <dir>/compiled/:
//   whole_sheet, whole_compiled, whole_both      the place from above at a slant, roofs off, the same camera
//   differences_iso, differences_plan            compare.mjs's samples and faults on the sheet's model (viewer/bsp.js)
//   walk_start_sheet, walk_start_compiled        at the start, with the GoldSrc player's eye
//   storey_<n>_sheet, storey_<n>_compiled        each storey's plan, cut 48 units over its floor
//   section_<n>_sheet, section_<n>_compiled      the side section along each straight stretch of the main path
//   pairs.png                                    those, the sheet's on the left and the map's on the right
//   kit_storeys.png, kit_section_<n>.png         the kit's own drawings of the map (smak map-storeys, map-section)
//   eye_<spot>.png, eyes.png                     the map at a standing player's eye (smak map-view, lit and textured as
//                                                compiled) at each place to start, path room (from its door), checkpoint,
//                                                fight or arena centre and boss (from its door, and from its spot)
import { mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readBsp, floorUnder } from "../../core/maps/bsp.mjs";
import { asObject } from "../../core/maps/entities.mjs";
import { GOLDSRC } from "./goldsrc.mjs";

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The eye over the floor (units) and how far into a room from its door a view stands. */
const EYE = GOLDSRC.player.height - 8, IN = 48;

/** Runs a command of the kit; says its last line. */
function smak(args) {
  const r = spawnSync(process.execPath, [join(KIT, "bin", "smak.mjs"), ...args], { encoding: "utf8" });
  const last = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").filter(Boolean).pop() ?? "";
  console.log(`  smak ${args[0]}: ${last.slice(0, 160)}`);
  return r.status === 0;
}

/** The straight stretches of the main path: the rooms' middles and the doors between them, collinear points merged. */
export function pathStretches(plan) {
  const rooms = new Map(plan.rooms.map((s) => [s.id, s])), mid = (s) => [(s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2];
  const pts = [];
  (plan.path ?? []).forEach((id, i) => {
    const s = rooms.get(id), prev = plan.path[i - 1];
    if (!s) return;
    const d = prev && plan.doors.find((p) => (p.a === prev && p.b === id) || (p.a === id && p.b === prev));
    if (d && d.axis !== "y") pts.push([d.x, d.z]);
    pts.push(mid(s));
  });
  const out = [];
  for (const p of pts) {
    const last = out.at(-1);
    if (last && Math.hypot(p[0] - last[1][0], p[1] - last[1][1]) < 1e-6) continue;
    if (last) {
      const [a, b] = last, cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      if (Math.abs(cross) < 1e-3 && (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1]) >= 0) { last[1] = p; continue; }
      out.push([last[1], p]);
    } else out.push([p, p]);
  }
  return out.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5);
}

/** The places to look from: `{ name, from: [x, y, z], yaw }` in map units, from the .bsp's entities and the plan. */
export function eyeSpots(plan, map) {
  const k = plan.profile?.scale ?? 39.37, rooms = new Map(plan.rooms.map((s) => [s.id, s])), g = plan.goldsrc ?? {};
  const mid = (s) => [(s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2];
  const at = (x, z, y0) => { const X = x * k, Y = -z * k, f = floorUnder(map, [X, Y, y0 * k + 40]); return [Math.round(X), Math.round(Y), Math.round((f ?? y0 * k) + EYE)]; };
  const yaw = (from, x, z) => Math.round((Math.atan2(-z * k - from[1], x * k - from[0]) * 180) / Math.PI);
  const door = (a, b) => plan.doors.find((p) => p.axis !== "y" && ((p.a === a && p.b === b) || (p.a === b && p.b === a)));
  const inside = (d, s) => { const [cx, cz] = mid(s), dx = cx - d.x, dz = cz - d.z, l = Math.hypot(dx, dz) || 1; return [d.x + (dx / l) * (IN / k), d.z + (dz / l) * (IN / k)]; };
  const roomOf = (x, z) => plan.rooms.filter((s) => x >= s.box[0] && x <= s.box[2] && z >= s.box[1] && z <= s.box[3]).sort((a, b) => b.y0 - a.y0)[0];
  // where a view in a room looks: to the door on to the next room of the path, or on through the room from its door
  const onward = (s) => {
    const i = (plan.path ?? []).indexOf(s.id), next = i >= 0 ? door(s.id, plan.path[i + 1]) : null, came = i > 0 ? door(plan.path[i - 1], s.id) : null, [cx, cz] = mid(s);
    return next ? [next.x, next.z] : came ? [2 * cx - came.x, 2 * cz - came.z] : [s.box[2], cz];
  };
  const spots = [];
  const ents = map.entities.map(asObject);
  for (const e of ents.filter((x) => x.classname === "info_player_start")) {
    const o = e.origin.split(/\s+/).map(Number), a = (e.angles ?? "0 0 0").split(/\s+/).map(Number);
    spots.push({ name: "start", from: [o[0], o[1], o[2] - GOLDSRC.player.height / 2 + EYE], yaw: a[1] });
  }
  (plan.path ?? []).forEach((id, i) => {
    const s = rooms.get(id), d = i > 0 && door(plan.path[i - 1], id);
    if (!s || !d) return;
    const [x, z] = inside(d, s), from = at(x, z, d.y), [cx, cz] = mid(s);
    spots.push({ name: `path_${i}_${id}`, from, yaw: yaw(from, cx, cz) });
  });
  for (const e of ents.filter((x) => x.classname === "info_ms_checkpoint")) {
    const o = e.origin.split(/\s+/).map(Number), x = o[0] / k, z = -o[1] / k, s = roomOf(x, z);
    if (!s) continue;
    const from = at(x, z, s.y0), [tx, tz] = Math.hypot(mid(s)[0] - x, mid(s)[1] - z) > 1 ? mid(s) : onward(s);
    spots.push({ name: `checkpoint_${e.targetname ?? s.id}`, from, yaw: yaw(from, tx, tz) });
  }
  const fights = new Set([...plan.rooms.filter((s) => s.fight).map((s) => s.id), ...(g.arenas ?? []).map((a) => a.room)]);
  for (const id of fights) {
    const s = rooms.get(id);
    if (!s) continue;
    // at its middle, looking back at the door the path comes in by (where the fight is met), or onward
    const i = (plan.path ?? []).indexOf(id), came = i > 0 ? door(plan.path[i - 1], id) : null, [cx, cz] = mid(s), from = at(cx, cz, s.y0), [tx, tz] = came ? [came.x, came.z] : onward(s);
    spots.push({ name: `fight_${id}`, from, yaw: yaw(from, tx, tz) });
  }
  (g.bosses ?? []).forEach((b, n) => {
    const s = rooms.get(b.room);
    if (!s) return;
    const unit = plan.profile ? 1 / k : 1, bx = b.x !== undefined ? b.x * unit : mid(s)[0], bz = b.z !== undefined ? b.z * unit : mid(s)[1];
    const i = (plan.path ?? []).indexOf(s.id), d = i > 0 ? door(plan.path[i - 1], s.id) : plan.doors.find((p) => p.axis !== "y" && (p.a === s.id || p.b === s.id));
    const spot = at(bx, bz, s.y0);
    if (d) { const [x, z] = inside(d, s), from = at(x, z, d.y); spots.push({ name: `boss_${b.name ?? n}_approach`, from, yaw: yaw(from, bx, bz) }); spots.push({ name: `boss_${b.name ?? n}_spot`, from: spot, yaw: yaw(spot, d.x, d.z) }); }
    else spots.push({ name: `boss_${b.name ?? n}_spot`, from: spot, yaw: 0 });
  });
  return spots;
}

/** The captures (capture.mjs, with the viewer open on the sheet and its .bsp served). */
export async function captureBsp({ page, v, plan, bsp, games, dir }) {
  mkdirSync(dir, { recursive: true });
  const info = await page.evaluate(() => window.viewer.mapInfo());
  if (!info) throw new Error("the viewer has no compiled map (serve.mjs --bsp)");
  console.log(`  ${info.name}: ${info.compare ? (info.compare.ok ? "compare: PASS" : `compare: ${info.compare.faults.length} faults: ${info.compare.faults.join(" / ")}`) : "no sheet to compare"}`);
  const canvas = page.locator("#view canvas").first(), pairs = [];
  const shot = async (name) => { await page.waitForTimeout(200); const f = join(dir, `${name}.png`); await canvas.screenshot({ path: f }); console.log(`  compiled/${name}.png`); return f; };
  const both = async (name, js) => { const fs = []; for (const m of ["sheet", "compiled"]) { await v(`v.map('${m}'); ${js}`); fs.push(await shot(`${name}_${m}`)); } pairs.push(...fs); };
  const k = plan.profile?.scale ?? 39.37, U = (m) => Math.round(m * k);
  const lo = plan.rooms.reduce((b, s) => [Math.min(b[0], s.box[0]), Math.min(b[1], s.y0), Math.min(b[2], s.box[1])], [Infinity, Infinity, Infinity]);
  const hi = plan.rooms.reduce((b, s) => [Math.max(b[0], s.box[2]), Math.max(b[1], s.y0 + s.height), Math.max(b[2], s.box[3])], [-Infinity, -Infinity, -Infinity]);
  const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2, span = Math.max(hi[0] - lo[0], hi[2] - lo[2]);
  const whole = `v.view('3d'); v.camera3d([${lo[0] - span * 0.3}, ${span * 0.55}, ${hi[2] + span * 0.55}], [${cx}, ${lo[1] + 1}, ${cz}])`;

  // the figures (mannequins) left out: the compiled map has none, and the player's stands before the start's eye
  await v("v.cut(null); v.annotations(false); v.layer('figures', false); v.storey('all'); v.roofs(false); await v.textures('painted')");
  await both("whole", whole);
  await v(`v.map('both'); ${whole}`); await shot("whole_both");
  await v("v.map('differences'); await v.textures('flat'); v.annotations(false); v.view('iso')"); await shot("differences_iso");
  await v("v.view('floorplan')"); await shot("differences_plan");
  await v("await v.textures('painted')");
  const start = (plan.figures ?? []).find((f) => f.faction === "player");
  if (start) await both("walk_start", `v.walk.enter({ x: ${start.x}, y: ${start.y ?? 0}, z: ${start.z}, heading: ${start.heading ?? 0} })`);
  await v("v.walk.leave()");
  const levels = [...new Set(plan.rooms.map((s) => Math.round(s.y0 * 1000) / 1000))].sort((a, b) => a - b);
  // the plans and sections flat (the mock-up's colours, the map's textures' mean colours shaded by slope): shapes, not light
  await v("await v.textures('flat')");
  for (const [n, y] of levels.entries()) await both(`storey_${n}`, `v.roofs(false); v.view('floorplan'); v.cut(${y + IN / k})`);
  const stretches = pathStretches(plan);
  for (const [n, [a, b]] of stretches.entries()) await both(`section_${n}`, `v.cut(null); v.section([${a}], [${b}], ${lo[1] - 0.6}, ${hi[1] + 0.6})`);
  await v("v.cut(null); v.map('sheet'); v.layer('figures', true); v.view('3d')");
  smak(["pictures", ...pairs, "-o", join(dir, "pairs.png"), "--cols", "2"]);

  // the kit's own drawings of the map, and the views at a player's eye
  const gameArgs = games.flatMap((f) => ["--game", f]);
  smak(["map-storeys", bsp, "-o", join(dir, "kit_storeys.png"), "--z", levels.map((y) => U(y) + IN).join(",")]);
  for (const [n, [a, b]] of stretches.entries()) smak(["map-section", bsp, "-o", join(dir, `kit_section_${n}.png`), "--from", `${U(a[0])},${-U(a[1])}`, "--to", `${U(b[0])},${-U(b[1])}`]);
  const map = readBsp(readFileSync(bsp)), eyes = [];
  for (const s of eyeSpots(plan, map)) {
    const f = join(dir, `eye_${s.name}.png`);
    if (smak(["map-view", bsp, "-o", f, "--from", s.from.join(","), "--yaw", String(s.yaw), "--pitch", "-6", "--no-labels", "--entities", "none", ...gameArgs])) eyes.push(f);
  }
  if (eyes.length) smak(["pictures", ...eyes, "-o", join(dir, "eyes.png"), "--cols", "3"]);
  console.log(`Compiled captures in ${dir}`);
}
