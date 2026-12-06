// Forge viewer (Babylon): editing by hand ("Edit" button; docs/maps.md, "Editing in the viewer"). With it on, what has
// a fixed place in the sheet is dragged and written to the sheet:
//   - wall doors: along the wall they share ("at", 0..1); trapdoors: over the floor they share ("at": [fx, fz]);
//   - wall lights (torches): along their wall ("at");
//   - the sheet's figures (n = 1): within their room ("x", "z"); Q / E (or ↺ ↻) turn their "heading";
//   - props placed by hand ("gen": "placed", forge.mjs): within their room ("x", "z"); Q / E turn their "turn".
// A prop from a generator (wall, scattered, rows) is turned into a placed one with "Pin" (its group gives one less:
// the others of that group, and those that come after in the random draw, are placed once again). All of that is the
// layout: only with version "—". Enemies, boss and loot belong to the version being seen, and only to it
// ("versions[i].rooms.<room>.fixed_enemies" and "fixed_loot", "versions[i].bosses[j].x/z/heading"; with no versions in
// the sheet, in the room): the one the seed placed becomes fixed when dragged (or with "Pin") and counts in its fight /
// loot, in all the version's visits. Each change forges and checks again on release; they stay pending (Undo, Ctrl+Z)
// until "Write to the sheet", which sends them to serve.mjs (POST /sheet/<name>, sheet-text.mjs: only those values of
// the file change).
import { B, md } from "./engine.js";
import { applyToSheet } from "../sheet-text.mjs";
import { sharedWall, TRAPDOOR } from "../forge.mjs";
import { notify } from "./framings.js";

/** Degrees per Q / E press; rounding of x, z (m) and of "at". */
export const KEY_TURN = 15, GRID = 0.05, ALONG_STEP = 0.005;
/** How far from the walls what is moved within a room stays (m), and a corner light ("at"). */
const ROOM_MARGIN = 0.3, LIGHT_MARGIN = 0.03;
/** What each generator leaves if the sheet does not say n (as in forge.mjs). */
const DEFAULT_N = { wall: 3, scattered: 3, rows: 2 };

const round = (v, p) => Number((Math.round(v / p) * p).toFixed(4));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const boxOf = (s) => ({ x0: s.box[0], z0: s.box[1], x1: s.box[2], z1: s.box[3] });

/** ctx: { scene, canvas, camera, entityOf, plan(), place(), base(place): the sheet as read, redo(): forges again with
 *  what was edited, written(place, sheet): after writing, notify(): draw again }. */
