// Forge viewer (Babylon): what of window.viewer only the tests and the captures look at (meshes, nodes, pixels,
// textures, numbers). It comes out of viewer.js to leave it room (600 lines); viewer.js mixes it into window.viewer.
import { B, md, meshesOf } from "./engine.js";
import { material } from "./material.js";
import { texture } from "./textures.js";
import { paint } from "../paint.mjs";
import { MASONRY } from "../masonry.mjs";

/** world: a function that gives the current model's node (it changes with each plan). */
export function testApi({ scene: scene, canvas: canvas, cam, world: world, draw: draw, styleMode: styleMode, state: state }) {
  return {
    /** The world's meshes with their metadata, for the tests (what in three they looked at with traverse and userData). */
    meshes: () => meshesOf(world()).map((o) => ({ o, md: md(o), visible: o.isEnabled() && o.isVisible })),
    /** The background colour (sRGB, "#rrggbb"). */
    background: () => md(scene).depth,
    /** The numbers of MASONRY (the tests change them to seed faults). */
    masonry: MASONRY,
    /** All the model's nodes: { md, mesh, visible, texture (has a map), tint (1st value or null) }; same as in three. */
    nodes: () => world().getDescendants(false).map((o) => ({ md: md(o), mesh: o instanceof B.AbstractMesh, visible: o.isEnabled() && (o.isVisible ?? true), texture: !!o.material?.diffuseTexture, tint: o.getVertexBuffer?.("tint")?.getData()[0] ?? null })),
    /** The crowns' colours, one per tree: "r,g,b" (linear) with 3 decimals. */
    crownColours: () => meshesOf(world()).filter((o) => md(o).canopy).flatMap((o) => md(o).colours.map((c) => `${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)}`)),
    /** The tilt [x, y, z] (rad, one of ±90º) of prop k's model, or null if it is not tilted. */
    tiltOf: (k) => {
      const g = world().getDescendants(false).find((o) => md(o).entity?.type === "prop" && md(o).entity.id === k);
      const v = g?.getDescendants(false).find((h) => (md(h).tipping ?? []).some((a) => Math.abs(Math.abs(a) - Math.PI / 2) < 1e-6));
      return v ? md(v).tipping : null;
    },
    testSphere: (p, r = 2) => {
      scene.getMeshByName("testSphere")?.dispose();
      if (p) {
        const e = B.MeshBuilder.CreateSphere("testSphere", { diameter: r * 2, segments: 24 }, scene);
        e.position.set(...p); e.parent = world();
        e.material = material("#9a9a9a");
        styleMode.refresh(world(), state.light);
      }
      draw();
    },
    /** Where a world point [x, y, z] falls on the canvas (canvas px, from the top left). */
    // In screen px of the canvas (the CSS ones: each internal pixel is a block of block), as in three.
    toScreen: ([x, y, z]) => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const v = B.Vector3.Project(new B.Vector3(x, y, z), B.Matrix.IdentityReadOnly, scene.getTransformMatrix(), cam.viewport.toGlobal(w, h));
      return [v.x, v.y, v.z * 2 - 1];
    },
    pixels: (x, y, w, h) => {
      draw();
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d"); g.imageSmoothingEnabled = false;
      g.drawImage(canvas, -x, -y, canvas.clientWidth, canvas.clientHeight);
      return Array.from(g.getImageData(0, 0, w, h).data);
    },
    canvasSize: () => [canvas.clientWidth, canvas.clientHeight],
    texture: (name) => {
      const t = texture(name), { side, data } = paint(name), cs = new Set();
      for (let i = 0; i < data.length; i += 4) cs.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      return { side, colours: cs.size, nearest: t.samplingMode === B.Texture.NEAREST_NEAREST_MIPNEAREST || t.samplingMode === B.Texture.NEAREST_SAMPLINGMODE, repeats: t.wrapU === B.Texture.WRAP_ADDRESSMODE && t.wrapV === B.Texture.WRAP_ADDRESSMODE };
    },
    painted: () => { let using = 0, painted_count = 0; for (const o of meshesOf(world())) if (md(o).mat) { using += 1; if (o.material?.diffuseTexture) painted_count += 1; } return { using, painted_count }; },
    /** For measuring: draw calls, active meshes and materials. */
    counts: () => ({ meshes: scene.meshes.length, active_meshes: scene.getActiveMeshes().length, materials: scene.materials.length, lights: scene.lights.filter((l) => l.isEnabled()).length }),
  };
}
