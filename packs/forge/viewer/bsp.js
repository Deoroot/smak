// Forge viewer (Babylon), the "Map" selector: the compiled map (.bsp) in the same scene and camera as the sheet's model.
// Served by serve.mjs --bsp (viewer/bsp-scene.mjs: the kit's own mesher, check/maps/scene3d.mjs, in the forge's metres).
//   sheet        the sheet's model alone (as before)
//   compiled     the compiled map alone: its faces with the game's textures and its lightmaps ("painted"), or each
//                texture's mean colour shaded by the face's slope ("flat"); walking walks it
//   both         the sheet's model, and the compiled map's faces over it, see-through
//   differences  the sheet's model, and on its floor a square at each sample compare.mjs found different (red filled in
//                the map, orange higher, yellow lower, magenta no floor, blue not reached; grey: within the walls' band),
//                and a red box at each fault (a door, an entity, a room)
// Sky faces show only in Walk mode (from outside they would hide the place); ceilings follow the "Roofs" button. Clip
// brushes are not drawn (the kit's mesher leaves the tools out), so walking does not meet them.
import { B, md, newMesh } from "./engine.js";

export const MAP_MODES = ["sheet", "compiled", "both", "differences"];
/** The colours of the differences (linear). */
export const DIFF_COLOURS = { filled: [0.9, 0.02, 0.02], high: [1, 0.3, 0], low: [1, 0.85, 0], none: [0.85, 0, 0.85], unreached: [0.05, 0.2, 1], edge: [0.35, 0.35, 0.35] };
/** The lightmap's brightness (the kit's map viewer's). */
const BRIGHT = 1.6;

B.Effect.ShadersStore.bspVertexShader = `precision highp float;
attribute vec3 position; attribute vec2 uv; attribute vec2 uv2; attribute vec3 normal; attribute vec4 color;
uniform mat4 worldViewProjection; varying vec2 vUv; varying vec2 vLuv; varying vec3 vN; varying vec3 vP; varying vec4 vC;
void main() { vUv = uv; vLuv = uv2; vN = normal; vP = position; vC = color; gl_Position = worldViewProjection * vec4(position, 1.0); }`;
B.Effect.ShadersStore.bspFragmentShader = `precision highp float;
uniform sampler2D tex; uniform sampler2D light; uniform float useTex; uniform float useLight; uniform float alpha; uniform float useColor;
uniform vec3 flatC; uniform vec4 clip; uniform float bright;
varying vec2 vUv; varying vec2 vLuv; varying vec3 vN; varying vec3 vP; varying vec4 vC;
void main() {
  if (clip.w != 0.0 && dot(clip.xyz, vP) + clip.w > 0.0) discard;
  if (useColor > 0.5) { gl_FragColor = vec4(vC.rgb, 1.0); return; }
  vec3 c = flatC;
  if (useTex > 0.5) { vec4 t = texture2D(tex, vUv); if (t.a < 0.5) discard; c = t.rgb; }
  c = pow(c, vec3(2.2));
  float shade = 0.55 + 0.45 * abs(dot(normalize(vN), normalize(vec3(0.35, 0.76, -0.55))));
  vec3 l = vec3(shade);
  if (useLight > 0.5 && vLuv.x >= 0.0) l = pow(texture2D(light, vLuv).rgb, vec3(2.2)) * bright;
  else if (useLight > 0.5 && vLuv.x < -1.5) l = vec3(0.02);
  gl_FragColor = vec4(c * l, alpha);
}`;

function shader(scene, name, alpha) {
  const m = new B.ShaderMaterial(name, scene, "bsp", { attributes: ["position", "uv", "uv2", "normal", "color"], uniforms: ["worldViewProjection", "useTex", "useLight", "alpha", "useColor", "flatC", "clip", "bright"], samplers: ["tex", "light"], needAlphaBlending: alpha < 1 });
  m.backFaceCulling = true; m.setFloat("alpha", alpha); m.setFloat("bright", BRIGHT); m.setFloat("useColor", 0);
  m.onBindObservable.add(() => { const p = scene.clipPlane; m.getEffect()?.setFloat4("clip", p?.normal.x ?? 0, p?.normal.y ?? 0, p?.normal.z ?? 0, p ? p.d || 1e-9 : 0); });
  return m;
}
/** A mesh of loose triangles with uv, uv2, normals per triangle and colours. */
function trianglesMesh(name, scene, positions, uv, luv, colours = null) {
  const n = positions.length / 3, nor = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 9) {
    const a = positions.slice(i, i + 3), u = [0, 1, 2].map((c) => positions[i + 3 + c] - a[c]), v = [0, 1, 2].map((c) => positions[i + 6 + c] - a[c]);
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c) || 1;
    for (let k = 0; k < 3; k++) nor.set(c.map((x) => x / l), i + k * 3);
  }
  const m = newMesh(name, scene), vd = new B.VertexData();
  vd.positions = positions; vd.normals = nor; vd.indices = Array.from({ length: n }, (_, i) => i);
  vd.uvs = uv ?? new Float32Array(n * 2); vd.uvs2 = luv ?? new Float32Array(n * 2).fill(-1);
  vd.colors = colours ?? new Float32Array(n * 4).fill(1);
  vd.applyToMesh(m);
  m.isPickable = false;
  return m;
}

