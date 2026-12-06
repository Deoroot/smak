// Forge viewer (Babylon), "Light" mode: like the old light file. The mock-up with its lights (lights.mjs) instead of the
// sun: the sheet's ambient and sky ("light"), and the sheet's lights with shadow; the SHADOWED_LIGHTS nearest to the
// point being looked at (or to the eyes, when walking) are turned on. They fall off as in Godot (engine.js changes
// Babylon's falloff). On the floor, the main path painted sample by sample with the "darkness" check's calculation.
// Godot's energies go as they are: Babylon does not divide by π (three does, which is why there they went × π).
import { B, lin, md, meshesOf, setBackground } from "./engine.js";
import { material, setLightsPerMaterial } from "./material.js";
import { measureDarkness, ROUTE_HEIGHT, ROUTE_STEP, LONGEST_DARK } from "../lights.mjs";

/** How many shadowed lights at once (each one, one more texture per material). */
export const SHADOWED_LIGHTS = 10;
/** Side of each light's shadow map and the sky's (px). */
export const LIGHT_SHADOW = 256, SKY_SHADOW = 2048;
/** Background colour with the light on. */
export const BACKGROUND = "#08090c";
/** Exposure with the light on (as in the old light file). */
export const EXPOSURE = 0.5;

export function createLight({ scene: scene, base }) {
  const pool = Array.from({ length: SHADOWED_LIGHTS }, (_, i) => {
    const l = new B.PointLight(`light${i}`, new B.Vector3(), scene);
    l.intensity = 0; l.specular = new B.Color3(0, 0, 0); l.setEnabled(false);
    const s = new B.ShadowGenerator(LIGHT_SHADOW, l);
    s.usePoissonSampling = true; s.bias = 0.003;
    s.getShadowMap().refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    l.shadowMinZ = 0.08;
    return { l, s };
  });
  const sky = new B.DirectionalLight("skyLight", new B.Vector3(0, -1, 0), scene);
  sky.diffuse = lin("#c8d4e8"); sky.specular = new B.Color3(0, 0, 0); sky.autoUpdateExtends = false; sky.autoCalcShadowZBounds = false; sky.setEnabled(false);
  const skyShadow = new B.ShadowGenerator(SKY_SHADOW, sky);
  skyShadow.usePercentageCloserFiltering = true; skyShadow.bias = 0.0008;
  skyShadow.getShadowMap().refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  let active = false, plan = null, world = null, route = null, measured = null, background = null, assigned = null;

  /** What casts shadow: everything except flames, the sky and the transparent. */
  function shadows(on) {
    const list = [];
    for (const o of world ? meshesOf(world) : []) {
      const d = md(o), yes = on && !d.noShadow;
      o.receiveShadows = yes;
      if (yes && (o.material?.alpha ?? 1) >= 1) list.push(o);
    }
    for (const g of [skyShadow, ...pool.map((p) => p.s)]) { g.getShadowMap().renderList = on ? list : []; g.getShadowMap().resetRefreshCounter(); }
  }
  function paintRoute() {
    const m = measured, limit = plan.light?.longest_stretch ?? LONGEST_DARK;
    const long = m.stretches.filter((t) => t.metres > limit);
    const r = B.MeshBuilder.CreateBox("route", { width: ROUTE_STEP * 0.8, height: 0.03, depth: ROUTE_STEP * 0.8 }, scene);
    r.material = material("#ffffff", { unlit: true });
    const mats = new Float32Array(m.samples.length * 16), cols = new Float32Array(m.samples.length * 4);
    m.samples.forEach((q, i) => {
      B.Matrix.Translation(q.x, q.y - ROUTE_HEIGHT + 0.04, q.z).copyToArray(mats, i * 16);
      let c;
      if (q.dark_spot) c = lin(long.some((t) => q.m >= t.from - 1e-6 && q.m <= t.to + 1e-6) ? "#e0302a" : "#6a35a0");
      else c = B.Color3.Lerp(lin("#5c5418"), lin("#ffd23a"), Math.min(1, (q.light - m.threshold) / (3 * m.threshold)));
      cols.set([c.r, c.g, c.b, 1], i * 4);
    });
    r.thinInstanceSetBuffer("matrix", mats, 16, true); r.thinInstanceSetBuffer("color", cols, 4, true);
    r.isPickable = false; md(r).noShadow = true; md(r).n = m.samples.length;
    return r;
  }

  return {
    get active() { return active; },
    /** Turns the mode on or off. ve(a, b): the line of sight of checks.mjs; box: [[x0,y0,z0],[x1,y1,z1]]. */
    set(on, p, m, ve, box) {
      if (active) {
        sky.setEnabled(false); pool.forEach(({ l }) => l.setEnabled(false));
        route?.dispose(); route = null;
        shadows(false);
        setBackground(scene, background);
        for (const b of base) b.setEnabled(true);
        scene.ambientColor = new B.Color3(0, 0, 0);
      }
      active = on; plan = p; world = m; assigned = null; measured = null;
      for (const { l } of pool) { l.intensity = 0; l.setEnabled(false); }
      setLightsPerMaterial(on ? 2 + SHADOWED_LIGHTS : 4);
      if (!on) return;
      background = md(scene).depth; setBackground(scene, BACKGROUND);
      for (const b of base) b.setEnabled(false);
      const L = plan.light ?? {};
      scene.ambientColor = new B.Color3(1, 1, 1).scale(L.ambient ?? 0);
      sky.intensity = L.sky ?? 0; sky.setEnabled(true);
      const c = new B.Vector3((box[0][0] + box[1][0]) / 2, (box[0][1] + box[1][1]) / 2, (box[0][2] + box[1][2]) / 2);
      const r = Math.max(box[1][0] - box[0][0], box[1][2] - box[0][2]) * 0.75 + 10;
      sky.position = c.add(new B.Vector3(12, 120, 20)); sky.direction = c.subtract(sky.position).normalize();
      sky.orthoLeft = -r; sky.orthoRight = r; sky.orthoTop = r; sky.orthoBottom = -r; sky.shadowMinZ = 1; sky.shadowMaxZ = 300;
      shadows(true);
      measured = measureDarkness(plan, ve);
      route = paintRoute(); route.parent = world;
    },
    /** Turns on the lights nearest to p; redoes their shadows if which ones changes. */
    near(p) {
      if (!active) return;
      const lights = (plan.lights ?? []).filter((l) => !l.error)
        .map((l) => ({ l, d: Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) - l.range }))
        .sort((a, b) => a.d - b.d).slice(0, SHADOWED_LIGHTS).map((x) => x.l);
      const key = lights.map((l) => l.id).join();
      if (key === assigned) return;
      assigned = key;
      pool.forEach(({ l, s }, i) => {
        const x = lights[i];
        l.setEnabled(!!x);
        l.intensity = x ? x.energy : 0;
        if (x) { l.position.set(x.x, x.y, x.z); l.diffuse = new B.Color3(...x.color); l.range = x.range; l.shadowMaxZ = x.range; }
        s.getShadowMap().resetRefreshCounter();
      });
    },
    info() {
      return {
        active: active, most: SHADOWED_LIGHTS, total: (plan?.lights ?? []).filter((l) => !l.error).length, lit: pool.filter(({ l }) => l.isEnabled() && l.intensity > 0).length,
        samples: measured?.samples.length ?? 0, dark_spots: measured?.samples.filter((q) => q.dark_spot).length ?? 0, percent: measured?.percent ?? 0,
        route: route ? md(route).n : 0,
      };
    },
    refreshShadows() { if (active) { skyShadow.getShadowMap().resetRefreshCounter(); pool.forEach(({ s }) => s.getShadowMap().resetRefreshCounter()); } },
  };
}
