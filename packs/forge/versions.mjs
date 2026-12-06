// The forge: versions of a place. The floor plan is fixed; what the player brings to the site (difficulty, commission, event)
// decides the version: which entrance it uses, which rooms and passages are open, which enemies, bosses and loot there are. The server
// picks a version and a visit (one of the baked entry seeds) and everyone in the group gets the same ones.
// No Node in it: it also runs in the viewer.
//
// In the sheet:
//   "entrances": ["path", ...]       the rooms one can enter through (by default, only "entrance")
//   "versions": [
//     { "id": "normal", "name": "..." },                     the first is the usual one (with the requested seed)
//     { "id": "hard", "name": "...", "note": "...",
//       "doors": { "cloister-spacing": "collapsed",               by "a-b" (in either order) or by the "id" of the
//                    "x-y": { "type": "barred", "from": "x" } },   door; types: open, arch, broken, grille,
//                                                                       barred, walled_up, collapsed, secret
//                                                                       (a trapdoor is plan: it does not change)
//       "rooms": { "infirmary": { "closed": true, "fight": "large", "loot": 2 } },   what is not plan
//       "props": { "refectory": [ { "gen": "splinters", "door": "kitchen" } ] },        generators that are added
//       "fights": { "enemies": { "mid": 4 } },                                       merged with the sheet's
//       "bosses": [ { "room": "church", "type": "provisional" } ],              with "x", "z", "heading": there (if not, at random)
//   in "rooms" of a version, what was dragged in the viewer (viewer/edit.js; they count in "fight" and "loot"):
//       "rooms": { "refectory": { "fixed_enemies": [ { "x": 3, "z": 4, "heading": 90 } ], "fixed_loot": [ { "x": 1, "z": 2 } ] } }
//       "entrance": "path", "start": { "x": 0, "z": 0, "heading": 90 },  another entrance from "entrances" and where one starts
//       "exits": [...], "path": [...], "loops": [...], "shortcut": null }  if closing a passage breaks what was declared
//   ]
//
// Each version is forged with its seed (the first, the requested one; the others, mixed with its id) and its retry; the
// shape pieces always come from the requested seed, so that the masonry is the same in all. It is forged in
// visit mode (forge with "visit": all props before the enemies), so its plan is not the one of forge(sheet, n)
// plainly: the masonry is the same, the props and enemies are not. Then each version
// bakes VISITS entry seeds (enemies, bosses, loot, figures; the props still), each with its retry.

import { forge } from "./forge.mjs";
import { check } from "./checks.mjs";
import { derivedSeed, ATTEMPTS } from "./retry.mjs";

/** Entry seeds baked per version (the server picks one at each entry). */
export const VISITS = 4;
/** Door types a version can set. */
export const DOOR_TYPES = ["open", "arch", "broken", "grille", "barred", "walled_up", "collapsed", "secret", "gate"];
/** What a version cannot touch in a room: it is the floor plan. */
const FLOOR_PLAN = ["id", "type", "box", "y0", "height", "shapes", "floorplan", "gallery", "climb", "mat", "sky", "lights"];
/** Keys a version can carry. */
const KEYS = ["id", "name", "note", "doors", "rooms", "props", "fights", "bosses", "entrance", "start", "exits", "path", "loops", "shortcut"];

/** The versions of the sheet (without the block, just one: "normal", which is the sheet as it is). */
export function versionList(sheet) {
  return sheet.versions?.length ? sheet.versions : [{ id: "normal" }];
}

