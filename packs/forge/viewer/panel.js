// The forge viewer, the left panel and the tabs: one place per tab, the seed (Forge, Random), the sun's hour, the
// layers that are shown and the list of checks (tick / cross; clicking a cross points at the culprit in red).
// It knows nothing about three.js: it tells viewer.js through the functions it receives.
import { LAYERS } from "../layers.mjs";

const el = (t, c, txt) => { const x = document.createElement(t); if (c) x.className = c; if (txt !== undefined) x.textContent = txt; return x; };
function box(title) { const f = el("fieldset"); f.append(el("legend", "", title)); return f; }

/**
 * Builds the panel in #panel and the tabs in #tabs.
 * notices: { forge_it(seed), place(name), layer(key, on), hour(h), culprit(text), retry?(on) } (without retry,
 * its checkbox does not appear)
 * Returns { seed(n), activePlace(name), layers(state), checks(results), busy(on) }.
 */
export function createPanel({ places, place, seed, hour, layers, retry = false }, notices) {
  // ── tabs: one place each; clicking the open one again = another seed (as in Habitat Forge) ──
  const tabs = document.getElementById("tabs");
  const buttons = new Map();
  for (const l of places) {
    const b = el("button", "tab", l.replace(/_/g, " "));
    b.addEventListener("click", () => (b.classList.contains("on") ? notices.forge_it(randomSeed()) : notices.place(l)));
    tabs.append(b); buttons.set(l, b);
  }
  const panel = document.getElementById("panel");
  panel.innerHTML = "";

  // ── scene: seed ──
  const sceneBox = box("Scene");
  const row = el("div", "row");
  const input = el("input"); input.id = "seed"; input.type = "number"; input.min = "1"; input.value = seed;
  row.append(el("label", "", "Seed"), input);
  const forgeButton = el("button", "", "Forge"), randomButton = el("button", "", "Random");
  forgeButton.id = "b-forge_it"; randomButton.id = "b-random";
  const randomSeed = () => 1 + Math.floor(Math.random() * 99999);
  forgeButton.addEventListener("click", () => notices.forge_it(Math.max(1, Math.floor(Number(input.value) || 1))));
  randomButton.addEventListener("click", () => notices.forge_it(randomSeed()));
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") forgeButton.click(); });
  const seedButtons = el("div", "row"); seedButtons.append(forgeButton, randomButton);
  sceneBox.append(row, seedButtons);
  if (notices.retry) {
    // seed retry (retry.mjs): off by default, to see a bad seed fail while the sheet is being made
    const l = el("label", "mark"), c = el("input"); c.type = "checkbox"; c.id = "retry"; c.checked = retry;
    c.title = "If the seed does not pass the checks, try the derived ones and keep the first that passes (as when exporting)";
    c.addEventListener("change", () => notices.retry(c.checked));
    l.append(c, document.createTextNode("Retry seed (as when exporting)")); sceneBox.append(l);
  }
  sceneBox.append(el("div", "note", "The floor plan is fixed; the seed changes enemies, figures, loot and the clutter. Click the open tab for another seed."));

  // ── light: the hour moves the sun ──
  const lightBox = box("Sun");
  const hourRow = el("div", "row");
  const slider = el("input"); slider.type = "range"; slider.min = "5"; slider.max = "21"; slider.step = "0.25"; slider.value = hour; slider.id = "hour";
  const hourShown = el("span", "value");
  const setHour = (h) => { hourShown.textContent = `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`; };
  setHour(hour);
  slider.addEventListener("input", () => { const h = Number(slider.value); setHour(h); notices.hour(h); });
  hourRow.append(el("label", "", "Hour"), slider, hourShown);
  lightBox.append(hourRow);

  // ── layers ──
  const layersBox = box("Layers");
  const ticks = new Map();
  for (const [k, text] of LAYERS) {
    const l = el("label", "mark"), c = el("input"); c.type = "checkbox"; c.checked = layers[k] !== false; c.dataset.layer = k;
    c.addEventListener("change", () => notices.layer(k, c.checked));
    l.append(c, document.createTextNode(text)); layersBox.append(l); ticks.set(k, c);
  }

  // ── checks ──
  const checksBox = box("Checks");
  const list = el("div", "checks"); list.id = "checks";
  checksBox.append(list);
  panel.append(sceneBox, lightBox, layersBox, checksBox);

  return {
    seed(n) { input.value = n; },
    activePlace(name) { for (const [l, b] of buttons) b.classList.toggle("on", l === name); },
    layers(state) { for (const [k, c] of ticks) c.checked = state[k] !== false; },
    busy(on) { for (const b of [forgeButton, randomButton]) b.disabled = on; },
    /** results: [{ id, ok, faults, where }] from checks.mjs. Each fault can be clicked; those with a place (where),
     *  with a diamond, take you to their mark in the viewer. */
    checks(results) {
      list.innerHTML = "";
      for (const r of results) {
        const d = el("div", r.ok ? "comp ok" : "comp bad");
        d.append(el("span", "mark_sign", r.ok ? "✔" : "✘"), document.createTextNode(` ${r.id}${r.ok ? "" : ` (${r.faults.length})`}`));
        list.append(d);
        const withPlace = new Set((r.where ?? []).map((d) => d.text));
        for (const t of r.ok ? [] : r.faults.slice(0, 6)) {
          const x = el("div", withPlace.has(t) ? "fault spot" : "fault", t);
          x.title = withPlace.has(t) ? "Click: points at the culprit in red and takes the camera to its mark" : "Click: points at the culprit in red";
          x.addEventListener("click", () => { list.querySelectorAll(".fault.on").forEach((o) => o.classList.remove("on")); x.classList.add("on"); notices.culprit(t); });
          list.append(x);
        }
        if (r.faults.length > 6) list.append(el("div", "note", `... and ${r.faults.length - 6} more`));
      }
    },
  };
}
