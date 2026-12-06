// Forge viewer (Babylon): the annotations layer (room names, the main path with its steps, loops, passages between
// rooms, sightlines and fights), like annotate() of the old scene file. The thick lines are Babylon GreasedLines (what
// was Line2 in three) in the ANNOTATION drawing group: they go on top of everything, as with depthTest: false. The
// labels are divs over the canvas (what was CSS2DRenderer in three): labels.draw() places them after each frame.
import { B, lin, md } from "./engine.js";
import { material } from "./material.js";

/** Drawing group of what goes on top of everything (Babylon clears the depth between groups). */
export const ANNOTATION = 2;
/** Thickness of the lines: three's pixels × this (GreasedLine with sizeAttenuation measures differently). */
export const THICKNESS = 2;

let scene = null;
/** A label: { div, pos, centre, visible }. */
function label(text, className, centre = [0.5, 0.5]) {
  const div = document.createElement("div");
  div.className = className; div.textContent = text;
  return { div, pos: new B.Vector3(), centre: centre, visible: true, esEtiqueta: true };
}
/** A thick line through the points pts ([[x, y, z]]); c: sRGB colour; width: pixels (those of Line2). */
function line(pts, c, width, { dash = false } = {}) {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  const l = B.CreateGreasedLine("line", { points: pts.flat() }, {
    materialType: B.GreasedLineMeshMaterialType.MATERIAL_TYPE_SIMPLE, color: lin(c), width: width * THICKNESS, sizeAttenuation: true,
    ...(dash ? { useDash: true, dashCount: Math.max(1, Math.round(length / 2)), dashRatio: 0.4 } : {}),
  }, scene);
  l.renderingGroupId = ANNOTATION; l.isPickable = false; md(l).annotation = true;
  lines.add(l.material);
  return l;
}

/** The lines' materials: their resolution is fixed when they are created; fitLines sets it to the canvas size (in
 *  screen px, also with a low internal resolution: the thickness is in screen px, like Line2 in three). */
const lines = new Set();
export function fitLines(width, height) {
  for (const m of lines) {
    if (m.resolution.x !== width || m.resolution.y !== height) m.resolution = new B.Vector2(width, height);
  }
}

