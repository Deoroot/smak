// The forge: from a place's sheet (a .json in packs/forge/sheets/) to a mock-up plan: rooms with their box, doors in
// their walls, props by the state of each room, enemies, loot and views.
//   node sheets.mjs monastery [--seed 1] [--out out/forge/monastery.plan.json]
// The work is in forge.mjs (no Node, it also runs in the viewer); here the sheet is only read and the plan written.
// The checks are in checks.mjs; this only builds.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { forge } from "./forge.mjs";

export * from "./forge.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Reads a sheet: a path ending in .json, or a bare name looked up in packs/forge/sheets/. */
export function loadSheet(name) {
  const path = name.endsWith(".json") ? name : join(HERE, "sheets", `${name}.json`);
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Writes the plan as JSON (the viewer and the tests read it). */
export function writePlan(plan, path) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(plan, null, 1)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const option = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; };
  const seed = Number(option("--seed", 1));
  const name = argv.find((a) => !a.startsWith("--")) ?? "monastery";
  const out = option("--out", null) ?? join(process.cwd(), "out", "forge", `${basename(name, ".json")}.plan.json`);
  const plan = forge(loadSheet(name), seed);
  writePlan(plan, out);
  console.log(`${plan.name} (seed ${seed}) → ${out}`);
  console.log(plan.measures);
}
