// The forge: seed retry. If the plan of a seed does not pass the checks (a fallen bench that covers a
// door, an enemy stuck in a prop...), derived seeds are tried, always the same ones in the same order, and the first
// plan that passes is kept. If none passes, the fault is not bad luck but the sheet's: the attempt with the fewest faults is returned,
// with "fromSheet" and the checks that fail in every attempt (what has to be fixed).
// Retrying is done in the viewer when asked; the game loads the finished .glb and does not forge.
// The place's versions (versions.mjs) do their own per version and per visit, with the same list of seeds.
// No Node in it: it also runs in the viewer.

import { forge } from "./forge.mjs";
import { check } from "./checks.mjs";

/** How many seeds are tried at most (the requested one and the derived ones). Each attempt costs ~0.8 s in the monastery. */
export const ATTEMPTS = 8;

/** The seed of attempt k (0 = the requested one). Deterministic: the same request always gives the same list. */
export function derivedSeed(seed, k) {
  if (k === 0) return seed;
  return 1 + (Math.imul(seed, 2654435761) + Math.imul(k, 40503) >>> 0) % 999999;
}

/**
 * Forges the sheet with the requested seed and, if it does not pass, with the derived ones. Returns { plan, results, retry }:
 * retry = { requested, used, discarded: [{ seed, faults: [id] }], fromSheet, common: [id] } (common: the
 * checks that failed in every attempt, only if fromSheet). The plan also carries plan.retry.
 */
export function forgeGood(sheet, seed, { attempts: attempts = ATTEMPTS } = {}) {
  const discarded = [];
  let best = null;
  for (let k = 0; k < Math.max(1, attempts); k += 1) {
    const s = derivedSeed(seed, k);
    const plan = forge(structuredClone(sheet), s);
    const results = check(plan);
    const bad = results.filter((r) => !r.ok).map((r) => r.id);
    if (!bad.length) return done(plan, results, { requested: seed, used: s, discarded: discarded, fromSheet: false, common: [] });
    discarded.push({ seed: s, faults: bad });
    if (!best || bad.length < best.bad.length) best = { plan, results, bad };
  }
  const common = discarded[0].faults.filter((id) => discarded.every((d) => d.faults.includes(id)));
  return done(best.plan, best.results, { requested: seed, used: best.plan.seed, discarded: discarded.filter((d) => d.seed !== best.plan.seed), fromSheet: true, common: common });
}

function done(plan, results, retry) {
  plan.retry = retry;
  return { plan, results: results, retry: retry };
}

/** A line for the viewer and the console: "seed 7 → 9 (2 discarded)", or why the sheet is at fault. */
export function retryText(r) {
  if (!r) return "";
  if (r.fromSheet) return `seed ${r.requested}: none of ${r.discarded.length + 1} passes; the sheet is at fault (${r.common.join(", ") || "different faults in each"})`;
  return r.used === r.requested ? `seed ${r.requested}` : `seed ${r.requested} → ${r.used} (${r.discarded.length} discarded)`;
}

// command line, Node only:  node retry.mjs monastery [--seed 1]
// Says which seed would be used and why each one was discarded; PASS if any passes, FAIL if the sheet is at fault.
const ARGV = globalThis.process?.argv;
if (ARGV?.[1] && (await import("node:url")).fileURLToPath(import.meta.url) === ARGV[1]) {
  const { loadSheet } = await import("./sheets.mjs");
  const argv = ARGV.slice(2);
  const i = argv.indexOf("--seed");
  const seed = i >= 0 ? Number(argv.splice(i, 2)[1]) : 1;
  const { retry: r } = forgeGood(loadSheet(argv[0] ?? "monastery"), seed);
  console.log(retryText(r));
  for (const d of r.discarded) console.log(`  discarded ${d.seed}: ${d.faults.join(", ")}`);
  console.log(r.fromSheet ? "FAIL: no seed passes; fix the sheet" : "PASS");
  process.exit(r.fromSheet ? 1 : 0);
}