/** The plan's annotations: { group, items: [{ obj, storey, layer }], labels }. obj.visible is set from the viewer. */
export function annotate(plan, reg, sc, { storeyOf: storeyOf, levels: levels }) {
  // outside the ground storey, a room's name says its storey (scene.js, storeysOf)
  const nameOf = (key) => levels.find((n) => n.key === key)?.name ?? key;
  const isHigh = (y) => storeyOf(y) !== "ground";
  scene = sc; lines.clear(); // the ones from before go with the previous plan
  const group = new B.TransformNode("annotations", scene), items = [], labels = [];
  const put = (o, storey, layer) => {
    if (o.esEtiqueta) { labels.push(o); items.push({ obj: o, storey: storey, layer: layer }); return; }
    o.parent = group;
    // wrapper: visible as in three
    items.push({ obj: { mesh: o, get visible() { return o.isEnabled(false); }, set visible(v) { o.setEnabled(v); } }, storey: storey, layer: layer });
  };
  const centre = (id) => reg.map.get(`room:${id}`).centre;
  const doorBetween = (a, b) => plan.doors.find((p) => p.type !== "window" && ((p.a === a && p.b === b) || (p.a === b && p.b === a)));
  const route = (ids, detour = 0) => {
    const pts = [];
    ids.forEach((id, i) => {
      if (i > 0) { const p = doorBetween(ids[i - 1], id); if (p) pts.push([p.x, p.y + 1 + detour, p.z]); }
      const c = centre(id); pts.push([c[0], c[1] + detour, c[2]]);
    });
    return pts;
  };
  const roomStorey = (id) => reg.map.get(`room:${id}`).storey;
  for (const s of plan.rooms) {
    const high = isHigh(s.y0), c = centre(s.id);
    const o = label(s.name + (high ? ` (${nameOf(storeyOf(s.y0))})` : ""), high ? "lbl lbl-upper" : "lbl", high ? [0.5, -0.5] : s.type === "stair" ? [0, 1.4] : [0.5, 1.4]);
    o.pos.set(c[0], c[1] + 0.5, c[2]); put(o, roomStorey(s.id), "names");
  }
  for (const p of plan.doors) {
    if (p.type === "window") continue;
    put(line(route([p.a, p.b]), "#ffffff", 1.6), storeyOf(p.y), "graph");
  }
  for (const loop of plan.loops) put(line(route(loop, 0.15), "#19d9e6", 3, { dash: true }), "nohigh", "loops");
  put(line(route(plan.path, 0.05), "#ffc21a", 6), "nohigh", "path");
  plan.path.forEach((id, i) => {
    const c = centre(id), o = label(String(i + 1), "spacing");
    o.pos.set(c[0] + (i % 2 ? 0.8 : -0.8), c[1] + 0.6, c[2]); put(o, roomStorey(id), "path");
  });
  for (const v of plan.views) {
    const vs = storeyOf(v.from[1] - 1.6); // the eye, 1.6 m above the floor
    put(line([v.from, v.toward], "#ff2bd6", 2.2), vs, "views");
    const o = label(v.id.replace(/_/g, " "), "lbl lbl-view", [0.5, 1.2]); o.pos.set(...v.from); put(o, vs, "views");
    const eye = B.MeshBuilder.CreateSphere("eye", { diameter: 0.8, segments: 8 }, scene);
    eye.material = material("#ff2bd6", { unlit: true }); eye.position.set(...v.from); eye.renderingGroupId = ANNOTATION; eye.isPickable = false;
    put(eye, vs, "views");
  }
  for (const s of plan.rooms) {
    if (!s.fight) continue;
    const [x0, z0, x1, z1] = s.box, c = centre(s.id);
    const r = Math.max(2, Math.min(8, Math.min(x1 - x0, z1 - z0) / 2 - 0.4)), pts = [];
    for (let i = 0; i <= 64; i++) pts.push([(x0 + x1) / 2 + r * Math.cos((i / 64) * 2 * Math.PI), s.y0 + 0.5, (z0 + z1) / 2 + r * Math.sin((i / 64) * 2 * Math.PI)]);
    put(line(pts, "#ff2a2a", 4), roomStorey(s.id), "fights");
    const n = plan.enemies.filter((e) => e.room === s.id).length;
    const o = label(`fight ${s.fight}${n ? ` (${n})` : ""}`, "lbl lbl-fight", [0.5, isHigh(s.y0) ? -2.1 : -0.6]);
    o.pos.set(c[0], c[1] + 0.5, c[2]); put(o, roomStorey(s.id), "fights");
  }
  return { group: group, items, labels: labels };
}

/** The HTML labels over the canvas: a #labels div with the current ones; draw() places them. */
export function createLabels(container) {
  const layer = document.createElement("div");
  layer.id = "labels";
  container.appendChild(layer);
  let current = [];
  const v = new B.Vector3();
  return {
    set(list) { layer.replaceChildren(...list.map((e) => e.div)); current = list; },
    /** Places the visible ones where they fall on the screen (in CSS px of the container). */
    draw(scene, camera, width, height) {
      layer.style.width = `${width}px`; layer.style.height = `${height}px`;
      const vp = camera.viewport.toGlobal(width, height), m = scene.getTransformMatrix();
      for (const e of current) {
        if (!e.visible) { e.div.style.display = "none"; continue; }
        B.Vector3.ProjectToRef(e.pos, B.Matrix.IdentityReadOnly, m, vp, v);
        if (v.z < 0 || v.z > 1) { e.div.style.display = "none"; continue; }
        e.div.style.display = "";
        e.div.style.transform = `translate(${-100 * e.centre[0]}%, ${-100 * e.centre[1]}%) translate(${v.x}px, ${v.y}px)`;
      }
    },
  };
}
