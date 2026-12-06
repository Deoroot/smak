// Forge viewer (Babylon): the place's versions (../versions.mjs). A box in the panel with the version
// ("—" is the sheet as it is, as always), the visit (the version's base or one of the baked entry seeds)
// and a button that forges and checks all the versions with their visits (what the export will do) and says PASS or FAIL
// for each. In the address: &version=hard&visit=2.
import { applyVersion, forgeVersion, forgeVersions, versionList, versionsText, VISITS } from "../versions.mjs";
import { forge } from "../forge.mjs";
import { check } from "../checks.mjs";

/**
 * A version's plan and checks (visit null: the base). Forges only the visits up to the one asked for.
 * fixed { base, visit, retry } (when editing, the seeds that came out before): it forges with them, without retry,
 * so that a drag that leaves something wrong says so in the panel instead of jumping to another seed and moving
 * everything else.
 */
export function versionPlan(sheet, id, seed, visit = null, fixed = null) {
  if (fixed) {
    const plan = forge(applyVersion(sheet, id), fixed.base, { pieces: seed, visit: fixed.visit });
    plan.retry = fixed.retry;
    return { plan, results: check(plan) };
  }
  const r = forgeVersion(sheet, id, seed, { visits: visit === null ? 0 : visit + 1 });
  const x = visit === null ? r : r.visits[visit];
  x.plan.retry = x.retry;
  return { plan: x.plan, results: x.results };
}

/** Does the sheet have that version? (when changing place, the other's version does not apply). */
export const hasVersion = (sheet, id) => !!sheet.versions?.some((v) => v.id === id);

/** All the versions with their visits: the lines of versionsText and the faults. */
export function checkAll(sheet, seed) {
  const r = forgeVersions(sheet, seed);
  return { ok: r.ok, lines: [...versionsText(r), ...r.faults] };
}

const el = (tag, className = "", text = "") => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };

/**
 * The "Version" box, behind the "Scene" one. notices: { version(id | null, visit | null), all_checks() → { ok, lines } }.
 * Returns { set(sheet, id, visit) } to redo the lists when mounting.
 */
export function createVersionSelector(notices) {
  const f = el("fieldset"), legend = el("legend", "", "Version");
  const selV = el("select"), selVisit = el("select"), bAll = el("button", "", "Check all"), output = el("div", "note");
  selV.id = "version"; selVisit.id = "visit"; bAll.id = "b-versions"; output.id = "versions-result";
  selV.title = "The place's version (difficulty, commission): which doors and rooms are open, enemies, bosses and loot";
  selVisit.title = "base: the version with its seed; 1..n: the baked entry seeds (the server picks one on each entry)";
  const row1 = el("div", "row"), row2 = el("div", "row");
  row1.append(el("label", "", "Version"), selV);
  row2.append(el("label", "", "Visit"), selVisit);
  f.append(legend, row1, row2, bAll, output,
    el("div", "note", "\"—\" is the sheet as it is. With a version, the masonry is the same and doors, open rooms, enemies, bosses and loot change."));
  const read = () => [selV.value || null, selV.value && selVisit.value !== "" ? Number(selVisit.value) : null];
  selV.addEventListener("change", () => { selVisit.value = ""; selVisit.disabled = !selV.value; notices.version(...read()); });
  selVisit.addEventListener("change", () => notices.version(...read()));
  bAll.addEventListener("click", () => {
    output.textContent = "forging all...";
    setTimeout(() => { const r = notices.all_checks(); output.innerHTML = ""; for (const t of r.lines) output.append(el("div", /FAIL|no seed/.test(t) ? "comp bad" : "comp ok", t)); }, 20);
  });
  const panel = document.getElementById("panel");
  panel.insertBefore(f, panel.children[1] ?? null);
  return {
    set(sheet, id, visit) {
      selV.innerHTML = "";
      selV.append(new Option("—", ""));
      for (const v of sheet.versions?.length ? versionList(sheet) : []) selV.append(new Option(v.name ? `${v.id}: ${v.name}` : v.id, v.id));
      selV.value = id ?? "";
      selVisit.innerHTML = "";
      selVisit.append(new Option("base", ""));
      for (let k = 0; k < VISITS; k += 1) selVisit.append(new Option(String(k + 1), String(k)));
      selVisit.value = visit === null ? "" : String(visit);
      selVisit.disabled = !id;
      f.style.display = sheet.versions?.length ? "" : "none";
    },
  };
}