export function createEdit(ctx) {
  const actions = new Map(); // sheet name → [{ text, ops }]
  let active = false, drag = null, sel = null;
  const changesBox = document.getElementById("changes");
  const listOf = (l = ctx.place()) => actions.get(l) ?? [];
  const sheetOf = (l = ctx.place()) => (listOf(l).length ? applyToSheet(structuredClone(ctx.base(l)), listOf(l).flatMap((a) => a.ops)) : null);
  const sheetNow = () => sheetOf() ?? ctx.base(ctx.place());
  const roomIndex = (h, id) => h.rooms.findIndex((s) => s.id === id);

  /**
   * Where the list `key` (fixed_enemies, fixed_loot) of a room goes: in the version being seen (a sheet without
   * versions: in the room itself). { id, list (the one that counts now), path (the list's, if it is already its own),
   * create(fresh) → ops (if it is not: it is put whole at the deepest level that already exists) }. null if the sheet
   * has versions and none is being seen.
   */
  function target(h, roomId, key) {
    const base = h.rooms.find((s) => s.id === roomId), id = ctx.version?.() ?? null;
    let path, obj, keys;
    if (h.versions?.length) {
      const vi = id ? h.versions.findIndex((v) => v.id === id) : -1;
      if (vi < 0) return null;
      path = ["versions", vi]; obj = h.versions[vi]; keys = ["rooms", roomId, key];
    } else { path = ["rooms", roomIndex(h, roomId)]; obj = base; keys = [key]; }
    let o = obj, r = [...path];
    for (let i = 0; i < keys.length; i += 1) {
      if (o?.[keys[i]] === undefined) {
        const rest = keys.slice(i + 1), path2 = [...r, keys[i]];
        // what is not its own is worth what the sheet has (a version without the list uses the room's)
        return { id, list: base[key] ?? [], path: null, create: (fresh) => [{ op: "put", route: path2, value: rest.reduceRight((v, k) => ({ [k]: v }), fresh) }] };
      }
      o = o[keys[i]]; r.push(keys[i]);
    }
    return { id, list: o, path: r, create: null };
  }
  const turned = (r, g) => (((Math.round((r ?? 0) + g)) % 360) + 360) % 360;

  /** Enemies, boss and loot: they go in the version being seen (target); the one the seed placed becomes fixed when dragged. */
  function ofVersion(e, h, inRoom) {
    const d = e.data, s = ctx.plan().rooms.find((q) => q.id === d.room);
    if (e.type === "enemy" && d.boss) {
      const id = ctx.version?.(), vi = id ? (h.versions ?? []).findIndex((v) => v.id === id) : -1;
      const j = vi >= 0 ? (h.versions[vi].bosses ?? []).findIndex((q) => q.room === d.room) : -1;
      if (j < 0) return null;
      const path = ["versions", vi, "bosses", j], boss = h.versions[vi].bosses[j];
      return { kind: "boss", version: id, move(x, z) { const [xx, zz] = inRoom(s, x, z); return { x: xx, z: zz, ops: [{ op: "put", route: [...path, "x"], value: xx }, { op: "put", route: [...path, "z"], value: zz }, { op: "put", route: [...path, "heading"], value: Math.round(boss.heading ?? d.heading ?? 0) }] }; },
        turn: (g) => [{ op: "put", route: [...path, "heading"], value: turned(boss.heading ?? d.heading, g) }] };
    }
    const key = e.type === "enemy" ? "fixed_enemies" : "fixed_loot", dst = target(h, d.room, key);
    if (!dst) return null;
    const fresh = (x, z) => (key === "fixed_loot" ? { x, z } : { x, z, heading: Math.round(d.heading ?? 0) });
    const m = new RegExp(`^rooms\\.\\w+\\.${key}\\[(\\d+)\\]$`).exec(d.rule ?? "");
    if (m) { // already fixed: its element is changed
      const k = Number(m[1]), change = (fields) => (dst.path ? Object.entries(fields).map(([c, v]) => ({ op: "put", route: [...dst.path, k, c], value: v })) : dst.create(dst.list.map((q, i) => (i === k ? { ...q, ...fields } : q))));
      return { kind: "fixed", version: dst.id, move(x, z) { const [xx, zz] = inRoom(s, x, z); return { x: xx, z: zz, ops: change({ x: xx, z: zz }) }; },
        turn: key === "fixed_loot" ? undefined : (g) => change({ heading: turned(dst.list[k].heading, g) }) };
    }
    // placed by the seed: when dragged (or with "Pin", where it is) it is added to the fixed ones and counts in its fight / loot
    const add = (q) => (dst.path ? [{ op: "add", route: dst.path, value: q }] : dst.create([...dst.list, q]));
    return { kind: "loose_one", version: dst.id, pinOnMove: true, move(x, z) { const [xx, zz] = inRoom(s, x, z); return { x: xx, z: zz, ops: add(fresh(xx, zz)) }; },
      pin: add(fresh(round(d.x, GRID), round(d.z, GRID))) };
  }

  /** Why it cannot be moved (for the box): null if it can or it is not for editing. */
  function whyNot(e) {
    if (!e || editable(e)) return null;
    const withVersions = !!sheetNow().versions?.length;
    if ((e.type === "enemy" || e.type === "loot") && withVersions && !ctx.version?.()) return "enemies, bosses and loot go with the version: pick one above";
    if (ctx.version?.() && ["door", "light", "figure", "prop"].includes(e.type)) return "the layout is edited with version \"—\" (the sheet as it is)";
    return null;
  }

  /** What can be done with an entity: { move(x, z) → { x, z, ops } | null, turn(d) → ops | null, pin → ops | null }. */
  function editable(e) {
    if (!e) return null;
    const h = sheetNow(), plan = ctx.plan(), d = e.data;
    const room = (id) => plan.rooms.find((s) => s.id === id);
    const inRoom = (s, x, z) => { const c = boxOf(s); return [clamp(round(x, GRID), c.x0 + ROOM_MARGIN, c.x1 - ROOM_MARGIN), clamp(round(z, GRID), c.z0 + ROOM_MARGIN, c.z1 - ROOM_MARGIN)]; };
    if (e.type === "enemy" || e.type === "loot") return ofVersion(e, h, inRoom);
    if (ctx.version?.()) return null; // with a version, not the layout (its indices are not the sheet's)
    let m;
    if (e.type === "door" && (m = /^doors\[(\d+)\]/.exec(e.rule))) {
      const i = Number(m[1]), A = boxOf(room(d.a)), Bc = boxOf(room(d.b));
      if (d.axis === "y") {
        const ox0 = Math.max(A.x0, Bc.x0), ox1 = Math.min(A.x1, Bc.x1), oz0 = Math.max(A.z0, Bc.z0), oz1 = Math.min(A.z1, Bc.z1);
        const tw = d.width ?? TRAPDOOR.width, tl = d.length ?? TRAPDOOR.length;
        return { kind: "trapdoor", move(x, z) {
          const xx = clamp(x, ox0 + tw / 2 + 0.1, ox1 - tw / 2 - 0.1), zz = clamp(z, oz0 + tl / 2 + 0.1, oz1 - tl / 2 - 0.1);
          const at = [round((xx - ox0) / (ox1 - ox0), ALONG_STEP), round((zz - oz0) / (oz1 - oz0), ALONG_STEP)];
          return { x: xx, z: zz, ops: [{ op: "put", route: ["doors", i, "at"], value: at }] };
        } };
      }
      const w = sharedWall(A, Bc);
      if (!w || d.on) return null;
      return { kind: "door", move(x, z) {
        const t = clamp(w.axis === "x" ? z : x, w.t0 + d.width / 2, w.t1 - d.width / 2), at = round((t - w.t0) / (w.t1 - w.t0), ALONG_STEP);
        return { x: w.axis === "x" ? w.fixed : t, z: w.axis === "x" ? t : w.fixed, ops: [{ op: "put", route: ["doors", i, "at"], value: at }] };
      } };
    }
    if (e.type === "light" && d.wall && (m = /^rooms\.(\w+)\.lights\[(\d+)\]/.exec(e.rule))) {
      const when = roomIndex(h, m[1]), c = boxOf(room(m[1])), longX = d.wall.side === "n" || d.wall.side === "s";
      return { kind: "light", move(x, z) {
        const at = clamp(round(longX ? (x - c.x0) / (c.x1 - c.x0) : (z - c.z0) / (c.z1 - c.z0), ALONG_STEP), LIGHT_MARGIN, 1 - LIGHT_MARGIN);
        return { x: longX ? c.x0 + at * (c.x1 - c.x0) + (d.x - d.wall.x) : d.x, z: longX ? d.z : c.z0 + at * (c.z1 - c.z0) + (d.z - d.wall.z), ops: [{ op: "put", route: ["rooms", when, "lights", Number(m[2]), "at"], value: at }] };
      } };
    }
    if (e.type === "figure" && (m = /^figures\[(\d+)\]/.exec(e.rule)) && (h.figures[Number(m[1])].n ?? 1) === 1) {
      const i = Number(m[1]), s = room(d.room);
      return { kind: "figure", move(x, z) { const [xx, zz] = inRoom(s, x, z); return { x: xx, z: zz, ops: [{ op: "put", route: ["figures", i, "x"], value: xx }, { op: "put", route: ["figures", i, "z"], value: zz }] }; },
        turn: (g) => [{ op: "put", route: ["figures", i, "heading"], value: (((Math.round((h.figures[i].heading ?? d.heading ?? 0) + g)) % 360) + 360) % 360 }] };
    }
    if (e.type === "prop" && (m = /^rooms\.(\w+)\.props\[(\d+)\] (\w+)/.exec(e.rule))) {
      const when = roomIndex(h, m[1]), gi = Number(m[2]), g = h.rooms[when].props[gi], s = room(m[1]);
      if (m[3] === "placed") {
        const path = ["rooms", when, "props", gi];
        return { kind: "prop", move(x, z) { const [xx, zz] = inRoom(s, x, z); return { x: xx, z: zz, ops: [{ op: "put", route: [...path, "x"], value: xx }, { op: "put", route: [...path, "z"], value: zz }] }; },
          turn: (a) => [{ op: "put", route: [...path, "turn"], value: (((Math.round((g.turn ?? 0) + a)) % 360) + 360) % 360 }] };
      }
      if (!(m[3] in DEFAULT_N)) return null;
      const key = m[3] === "rows" ? "rows" : "n", n = g[key] ?? DEFAULT_N[m[3]];
      const placed = { gen: "placed", type: d.type, x: round(d.x, GRID), z: round(d.z, GRID), turn: Math.round(d.turn), size: [d.w, d.h, d.d], front: d.front, fallen: d.fallen || undefined };
      return { kind: "generated", pin: [{ op: "put", route: ["rooms", when, "props", gi, key], value: Math.max(0, n - 1) }, { op: "add", route: ["rooms", when, "props"], value: placed }] };
    }
    return null;
  }

  function commit(text, ops) {
    if (!ops?.length) return false;
    actions.set(ctx.place(), [...listOf(), { text: text, ops }]);
    ctx.redo(); drawBox();
    return true;
  }
  function undo() {
    const l = listOf();
    if (!l.length) return false;
    actions.set(ctx.place(), l.slice(0, -1));
    ctx.redo(); drawBox();
    return true;
  }
  async function write() {
    const l = ctx.place(), ops = listOf(l).flatMap((a) => a.ops);
    if (!ops.length) return { ok: false, motif: "nothing to write" };
    let r;
    try { r = await (await fetch(`/sheet/${l}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops }) })).json(); }
    catch (e) { r = { ok: false, motif: String(e.message ?? e) }; }
    if (r.ok) { const h = sheetOf(l); actions.delete(l); ctx.written(l, h); notify(`Written to sheet ${l}.json: ${ops.length} changes.`); }
    else notify(`The sheet was not written: ${r.motif}`);
    drawBox();
    return r;
  }
  const nameOf = (e) => `${e.type} ${e.data.boss ? "boss" : e.data.type ?? e.data.faction ?? e.data.source ?? (e.data.room ? `of ${e.data.room}` : e.id)}`;
  const verb = (ed) => (ed.pinOnMove ? `pin in ${ed.version ?? "the sheet"} and move` : ed.version ? `move in ${ed.version}` : "move");
  function turn(degrees) { const ed = editable(sel); const ops = ed?.turn?.(degrees); return ops ? commit(`turn${ed.version ? ` in ${ed.version}` : ""} ${nameOf(sel)} ${degrees > 0 ? "+" : ""}${degrees}º`, ops) : false; }
  function pin() { const ed = editable(sel); return ed?.pin ? commit(`pin${ed.version ? ` in ${ed.version}` : ""} ${nameOf(sel)}`, ed.pin) : false; }
  /** Moves an entity to (x, z) as if it were dragged (the tests and the mouse). */
  function move(e, x, z) { const ed = editable(e); const r = ed?.move?.(x, z); return r ? commit(`${verb(ed)} ${nameOf(e)} to ${r.x.toFixed(2)}, ${r.z.toFixed(2)}`, r.ops) : false; }

  // ── the changes box (bottom right of the view) ──
  function drawBox() {
    changesBox.style.display = active ? "block" : "none";
    if (!active) return;
    changesBox.innerHTML = "";
    const el = (t, txt, f) => { const x = document.createElement(t); if (txt !== undefined) x.textContent = txt; if (f) x.addEventListener("click", f); return x; };
    const ed = editable(sel), why = whyNot(sel), where = ed?.version ? `in version ${ed.version}` : "in the sheet";
    const what = !ed ? "" : ed.kind === "generated" ? "placed by a generator; \"Pin\" leaves it placed by hand"
      : ed.kind === "loose_one" ? `placed by the seed; dragging it (or "Pin", where it is) fixes it ${where}, in all its visits`
        : `drag${ed.turn ? "; Q / E turn" : ""}${ed.kind === "fixed" || ed.kind === "boss" ? ` (${where})` : ""}`;
    changesBox.append(el("b", "Edit"), el("div", ed ? `${nameOf(sel)}: ${what}` : why ? `${nameOf(sel)}: ${why}`
      : ctx.version?.() ? `Version ${ctx.version()}: drag an enemy, the boss or loot.` : "Drag a door, a torch, a figure from the sheet, a placed prop, an enemy or loot."));
    const row = el("div");
    if (ed?.turn) row.append(el("button", "↺", () => turn(-KEY_TURN)), el("button", "↻", () => turn(KEY_TURN)));
    if (ed?.pin) { const b = el("button", "Pin", pin); b.id = "b-pin"; row.append(b); }
    changesBox.append(row);
    const l = listOf(), list = el("ol");
    for (const a of l) list.append(el("li", a.text));
    changesBox.append(el("div", l.length ? `${l.length} changes not written:` : "No changes."), list);
    const bUndo = el("button", "Undo", undo), bWrite = el("button", "Write to the sheet", write);
    bUndo.id = "b-undo"; bWrite.id = "b-write"; bUndo.disabled = bWrite.disabled = !l.length;
    changesBox.append(bUndo, bWrite);
  }

  // ── dragging with the mouse ──
  const onY = (ev, y) => {
    const r = ctx.canvas.getBoundingClientRect();
    const ray = ctx.scene.createPickingRay(ev.clientX - r.left, ev.clientY - r.top, B.Matrix.Identity(), ctx.camera.cam);
    if (Math.abs(ray.direction.y) < 1e-6) return null;
    const t = (y - ray.origin.y) / ray.direction.y;
    return t > 0 ? [ray.origin.x + ray.direction.x * t, ray.origin.z + ray.direction.z * t] : null;
  };
  ctx.canvas.addEventListener("pointerdown", (ev) => {
    if (!active || ev.button !== 0) return;
    const r = ctx.canvas.getBoundingClientRect();
    const hit = ctx.scene.pick(ev.clientX - r.left, ev.clientY - r.top, (o) => o.isEnabled() && (o.isVisible || md(o).propBox) && !md(o).annotation && !md(o).sky && !!ctx.entityOf(o));
    const e = hit?.hit ? ctx.entityOf(hit.pickedMesh) : null, ed = editable(e);
    if (!ed?.move) return;
    const y = e.data.y ?? 0, p0 = onY(ev, y);
    if (!p0) return;
    ctx.camera.st.active = false; // so the camera does not turn while dragging
    drag = { e, ed, y, p0, orig: e.group.position.clone(), from: [e.data.x, e.data.z], end: null };
  });
  ctx.canvas.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const p = onY(ev, drag.y);
    if (!p) return;
    const [x0, z0] = drag.from, r = drag.ed.move(x0 + p[0] - drag.p0[0], z0 + p[1] - drag.p0[1]);
    drag.end = r;
    drag.e.group.position = drag.orig.add(new B.Vector3(r.x - x0, 0, r.z - z0));
    ctx.notify();
  });
  addEventListener("pointerup", () => {
    if (!drag) return;
    const { e, ed, end, orig, from } = drag;
    drag = null; ctx.camera.st.active = true;
    if (end && Math.hypot(end.x - from[0], end.z - from[1]) > 0.02) commit(`${verb(ed)} ${nameOf(e)} to ${end.x.toFixed(2)}, ${end.z.toFixed(2)}`, end.ops);
    else { e.group.position = orig; ctx.notify(); }
  });
  addEventListener("keydown", (ev) => {
    if (!active || ev.target.closest?.("input, select, textarea")) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.code === "KeyZ") { ev.preventDefault(); undo(); }
    else if (ev.code === "KeyQ") turn(-KEY_TURN);
    else if (ev.code === "KeyE") turn(KEY_TURN);
  });

  return {
    get active() { return active; },
    set(b) { active = !!b; document.getElementById("b-edit").classList.toggle("on", active); drawBox(); },
    /** The place's sheet with what was edited, or null if nothing is pending. */
    sheet: sheetOf,
    /** What is selected (viewer.js says it when selecting). */
    select(e) { sel = e; drawBox(); },
    move, turn, pin, undo, write,
    editable: (e) => { const ed = editable(e); return ed ? { kind: ed.kind, move: !!ed.move, turn: !!ed.turn, pin: !!ed.pin } : null; },
    changes: () => listOf().map((a) => ({ text: a.text, ops: a.ops })),
  };
}
