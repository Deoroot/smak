// Forge viewer (Babylon): the faults' marks. Each fault that says where (checks.mjs: `where` of each result) puts a
// red post with a tip at its place, on top of everything (seen through walls and roofs). Clicking a fault in the panel
// turns its marks yellow and takes the camera to the first (viewer.js, goTo). "faults" layer.
import { B, md, lin } from "./engine.js";
import { ANNOTATION } from "./annotations.js";

/** Post height (m), post radius, side of the tip; colours (sRGB) of a mark and of the chosen fault's. */
export const MARK_HEIGHT = 3, MARK_RADIUS = 0.12, MARK_TIP = 0.7, MARK_COLOUR = "#ff2a2a", CHOSEN_COLOUR = "#ffe000";

export function createMarks(scene) {
  const root = new B.TransformNode("fault_marks", scene);
  const mat = (hex) => { const m = new B.StandardMaterial("fault_mark", scene); m.disableLighting = true; m.emissiveColor = lin(hex); m.diffuseColor = B.Color3.Black(); m.specularColor = B.Color3.Black(); return m; };
  const red = mat(MARK_COLOUR), yellow = mat(CHOSEN_COLOUR);
  let list = [], chosen = null;

  function clear() {
    for (const m of list) m.node.dispose(false, false);
    list = []; chosen = null;
  }
  return {
    /** Sets the marks of the results of check() (removes the earlier ones). */
    set(results) {
      clear();
      for (const r of results) for (const d of r.ok ? [] : r.where ?? []) {
        const node = new B.TransformNode("mark", scene); node.parent = root; node.position.set(d.x, d.y, d.z);
        const post = B.MeshBuilder.CreateCylinder("post", { height: MARK_HEIGHT, diameter: 2 * MARK_RADIUS, tessellation: 6 }, scene);
        post.position.y = MARK_HEIGHT / 2;
        const tip = B.MeshBuilder.CreatePolyhedron("tip", { type: 1, size: MARK_TIP / 2 }, scene);
        tip.position.y = MARK_HEIGHT + MARK_TIP / 2;
        for (const o of [post, tip]) { o.parent = node; o.material = red; o.isPickable = false; o.renderingGroupId = ANNOTATION; md(o).faultMark = true; }
        list.push({ node, meshes: [post, tip], id: r.id, text: d.text, x: d.x, y: d.y, z: d.z });
      }
    },
    /** Turns the marks of the fault `text` yellow (the others, red). Returns the first { x, y, z } or null. */
    choose(text) {
      chosen = text ?? null;
      let first = null;
      for (const m of list) {
        const is = m.text === chosen;
        for (const o of m.meshes) o.material = is ? yellow : red;
        if (is && !first) first = { x: m.x, y: m.y, z: m.z };
      }
      return first;
    },
    visible(on) { root.setEnabled(on); },
    /** For the tests: how many there are, of which check, how many in yellow, whether they show and where they are. */
    info() {
      const by = {};
      for (const m of list) by[m.id] = (by[m.id] ?? 0) + 1;
      return { total: list.length, by_kind: by, chosen: list.filter((m) => m.text === chosen).length, visible: root.isEnabled(false) ? list.length : 0, points: list.map((m) => ({ id: m.id, text: m.text, x: m.x, y: m.y, z: m.z })) };
    },
  };
}
