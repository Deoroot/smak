#!/usr/bin/env node
// The forge's command (docs/FORGE.md). `smak` cannot reach a pack (the kit never imports one), so the pack has its own.
//
//   node packs/forge/bin.mjs forge <sheet> [--seed N] [--out plan.json]      the plan, as JSON
//   node packs/forge/bin.mjs check <sheet> [--seed N]                        every check: PASS or FAIL
//   node packs/forge/bin.mjs view [<sheet>] [--port 8765]                    the viewer in the browser (Ctrl+C ends it)
//   node packs/forge/bin.mjs capture <sheet> [capture.mjs's options]         the viewer's pictures (--dir, --framings...)
//   node packs/forge/bin.mjs compare <sheet> <place.bsp|place.map> [--seed N] [--json] [--marks out.json]
//        the sheet against what was compiled (compare.mjs): rooms, doors, entities and the walk, FAULT and NOTE lines
//   node packs/forge/bin.mjs map <sheet> -o place.map [--seed N] [--game <folder> ...] [--no-props] [--no-detail]
//                                [--force] [--engine xash|goldsrc] [--compile [--fast] [--threads N] [--out place.bsp]]
//        the place as a GoldSrc map: forged, checked (a sheet that fails is not written unless --force), written in
//        Valve 220, looked over with the kit's checkPlan against the .wad files of the --game folders (the mod's own
//        first, then valve) and the range of --engine (xash's 8000 by default), and with --compile compiled with VHLT
//        (VHLT_DIR) and the .bsp checked: map-check for Xash, the walk test (map-reach) and compare.mjs against the
//        sheet (its faults and notes printed). A map that breaks the
//        engine's limits (goldsrc.mjs LIMITS) fails and is not compiled. A sheet is a path to a .json or a name in packs/forge/sheets.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { forge, loadSheet, writePlan } from "./sheets.mjs";
import { check } from "./checks.mjs";
import { planToMap } from "./export-map.mjs";
import { writeMap } from "../../make/maps/source.mjs";
import { checkPlan, wadTextureNames } from "../../check/maps/plan.mjs";
import { compileMap, compileSummary } from "../../make/maps/compile.mjs";
import { compare, readPlace, gameFiles } from "./compare.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), KIT = resolve(HERE, "..", "..");
const USAGE = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//   ") || l.startsWith("//        ")).map((l) => l.slice(3)).join("\n");
const args = process.argv.slice(2);
const fail = (said) => { console.error(said); process.exit(1); };
const command = args.shift();
const option = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const flag = (k) => { const i = args.indexOf(k); if (i >= 0) args.splice(i, 1); return i >= 0; };
const many = (k) => { const out = []; for (let i = args.indexOf(k); i >= 0; i = args.indexOf(k)) out.push(args.splice(i, 2)[1]); return out; };
const node = (script, rest) => { const r = spawnSync(process.execPath, [join(HERE, script), ...rest], { stdio: "inherit" }); process.exit(r.status ?? 1); };

