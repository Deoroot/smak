// Forge viewer (Babylon): the inspector on the right (which sheet rule what was clicked comes from and how much more
// comes from it) and its legend. It is the old viewer's, unchanged: it knows nothing of the engine. With the clicked point
// (state.point), its row and "Copy": a line with what was clicked, where and its rule (lineOf), to paste in the chat or in a note.
import { copyText } from "./framings.js";
const LABELS = { room: "Room", door: "Door", prop: "Prop", enemy: "Enemy", figure: "Figure", loot: "Loot", piece: "Piece", light: "Light", surroundings: "Surroundings" };
export const prefix = (rule) => rule.split(" ")[0];

/** The [key, value] rows of an entity. */
function rows(e) {
  const d = e.data, r = [];
  const f = (k, v) => { if (v !== undefined && v !== null && v !== "") r.push([k, String(v)]); };
  if (e.type === "room") {
    const [x0, z0, x1, z1] = d.box, wd = x1 - x0, ln = z1 - z0;
    f("name", d.name); f("id", d.id); f("type", d.type); f("function", d.purpose); f("state", d.state); f("game", d.play); f("signal", d.sign);
    f("fight", d.fight); f("calm", d.calm && "yes"); f("closed", d.closed && "yes"); f("loot", d.loot); f("notes", d.notes);
    f("size", `${wd.toFixed(1)} x ${ln.toFixed(1)} x ${d.height} m (${(wd * ln).toFixed(0)} m²)`);
    f("floor height", `y = ${d.y0} m`); f("open sky", d.sky && "yes"); f("gallery", d.gallery && `${d.gallery} m`);
    f("rises", d.climb && `${d.climb.rise} m, from ${d.climb.from} to ${d.climb.to}`);
  } else if (e.type === "surroundings") {
    for (const [k, v] of d.rows ?? []) f(k, v);
  } else if (e.type === "door") {
    f("id", d.id); f("type", d.type); f("joins", `${d.a} - ${d.b}`); f("opens from", d.from); f("size", `${d.width} x ${d.height} m, threshold y = ${d.y}`);
    f("wall", d.axis === "x" ? `plane x = ${d.x}` : `plane z = ${d.z}`); f("position", `x ${d.x}, z ${d.z}`);
  } else if (e.type === "prop") {
    f("type", d.type); f("room", d.room); f("size", `${d.w} x ${d.h} x ${d.d} m`); f("position", `${d.x.toFixed(1)}, ${d.y.toFixed(1)}, ${d.z.toFixed(1)}`); f("turn", `${d.turn.toFixed(0)}º`);
  } else if (e.type === "light") {
    f("source", d.source); f("room", d.room); f("error", d.error);
    if (!d.error) { f("energy", d.energy); f("range", `${d.range} m`); f("position", `${d.x.toFixed(1)}, ${d.y.toFixed(1)}, ${d.z.toFixed(1)}`); f("on", d.object?.on); f("object", d.object ? "" : "none"); }
  } else if (e.type === "exit") {
    f("type", d.type === "village" ? "village (back to Vigilia)" : d.type === "descent" ? "descent (next layer)" : d.type); f("room", d.room); f("error", d.error);
    if (d.box) f("zone", `x ${d.box[0].toFixed(1)}..${d.box[2].toFixed(1)}, z ${d.box[1].toFixed(1)}..${d.box[3].toFixed(1)}, y ${d.box[4].toFixed(1)}..${d.box[5].toFixed(1)}`);
  } else if (e.type === "piece") {
    f("shape", d.shape); f("part", d.part); f("room", d.room); f("solid", d.type); f("outside the room", d.outside);
  } else {
    f("room", d.room); f("side", e.type === "enemy" ? "enemy" : d.faction); f("group", d.group); f("leader", d.leader ? "yes" : undefined); f("pose", d.pose); f("faces", d.heading !== undefined && `${d.heading.toFixed(0)}º (0 = north, 90 = east)`);
    f("position", `${d.x.toFixed(1)}, ${d.y.toFixed(1)}, ${d.z.toFixed(1)}`); f("note", d.note);
  }
  return r;
}