/** The compiled map in the scene: `load()` (false when the server has none), `set(mode, { textures, roofs, walking })`. */
export function createBsp(scene) {
  const root = new B.TransformNode("bsp", scene), diff = new B.TransformNode("differences", scene);
  root.setEnabled(false); diff.setEnabled(false);
  let data = null, mode = "sheet";
  const parts = [], textures = [];
  async function load() {
    const r = await fetch("/bsp/scene.json").catch(() => null);
    if (!r?.ok) return false;
    data = await r.json();
    const light = data.lightmap ? new B.Texture("/bsp/lightmap.png", scene, true, false, B.Texture.BILINEAR_SAMPLINGMODE) : null;
    data.textures.forEach((t, n) => { const x = new B.Texture(`/bsp/tex/${n}.png`, scene, false, false, B.Texture.NEAREST_SAMPLINGMODE); x.wrapU = x.wrapV = B.Texture.WRAP_ADDRESSMODE; textures.push(x); });
    for (const b of data.batches) {
      // ceilings (faces looking down) apart from the rest, so that "Roofs" hides them
      const split = { up: { p: [], uv: [], luv: [] }, down: { p: [], uv: [], luv: [] } };
      for (let t = 0; t < b.positions.length / 9; t++) {
        const p = b.positions.slice(t * 9, t * 9 + 9), u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
        const ny = u[2] * v[0] - u[0] * v[2], len = Math.hypot(u[1] * v[2] - u[2] * v[1], ny, u[0] * v[1] - u[1] * v[0]) || 1, s = ny / len < -0.5 ? split.down : split.up;
        s.p.push(...p); s.uv.push(...b.uv.slice(t * 6, t * 6 + 6)); s.luv.push(...(b.luv ? b.luv.slice(t * 6, t * 6 + 6) : [-1, -1, -1, -1, -1, -1]));
      }
      for (const [side, s] of Object.entries(split)) {
        if (!s.p.length) continue;
        const m = trianglesMesh(`bsp ${data.textures[b.texture].name}`, scene, s.p, s.uv, s.luv);
        m.parent = root;
        const solid = shader(scene, "bsp", 1), ghost = shader(scene, "bsp ghost", 0.35);
        for (const x of [solid, ghost]) { x.setTexture("tex", textures[b.texture]); if (light) x.setTexture("light", light); x.setColor3("flatC", new B.Color3(...data.textures[b.texture].flat.map((c) => c / 255))); }
        md(m).bsp = { kind: b.kind, ceiling: side === "down", solid, ghost, lit: !!light };
        parts.push(m);
      }
    }
    differences();
    return true;
  }
  /** The squares of the samples and the boxes of the faults (compare.mjs's marks). */
  function differences() {
    const c = data.compare;
    if (!c) return;
    const p = [], col = [], q = 0.16, box = 0.3;
    const quad = (x, y, z, h, rgb) => { for (const [a, b] of [[-h, -h], [h, -h], [h, h], [-h, -h], [h, h], [-h, h]]) { p.push(x + a, y, z + b); col.push(...rgb, 1); } };
    for (const [x, y, z, kind] of c.samples) quad(x, y + 0.03, z, q, DIFF_COLOURS[kind] ?? [1, 1, 1]);
    for (const m of c.marks) for (const dy of [0, box * 2]) quad(m.x, m.y + dy, m.z, box, [1, 0, 0]);
    if (!p.length) return;
    // each square both ways up, so it is seen from over and under
    const both = [], bothCol = [];
    for (let i = 0; i < p.length; i += 9) { both.push(...p.slice(i, i + 9), ...p.slice(i + 6, i + 9), ...p.slice(i + 3, i + 6), ...p.slice(i, i + 3)); bothCol.push(...col.slice((i / 3) * 4, (i / 3) * 4 + 12), ...col.slice((i / 3) * 4, (i / 3) * 4 + 12)); }
    const m = trianglesMesh("differences", scene, both, null, null, bothCol), mat = shader(scene, "differences", 1);
    mat.setFloat("useColor", 1); m.material = mat; m.parent = diff; m.renderingGroupId = 1;
  }
  /** Shows the mode; textures "flat" or another (the game's), roofs (ceilings), walking (the sky). */
  function set(m, { textures: t = "flat", roofs = true, walking = false } = {}) {
    mode = data && MAP_MODES.includes(m) ? m : "sheet";
    root.setEnabled(mode === "compiled" || mode === "both"); diff.setEnabled(mode === "differences");
    for (const o of parts) {
      const b = md(o).bsp, mat = mode === "both" ? b.ghost : b.solid;
      mat.setFloat("useTex", t === "flat" ? 0 : 1); mat.setFloat("useLight", t === "flat" || !b.lit ? 0 : 1);
      o.material = mat;
      o.setEnabled(b.kind === "sky" ? walking : !b.ceiling || roofs || walking);
    }
    return mode;
  }
  return {
    load, set,
    get mode() { return mode; }, get available() { return !!data; },
    /** The meshes that collide when walking the compiled map (not the sky). */
    solids: () => parts.filter((o) => md(o).bsp.kind !== "sky"),
    info: () => (data ? { name: data.name, batches: data.batches.length, compare: data.compare && { ok: data.compare.ok, faults: data.compare.faults, notes: data.compare.notes } } : null),
  };
}