/** Index of the door a key names: "a-b" (in either order) or the door's id in the sheet. */
function doorOf(sheet, key) {
  const byId = sheet.doors.findIndex((p) => p.id === key);
  if (byId >= 0) return byId;
  const [a, b] = key.split("-");
  const i = sheet.doors.findIndex((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  return i >= 0 && sheet.doors.findIndex((p, k) => k > i && ((p.a === a && p.b === b) || (p.a === b && p.b === a))) < 0 ? i : -1;
}

/** The faults of a version against its sheet (without forging): names that do not exist, floor plan touched, odd keys. */
export function versionFaults(sheet, v) {
  const f = [], rooms = new Set(sheet.rooms.map((s) => s.id)), where = `versions.${v.id ?? "?"}`;
  if (!v.id) f.push("a version without an id");
  for (const k of Object.keys(v)) if (!KEYS.includes(k)) f.push(`${where}: do not know what "${k}" is`);
  for (const [k, t] of Object.entries(v.doors ?? {})) {
    const i = doorOf(sheet, k), type = typeof t === "string" ? t : t?.type;
    if (i < 0) f.push(`${where}.doors: there is not exactly one door "${k}"`);
    else if (sheet.doors[i].type === "trapdoor") f.push(`${where}.doors.${k}: a trapdoor is floor plan, it does not change with the version`);
    if (!DOOR_TYPES.includes(type)) f.push(`${where}.doors.${k}: unknown type "${type}"`);
    if (type === "barred" && !(typeof t === "object" && rooms.has(t.from))) f.push(`${where}.doors.${k}: a barred door says from which room it opens ("from")`);
  }
  for (const [id, change] of Object.entries(v.rooms ?? {})) {
    if (!rooms.has(id)) f.push(`${where}.rooms: room "${id}" does not exist`);
    for (const k of Object.keys(change ?? {})) if (FLOOR_PLAN.includes(k)) f.push(`${where}.rooms.${id}.${k}: it is the floor plan, it does not change with the version`);
  }
  for (const id of Object.keys(v.props ?? {})) if (!rooms.has(id)) f.push(`${where}.props: room "${id}" does not exist`);
  for (const j of v.bosses ?? []) if (!rooms.has(j.room)) f.push(`${where}.bosses: room "${j.room}" does not exist`);
  // fixed things (enemies, loot, boss with a place) in a room the version closes would never be seen
  for (const s of sheet.rooms) {
    const c = { ...s, ...v.rooms?.[s.id] }, boss = (v.bosses ?? []).some((j) => j.room === s.id && Number.isFinite(j.x));
    if (c.closed && (c.fixed_enemies?.length || c.fixed_loot?.length || boss)) f.push(`${where}.rooms.${s.id}: has fixed enemies, loot or boss and the version closes it`);
  }
  const entrances = sheet.entrances ?? [sheet.entrance];
  if (v.entrance && !entrances.includes(v.entrance)) f.push(`${where}.entrance: "${v.entrance}" is not in "entrances" (${entrances.join(", ")})`);
  if (v.start && !v.entrance) f.push(`${where}.start: only with another "entrance"`);
  return f;
}

/** The sheet with a version applied: a normal sheet (forge knows nothing of versions), with "version" = its id. */
export function applyVersion(sheet, id) {
  const v = versionList(sheet).find((x) => x.id === id);
  if (!v) throw new Error(`there is no version "${id}" (there is: ${versionList(sheet).map((x) => x.id).join(", ")})`);
  const f = versionFaults(sheet, v);
  if (f.length) throw new Error(f.join("; "));
  const h = structuredClone(sheet);
  delete h.versions;
  h.version = v.id;
  for (const [k, t] of Object.entries(v.doors ?? {})) {
    const p = h.doors[doorOf(sheet, k)];
    const next = typeof t === "string" ? { type: t } : t;
    delete p.from;
    Object.assign(p, next);
  }
  const room = new Map(h.rooms.map((s) => [s.id, s]));
  for (const [id, change] of Object.entries(v.rooms ?? {})) Object.assign(room.get(id), structuredClone(change));
  for (const [id, gens] of Object.entries(v.props ?? {})) room.get(id).props = [...(room.get(id).props ?? []), ...structuredClone(gens)];
  for (const j of v.bosses ?? []) {
    room.get(j.room).boss = j.type ?? "provisional";
    if (Number.isFinite(j.x) && Number.isFinite(j.z)) room.get(j.room).boss_at = { x: j.x, z: j.z, heading: j.heading ?? 0 };
  }
  if (v.fights) h.fights = { ...h.fights, ...v.fights, enemies: { ...h.fights?.enemies, ...v.fights.enemies } };
  for (const k of ["exits", "path", "loops", "shortcut"]) if (k in v) h[k] = structuredClone(v[k]);
  if (v.entrance && v.entrance !== sheet.entrance) {
    h.entrance = v.entrance;
    h.figures = (h.figures ?? []).filter((x) => x.faction !== "player");
    h.figures.unshift({ faction: "player", room: v.entrance, pose: "standing", ...structuredClone(v.start ?? {}), note: `start of version ${v.id}` });
  }
  return h;
}

/** Seed of a version: the first uses the requested one (its plan is the usual one); the others, mixed with its id. */
export function versionSeed(seed, id, index) {
  if (index === 0) return seed;
  let h = 0x811c9dc5;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return 1 + ((Math.imul(seed, 2654435761) ^ h) >>> 0) % 999999;
}

/** First seed that passes (the requested one and its derived ones): { plan, results, retry } as retry.mjs. */
function firstGood(attempt, seed, attempts) {
  const discarded = [];
  let best = null;
  for (let k = 0; k < Math.max(1, attempts); k += 1) {
    const s = derivedSeed(seed, k), plan = attempt(s), results = check(plan);
    const bad = results.filter((r) => !r.ok).map((r) => r.id);
    if (!bad.length) return { plan, results: results, retry: { requested: seed, used: s, discarded: discarded, fromSheet: false, common: [] } };
    discarded.push({ seed: s, faults: bad });
    if (!best || bad.length < best.bad.length) best = { plan, results, bad, s };
  }
  const common = discarded[0].faults.filter((id) => discarded.every((d) => d.faults.includes(id)));
  return { plan: best.plan, results: best.results, retry: { requested: seed, used: best.s, discarded: discarded.filter((d) => d.seed !== best.s), fromSheet: true, common: common } };
}

/**
 * Forges a version: its seed with retry (props; pieces of the requested one) and VISITS entry seeds, each
 * with its retry. Returns { id, plan, results, retry, visits: [{ plan, results, retry }], ok }.
 * plan is the version's one without a visit (what the viewer sees); each visit brings its whole plan (enemies, loot...).
 */
export function forgeVersion(sheet, id, seed = 1, { visits: visits = VISITS, attempts: attempts = ATTEMPTS } = {}) {
  const index = versionList(sheet).findIndex((x) => x.id === id);
  const h = applyVersion(sheet, id);
  // the base is forged as a visit (with its own visit seed): that way its props are those of all the visits
  const base = firstGood((s) => forge(structuredClone(h), s, { pieces: seed, visit: s }), versionSeed(seed, id, index), attempts);
  const sv = base.plan.seed;
  const list = [];
  for (let k = 0; k < visits; k += 1) {
    list.push(firstGood((e) => forge(structuredClone(h), sv, { pieces: seed, visit: e }), derivedSeed(sv, 100 + k), attempts));
  }
  const ok = !base.retry.fromSheet && list.every((x) => !x.retry.fromSheet);
  return { id, plan: base.plan, results: base.results, retry: base.retry, visits: list, ok };
}

/** All the versions of the sheet. Returns { versions: [forgeVersion...], faults: [text], ok }. */
export function forgeVersions(sheet, seed = 1, options = {}) {
  const list = versionList(sheet), faults = [];
  const ids = list.map((v) => v.id);
  for (const id of ids.filter((x, i) => ids.indexOf(x) !== i)) faults.push(`version "${id}" repeated`);
  for (const v of list) faults.push(...versionFaults(sheet, v));
  if (faults.length) return { versions: [], faults: faults, ok: false };
  const versions = list.map((v) => forgeVersion(sheet, v.id, seed, options));
  for (const v of versions) {
    if (v.retry.fromSheet) faults.push(`version ${v.id}: no seed passes (${v.retry.common.join(", ") || "different faults"})`);
    v.visits.forEach((x, k) => { if (x.retry.fromSheet) faults.push(`version ${v.id}, visit ${k}: no seed passes (${x.retry.common.join(", ") || "different faults"})`); });
  }
  return { versions: versions, faults: faults, ok: faults.length === 0 };
}

/** One line per version: "normal: seed 1, 4 visits (1 retried) PASS". */
export function versionsText(r) {
  return r.versions.map((v) => {
    const re = v.visits.filter((x) => x.retry.used !== x.retry.requested).length;
    const seedText = v.retry.used === v.retry.requested ? `seed ${v.retry.used}` : `seed ${v.retry.requested} → ${v.retry.used}`;
    return `${v.id}: ${seedText}, ${v.visits.length} visits${re ? ` (${re} retried)` : ""} ${v.ok ? "PASS" : "FAIL"}`;
  });
}

// command line, Node only:  node versions.mjs monastery [--seed 1] [--visits 4]
const ARGV = globalThis.process?.argv;
if (ARGV?.[1] && (await import("node:url")).fileURLToPath(import.meta.url) === ARGV[1]) {
  const { loadSheet } = await import("./sheets.mjs");
  const argv = ARGV.slice(2);
  const option = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? Number(argv.splice(i, 2)[1]) : d; };
  const seed = option("--seed", 1), visits = option("--visits", VISITS);
  const t0 = Date.now();
  const r = forgeVersions(loadSheet(argv[0] ?? "monastery"), seed, { visits: visits });
  for (const t of versionsText(r)) console.log(`  ${t}`);
  for (const t of r.faults) console.log(`  FAULT: ${t}`);
  console.log(`${r.ok ? "PASS" : "FAIL"} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  process.exit(r.ok ? 0 : 1);
}
