// Forge viewer (Babylon), masonry detail, like the old masonry file. Where each piece goes is said by masonry.mjs
// (no engine); here each wall is marked for the grime (attributes `masonry` and `tint`, read by material.js's plugin)
// and plinths, cornices, eaves and corner stones are drawn, merged per room and material. A room's detail goes in a
// node of its own in the "detail" layer; it does not collide (md.noCollide).
import { B, md, group } from "./engine.js";
import { material } from "./material.js";
import { edge } from "./scene.js";
import { MASONRY, masonryBoxes, tintOf } from "../masonry.mjs";

export { MASONRY };
const FLAT_COLOUR = { plinth: "#6e685c", cornice: "#a89f8a", eaves: "#5a4a3a" };
const FAR = 10;

/** The attributes `masonry` and `tint` of some positions (in the world: + pos) of a wall r. */
function attributes(p, r, pos = [0, 0, 0], light = 1) {
  const n = p.length / 3, f = new Float32Array(n * 4), t = new Float32Array(n), tone = tintOf(r) * light;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3] + pos[0], y = p[i * 3 + 1] + pos[1], z = p[i * 3 + 2] + pos[2];
    const s = r.projection?.[Math.sign((r.axis === "z" ? z : x) - r.c)], d0 = s?.[0] ? FAR : 0, d1 = s?.[1] ? FAR : 0;
    f.set([y - r.floor, (r.axis === "z" ? x : z) - r.a0 + d0, r.a1 - r.a0 + d0 + d1, r.height], i * 4); t[i] = tone;
  }
  return { f, t };
}
/** Sets the attributes on a mesh (its vertices, plus its position: the walls do not turn). */
export function mark(m, r, light = 1) {
  const { f, t } = attributes(m.getVerticesData(B.VertexBuffer.PositionKind), r, m.position.asArray(), light);
  m.setVerticesData("masonry", f, false, 4); m.setVerticesData("tint", t, false, 1);
}

/** Dresses the rooms (like the old dress function). Returns the boxes (the tests look at them). */
export function dress(world, reg, plan, roofs, { storeyOf: storeyOf, scene: scene }) {
  const walls = world.getChildMeshes(false).filter((o) => md(o).wall);
  const rects = walls.map((o, i) => { md(o).wall.id = i; return md(o).wall; });
  const boxes = masonryBoxes(rects, plan.rooms), byRoom = new Map();
  for (const o of walls) mark(o, md(o).wall);
  for (const c of boxes) { if (!byRoom.has(c.room)) byRoom.set(c.room, []); byRoom.get(c.room).push(c); }
  for (const [sid, list] of byRoom) {
    const s = plan.rooms.find((x) => x.id === sid), g = group(`masonry_${sid}`, scene, world);
    md(g).masonry = list;
    const byMat = new Map();
    for (const c of list) {
      const key = c.part === "corner" ? "cornice" : c.part;
      if (!byMat.has(key)) byMat.set(key, []);
      const vd = B.CreateBoxVertexData({ width: c.x1 - c.x0, height: c.y1 - c.y0, depth: c.z1 - c.z0 });
      vd.transform(B.Matrix.Translation((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2));
      const { f, t } = attributes(vd.positions, rects[c.wall], [0, 0, 0], MASONRY.clearing[c.part]);
      byMat.get(key).push({ vd, f, t });
    }
    for (const [key, pieces] of byMat) {
      const vd = new B.VertexData(); vd.positions = []; vd.normals = []; vd.indices = [];
      const f = [], t = [];
      for (const p of pieces) {
        const o = vd.positions.length / 3;
        vd.positions.push(...p.vd.positions); vd.normals.push(...p.vd.normals); vd.indices.push(...p.vd.indices.map((i) => i + o));
        f.push(...p.f); t.push(...p.t);
      }
      const m = new B.Mesh(`masonry_${key}`, scene);
      vd.applyToMesh(m);
      m.setVerticesData("masonry", new Float32Array(f), false, 4); m.setVerticesData("tint", new Float32Array(t), false, 1);
      m.material = material(FLAT_COLOUR[key], { isMasonry: true }); m.parent = g;
      Object.assign(md(m), { mat: MASONRY.mats[key], noCollide: true, detail: key });
      edge(m);
      if (key === "eaves") { md(m).ceiling = true; roofs.push(m); }
    }
    const e = reg.add_new("surroundings", `masonry_${sid}`, { rule: "masonry detail (viewer)", rows: [["room", s.name], ["detail", Object.entries(list.reduce((n, c) => ((n[c.part] = (n[c.part] ?? 0) + 1), n), {})).map(([k, n]) => `${k} ${n}`).join(", ")]] }, g, storeyOf(s.y0));
    e.layer = "detail";
  }
  return boxes;
}
