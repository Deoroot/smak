// Browser part of the test of what the forge's format can do (the Node part is test/format.mjs), in the sampler
// (packs/forge/sheets/sampler.json): secret door, trapdoor between stacked rooms (loft, three-storey lookout) and
// rooms underground (cellar at y0 -4 with its way down), as the Babylon viewer shows them:
//   - the "Storey" selector lists the plan's storeys: basement, ground, upper, upper 2;
//   - the house has no ceiling of its own (the loft's floor is it); the trapdoor is drawn (lid, underside and ladder);
//   - walking from the cellar towards the secret door one passes into the hideout.
//   node test/format-viewer.mjs [--seed-faults]
// --seed-faults: the sampler without the new things (no loft, underground or high lookout; the secret door, open).
// Each check has to fail. Ends with PASS or FAIL.
// Not ported from the original: the check of the glb export (the secret door's and the trapdoor's extras), because the
// glb export is not ported.
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSheet } from "../sheets.mjs";
import { serve, viewerUrl } from "../serve.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const seedFaults = process.argv.includes("--seed-faults");
let faults = 0;
const ok = (cond, text) => {
  const good = seedFaults ? !cond : cond;
  if (!good) faults += 1;
  console.log(`  ${good ? "ok" : "FAULT"}: ${seedFaults ? `(seeded, it has to fail) ${text}` : text}`);
};
const fixed = (cond, text) => { if (!cond) faults += 1; console.log(`  ${cond ? "ok" : "FAULT"}: ${text}`); };

const sheet = () => loadSheet("sampler");

const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const srv = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(viewerUrl(srv.address().port, "sampler", 1));
  await page.waitForFunction("window.VIEWER_READY === true", null, { timeout: 180000 });
  if (seedFaults) {
    // the sampler without what is tested: no rooms underground or above the house and the low lookout, no trapdoors
    const h = sheet(), out = new Set(h.rooms.filter((s) => s.y0 < 0 || s.y0 >= 4.2).map((s) => s.id));
    h.rooms = h.rooms.filter((s) => !out.has(s.id));
    h.doors = h.doors.filter((p) => !out.has(p.a) && !out.has(p.b) && p.type !== "trapdoor");
    for (const p of h.doors) if (p.type === "secret") p.type = "open";
    await page.evaluate((x) => window.viewer.forgeSheet(x, 1), h);
  }

  const storeys = await page.evaluate(() => [...document.querySelectorAll("#storey option")].map((o) => o.value));
  ok(storeys.join() === "all,basement,ground,upper,upper2", `the "Storey" selector: ${storeys.join(", ")}`);

  const drawing = await page.evaluate(() => {
    const v = window.viewer, ms = v.meshes();
    const of = (type, id) => ms.filter((m) => { for (let x = m.o; x; x = x.parent) if (x.metadata?.entity?.type === type && x.metadata.entity.id === id) return true; return false; });
    const tr = v.plan.doors.find((p) => p.type === "trapdoor" && p.a === "house");
    return { trapdoor: tr ? of("door", tr.id).length : 0, houseCeiling: of("room", "house").filter((m) => m.md.ceiling).length, rooms: v.plan.rooms.length };
  });
  ok(drawing.trapdoor >= 4 && drawing.houseCeiling === 0, `the trapdoor is drawn (${drawing.trapdoor} meshes) and the house has no ceiling of its own (${drawing.houseCeiling})`);

  // walk from the cellar towards the secret door (in the wall x = 4, to the west): one passes into the hideout
  const walked = await page.evaluate(() => {
    const v = window.viewer, p = v.plan.doors.find((q) => q.type === "secret");
    if (!p) return { room: null };
    const a = v.walk;
    a.enter({ x: p.x + 2, y: p.y, z: p.z, heading: 270 }); // from the cellar (to the east), towards the west
    a.steps(240, { forward: true }, false);
    const e = a.state(); a.leave();
    return { room: v.plan.rooms.find((s) => e.x > s.box[0] && e.x < s.box[2] && e.z > s.box[1] && e.z < s.box[3] && Math.abs(e.y - s.y0) < 0.5)?.id ?? null, z: e.z };
  });
  ok(walked.room === "hideout", `walking towards the secret door one passes into the hideout (ends in ${walked.room}, z ${walked.z?.toFixed(2)})`);

  fixed(errors.length === 0, `no errors in the page${errors.length ? `: ${errors.join("; ")}` : ""}`);
} catch (e) {
  faults += 1;
  console.log(`  FAULT: ${e.message ?? e}`);
} finally {
  await browser.close();
  srv.close();
}
console.log(faults ? `FAIL: ${faults} checks` : "PASS");
process.exit(faults ? 1 : 0);
