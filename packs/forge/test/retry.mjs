// Test of the forge's seed retry (packs/forge/retry.mjs):
//   - the derived seeds are always the same, whole numbers, >= 1 and different;
//   - with a tight sheet (14 boxes of 2.5 m in the store: some seeds close the passage and others do not; since the
//     loose props look at the room, forge.mjs watching the room, those of 1.2 m no longer fail with any seed), seed 1
//     does not pass, the retry gives another that does, always the same one, and notes the discarded one with its why;
//   - with a sheet that fails with any seed (the upper gallery's window at 5.2) it says the sheet is at fault and which
//     check fails in all the attempts.
// Not ported from the original: its part 4 (the export with the retry, exportar.mjs), because the glb export for the
// game is not part of this pack.
//   node test/retry.mjs [--seed-faults]
// --seed-faults: without retry (a single attempt): the tight sheet with seed 1 has to fail.
// Ends with PASS or FAIL.
import { loadSheet } from "../sheets.mjs";
import { check } from "../checks.mjs";
import { forgeGood, derivedSeed, ATTEMPTS } from "../retry.mjs";

const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  const good = seedFaults ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults ? `(seeded, it has to fail) ${text}` : text}`);
};
const fixed = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };

/** The tight sheet: the store with 14 boxes of 2.5 m (with seed 1 they close the passage; with others they do not). */
function tight() {
  const l = loadSheet("monastery");
  const p = l.rooms.flatMap((s) => s.props ?? []).find((q) => q.gen === "scattered" && q.type === "box");
  p.n = 14; p.size = [2.5, 1, 2.5];
  return l;
}
const attempts = seedFaults ? 1 : ATTEMPTS;

// 1) derived seeds
const list = Array.from({ length: ATTEMPTS }, (_, k) => derivedSeed(1, k));
fixed(list[0] === 1 && list.every((s) => Number.isInteger(s) && s >= 1) && new Set(list).size === list.length, `seeds derived from 1: ${list.join(", ")}`);
fixed(JSON.stringify(list) === JSON.stringify(Array.from({ length: ATTEMPTS }, (_, k) => derivedSeed(1, k))), "the derived ones are always the same");

// 2) the tight sheet: seed 1 fails by itself; the retry finds another
fixed(check(forgeGood(tight(), 1, { attempts: 1 }).plan).some((r) => !r.ok), "the tight sheet does not pass with seed 1 alone (if it passes, the test proves nothing)");
const a = forgeGood(tight(), 1, { attempts: attempts }), b = forgeGood(tight(), 1, { attempts: attempts });
const badA = check(a.plan).filter((r) => !r.ok).map((r) => r.id);
ok(!a.retry.fromSheet && badA.length === 0, `with retry it passes: ${a.retry.requested} → ${a.retry.used}${badA.length ? ` (fails ${badA.join(", ")})` : ""}`);
ok(a.retry.used !== 1 && a.plan.seed === a.retry.used && a.retry.discarded[0]?.seed === 1 && a.retry.discarded[0].faults.length > 0, `notes the discarded one: ${JSON.stringify(a.retry.discarded)}`);
fixed(a.retry.used === b.retry.used && JSON.stringify(a.plan) === JSON.stringify(b.plan), "the same request gives the same plan");
const base = forgeGood(loadSheet("monastery"), 1);
fixed(base.retry.used === 1 && base.retry.discarded.length === 0, "with the usual sheet, seed 1 passes without a retry");

// 3) a sheet that is bad with any seed: the sheet is at fault
const bad = loadSheet("monastery");
bad.doors.find((q) => q.type === "window" && q.a === "upper_gallery").y = 5.2;
const m = forgeGood(bad, 1);
fixed(m.retry.fromSheet && m.retry.common.includes("parapet") && m.retry.discarded.length === ATTEMPTS - 1, `the window at 5.2 fails with all: ${m.retry.fromSheet ? `the sheet's fault, common ${m.retry.common.join(", ")}` : "not seen"}`);

console.log(faults ? `FAIL: ${faults} checks failed` : seedFaults ? "PASS: every seeded fault is seen" : "PASS: the seed retry holds");
process.exit(faults ? 1 : 0);