if (command === "forge") {
  const seed = Number(option("--seed", 1)), out = option("--out", null), sheet = args[0] ?? fail(USAGE);
  const plan = forge(loadSheet(sheet), seed), to = out ?? join(process.cwd(), "out", "forge", `${basename(sheet, ".json")}.plan.json`);
  writePlan(plan, to);
  console.log(`${plan.name} (seed ${seed}) -> ${to}`);
} else if (command === "check") node("checks.mjs", args);
else if (command === "view") node("serve.mjs", args);
else if (command === "capture") node("capture.mjs", args);
else if (command === "compare") node("compare.mjs", args);
else if (command === "map") {
  const seed = Number(option("--seed", 1)), out = option("-o", null), bspOut = option("--out", null), games = many("--game");
  const force = flag("--force"), compile = flag("--compile"), fast = flag("--fast"), props = !flag("--no-props"), detail = !flag("--no-detail"), threads = option("--threads", undefined), engine = option("--engine", "xash");
  const sheet = args[0];
  if (!sheet || !out) fail(USAGE);
  const plan = forge(loadSheet(sheet), seed);
  const bad = check(plan).filter((c) => !c.ok);
  for (const c of bad) console.log(`  FAULT ${c.id}: ${c.faults.slice(0, 3).join(" / ")}`);
  if (bad.length && !force) fail(`FAIL: the sheet fails ${bad.map((c) => c.id).join(", ")}: no map written (--force writes it all the same)`);
  // the .wad files of the --game folders, the textures' sizes (for the fit) and the static models' boxes (clip "auto")
  const { wads, sizes, modelBox } = gameFiles(games);
  const { map, facts, warnings, errors, wads: names } = planToMap(plan, { wads, props, detail, sizes, modelBox });
  const missing = names.filter((n) => !wads[n]);
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, writeMap(map));
  for (const f of facts) console.log(`  ${f}`);
  for (const w of warnings) console.log(`  WARN: ${w}`);
  for (const e of errors) console.log(`  ERROR: ${e}`);
  console.log(`wrote ${out}`);
  if (errors.length) fail(`FAIL: the map breaks ${errors.length} of the engine's limits: not compiled`);
  if (missing.length) fail(`FAIL: ${missing.join(", ")} not found in the --game folders: the map names textures from it`);
  const textures = names.flatMap((n) => wadTextureNames(readFileSync(wads[n])));
  const looked = checkPlan(map, { textures, engine });
  for (const w of looked.warnings) console.log(`  plan warning: ${w}`);
  for (const e of looked.errors) console.log(`  plan ERROR: ${e}`);
  if (looked.errors.length) fail(`FAIL: checkPlan found ${looked.errors.length} errors: not compiled`);
  if (!compile) { console.log(`PASS: ${out} written and looked over (${bad.length ? "forced past " + bad.length + " failing checks" : "every check passed"})`); process.exit(0); }
  const result = compileMap(out, { wads: names.map((n) => wads[n]), fast, out: bspOut ?? undefined, ...(threads !== undefined ? { threads: Number(threads) } : {}) });
  console.log(compileSummary(result));
  if (result.leak) console.log(`  LEAK from ${JSON.stringify(result.leak.entity)} at ${JSON.stringify(result.leak.at)}`);
  if (!result.bsp) fail(`FAIL: the compile wrote no .bsp`);
  const smak = (rest) => { const r = spawnSync(process.execPath, [join(KIT, "bin", "smak.mjs"), ...rest], { encoding: "utf8" }); const lines = (r.stdout ?? "").trim().split("\n"), last = lines.filter((l) => /^(PASS|FAIL)\b/.test(l)).pop() ?? lines.pop(); console.log(`  smak ${rest[0]}: ${last}`); return r.status === 0; };
  const ok = [smak(["map-check", result.bsp, "--engine", "xash", ...games.flatMap((g) => ["--game", g])]), smak(["map-reach", result.bsp])].every(Boolean);
  // the compiled map against the sheet (compare.mjs): what the export and the compiler made of it
  const held = compare(plan, readPlace(result.bsp), { file: result.bsp, made: { sizes, modelBox, props, detail } });
  for (const f of held.faults) console.log(`  compare FAULT ${f}`);
  for (const n of held.notes) console.log(`  compare NOTE  ${n}`);
  for (const w of held.warnings) console.log(`  compare WARN  ${w}`);
  console.log(`  compare: ${held.ok ? "PASS: the map is the sheet's place" : `FAIL: ${held.faults.length} faults against the sheet`}`);
  const all = ok && held.ok && !result.leak;
  console.log(all ? `PASS: ${result.bsp} compiled with no leak; map-check, map-reach and compare pass` : `FAIL: ${result.bsp}: ${result.leak ? "a leak; " : ""}see the lines above`);
  process.exit(all ? 0 : 1);
} else fail(USAGE);
