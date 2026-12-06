// Forge viewer (Babylon): the sheet's framings and copy. A framing is a named camera view
// ("framings" in the sheet; docs/maps.md, "Framings") to always look at and capture the same thing:
//   { "id": "chapel", "from": [35, 1.7, 31], "toward": [25, 1, 27], "storey": "all", "roofs": true }
//   { "id": "basement", "view": "floorplan", "toward": [10, 0, 20], "zoom": 2.5, "storey": "basement" }
// 3D (the usual): from where and to where it looks. Plan and iso: the centre point and the zoom (1 = the whole place).
// storey (all), roofs (yes) and annotations (as they are) are optional. "Save framing" copies the current view as a
// line like this, to paste in the sheet or in the chat. It knows nothing of the engine: viewer.js gives it go() and current().
// framingFaults also runs in Node (test/framings.mjs, capture.mjs --framings).
export const FRAMING_VIEWS = ["3d", "floorplan", "iso"];
/** How long the notice of what was copied stays on screen (ms). */
export const NOTICE_MS = 6000;

const three = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const r1 = (x) => Math.round(x * 10) / 10;

/** What is wrong in a sheet's framings (texts "framings[i] id: ..."). storeys: the plan's storey keys (scene.js,
 *  storeysOf), or null to not look at them (in Node it is not known which storeys the viewer draws). */
export function framingFaults(sheet, storeys = null) {
  const f = [], seen = new Set(), list = sheet.framings ?? [];
  if (!Array.isArray(list)) return ["framings: must be a list"];
  list.forEach((e, i) => {
    const where = `framings[${i}]${e?.id ? ` ${e.id}` : ""}`;
    if (typeof e?.id !== "string" || !/^[a-z0-9_]+$/.test(e.id)) f.push(`${where}: no id (lowercase letters, digits and _)`);
    else if (seen.has(e.id)) f.push(`${where}: repeated id`);
    seen.add(e?.id);
    const v = e?.view ?? "3d";
    if (!FRAMING_VIEWS.includes(v)) f.push(`${where}: view "${v}" (${FRAMING_VIEWS.join(", ")})`);
    if (!three(e?.toward)) f.push(`${where}: "toward" must be [x, y, z]`);
    if (v === "3d") {
      if (!three(e?.from)) f.push(`${where}: "from" must be [x, y, z]`);
      else if (three(e.toward) && Math.hypot(...e.from.map((x, k) => x - e.toward[k])) < 0.1) f.push(`${where}: "from" and "toward" are the same point`);
    } else if (!(Number.isFinite(e?.zoom) && e.zoom > 0)) f.push(`${where}: in ${v}, "zoom" > 0`);
    if (e?.storey !== undefined && (typeof e.storey !== "string" || (storeys && e.storey !== "all" && !storeys.includes(e.storey)))) f.push(`${where}: storey "${e.storey}" is not there${storeys ? ` (${["all", ...storeys].join(", ")})` : ""}`);
    for (const k of ["roofs", "annotations"]) if (e?.[k] !== undefined && typeof e[k] !== "boolean") f.push(`${where}: "${k}" is true or false`);
    for (const k of Object.keys(e ?? {})) if (!["id", "view", "from", "toward", "zoom", "storey", "roofs", "annotations", "note"].includes(k)) f.push(`${where}: "${k}" is not known`);
  });
  return f;
}

/** The sheet line of a view ({ view, from, toward, zoom, storey, roofs, annotations }), with a decimetre. */
export function framingLine(a, id = "new_one") {
  const e = { id };
  if (a.view !== "3d") { e.view = a.view; e.toward = a.toward.map(r1); e.zoom = Math.round(a.zoom * 100) / 100; }
  else { e.from = a.from.map(r1); e.toward = a.toward.map(r1); }
  e.storey = a.storey;
  if (!a.roofs) e.roofs = false;
  if (a.annotations === false) e.annotations = false;
  return JSON.stringify(e).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/,(?=-?\d)/g, ", ").replace(/^\{/, "{ ").replace(/\}$/, " }");
}

/** Shows a text for a while in #notice (top left of the view; it can be selected). */
export function notify(text) {
  const a = document.getElementById("notice");
  a.textContent = text; a.style.display = "block";
  clearTimeout(notify.t); notify.t = setTimeout(() => { a.style.display = "none"; }, NOTICE_MS);
}
/** Copies to the clipboard and says so (if it cannot be copied, it stays in the notice to be selected). */
export async function copyText(text) {
  let good = true;
  try { await navigator.clipboard.writeText(text); } catch { good = false; }
  notify(`${good ? "Copied" : "Could not copy; select it"}: ${text}`);
  return good;
}

/** The "Framing" selector and the "Save framing" button. go(e): sets view e; current(): the current view. */
export function createFramings({ go: go, current: current }) {
  const sel = document.getElementById("framing");
  let list = [];
  sel.addEventListener("change", () => { const e = list.find((x) => x.id === sel.value); if (e) go(e); });
  document.getElementById("b-framing").addEventListener("click", () => copyText(framingLine(current())));
  return {
    /** Fills the selector with the sheet's good framings; returns the faults (and notifies them). */
    set(sheet, storeys) {
      const faults = sheet ? framingFaults(sheet, storeys) : [];
      const bad = new Set(faults.map((t) => t.match(/^framings\[(\d+)\]/)?.[1]).filter(Boolean).map(Number));
      list = (sheet?.framings ?? []).filter((_, i) => !bad.has(i));
      const before = sel.value; // when forging again (another seed, editing) the one that was there stays
      sel.innerHTML = "";
      sel.append(new Option("—", ""), ...list.map((e) => new Option(e.id, e.id)));
      sel.value = list.some((e) => e.id === before) ? before : "";
      sel.disabled = !list.length;
      if (faults.length) notify(`Bad framings in the sheet (left out of the list): ${faults.join("; ")}`);
      return faults;
    },
    list: () => list,
    go: (id) => { const e = list.find((x) => x.id === id); if (!e) return false; sel.value = id; go(e); return true; },
    line: () => framingLine(current()),
    release: () => { sel.value = ""; },
  };
}