const xyz = (p) => p.map((v) => v.toFixed(1)).join(", ");
/** The line of what was clicked: "prop overturned_cart · room path · at -28.8, 0.0, 4.6 · clicked at ... · rule ...". */
export function lineOf(sel, point) {
  const d = sel.data, name = { room: d.id, door: d.id, prop: d.type, piece: d.part, light: d.source, exit: d.id, enemy: d.type ?? sel.id, figure: d.faction ?? sel.id }[sel.type] ?? sel.id;
  const r = [`${sel.type} ${name}`];
  if (d.room && sel.type !== "room") r.push(`room ${d.room}`);
  if ([d.x, d.y, d.z].every(Number.isFinite) && sel.type !== "door") r.push(`at ${xyz([d.x, d.y, d.z])}`);
  if (sel.type === "door") r.push(`joins ${d.a} - ${d.b}, at x ${d.x}, z ${d.z}, threshold y ${d.y}`);
  if (point) r.push(`clicked at ${xyz(point)}`);
  if (sel.rule) r.push(`rule ${sel.rule}`);
  return r.join(" · ");
}

/** Fills the inspector (#inspector). state: { sel, red, faultText }; same: those of the same rule. */
export function inspect(state, same) {
  const p = document.getElementById("inspector");
  p.innerHTML = "";
  const sel = state.sel;
  const el = (t, c, txt) => { const x = document.createElement(t); if (c) x.className = c; if (txt !== undefined) x.textContent = txt; return x; };
  if (!sel) {
    p.append(el("h2", "", "Inspector"), el("div", "note", "Click a room, door, prop, figure or loot: here is the sheet rule it comes from, and everything that same rule made is highlighted. A ✘ in the panel points out the culprit in red."));
  } else {
    p.append(el("h2", "", `${LABELS[sel.type]}${sel.type === "room" ? ": " + sel.data.name : sel.type === "door" ? ": " + sel.id : ""}`));
    const t = el("table");
    const all = rows(sel);
    if (state.point) all.push(["clicked at", xyz(state.point)]);
    for (const [k, v] of all) { const tr = el("tr"); tr.append(el("td", "", k), el("td", "", v)); t.append(tr); }
    const b = el("button", "", "Copy"); b.id = "b-copy"; b.title = "Copies a line with what was clicked, where and its rule";
    b.addEventListener("click", () => copyText(lineOf(sel, state.point)));
    p.append(t, b, el("div", "note", "Rule (where it comes from):"), el("div", "rule", sel.rule || "(no rule)"));
    if (state.red) p.append(el("div", "note", `In red: the culprit of the fault "${state.faultText}".`));
    else {
      const count = {};
      for (const e of same) count[LABELS[e.type]] = (count[LABELS[e.type]] ?? 0) + 1;
      const rest = Object.entries(count).map(([k, n]) => `${k} ${n}`).join(", ");
      p.append(el("div", "note", same.length ? `Highlighted in yellow, what comes from the same rule ("${prefix(sel.rule)}"): ${same.length} more (${rest}).` : `Nothing else comes from the rule "${prefix(sel.rule)}".`));
    }
  }
  const legend = el("div", "legend");
  const row = (c, txt, dash) => { const s = el("span", "sw"); s.style.borderTopColor = c; if (dash) s.style.borderTopStyle = "dashed"; const d = el("div"); d.append(s, document.createTextNode(txt)); legend.append(d); };
  row("#ffc21a", "main path (with steps)"); row("#19d9e6", "loops", true); row("#ffffff", "passages between rooms"); row("#ff2bd6", "sightlines (from - to)"); row("#ff2a2a", "fight room");
  row("#b3261e", "enemy"); row("#6b5640", "monk"); row("#2f7fdc", "player (start)");
  p.append(legend);
}
