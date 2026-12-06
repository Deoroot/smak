// Reader of the Godot text resources (.tres) that the viewer needs: the environment of a visual profile
// (assets/profiles/<place>/surroundings.tres) with its sky (Sky + ProceduralSkyMaterial), the ambient light, the distance fog
// and what Godot's environment does not have and goes in metadata/: the sky's light (sol_*) and the clouds (nubes_*).
// So the profile is a single one, for the game and for the viewer. No Three or Node (test/style.mjs tests it).
// It only reads what it uses: Color(), numbers, true/false, "strings" and SubResource("id"); the rest stays as text.

/** A .tres value: Color(r, g, b, a) -> [r, g, b, a]; numbers; booleans; strings; SubResource("id") -> { ref }. */
function value(t) {
  t = t.trim();
  let m = t.match(/^Color\(([^)]*)\)$/);
  if (m) return m[1].split(",").map(Number);
  m = t.match(/^SubResource\("([^"]*)"\)$/);
  if (m) return { ref: m[1] };
  if (t === "true" || t === "false") return t === "true";
  if (/^-?[\d.]+(e-?\d+)?$/i.test(t)) return Number(t);
  m = t.match(/^"(.*)"$/);
  return m ? m[1] : t;
}

/** Text of a .tres -> { type, resource: { key: value }, sub: { id: { type, key: value } } }. The `;` are comments. */
export function readTres(text) {
  const out = { type: null, resource: {}, sub: {} };
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.startsWith(";")) continue;
    let m = l.match(/^\[gd_resource\s+type="([^"]+)"/);
    if (m) { out.type = m[1]; continue; }
    m = l.match(/^\[sub_resource\s+type="([^"]+)"\s+id="([^"]+)"/);
    if (m) { current = out.sub[m[2]] = { type: m[1] }; continue; }
    if (l === "[resource]") { current = out.resource; continue; }
    if (l.startsWith("[")) { current = null; continue; }
    m = l.match(/^([\w/]+)\s*=\s*(.*)$/);
    if (m && current) current[m[1]] = value(m[2]);
  }
  return out;
}

const rgb = (c, def) => (Array.isArray(c) ? c.slice(0, 3) : def);

/** From the text of an surroundings.tres to what the viewer paints (sRGB colours 0..1, as in Godot; distances in m, angles in
 *  degrees). What is missing takes a neutral value. */
export function environmentProfile(text) {
  const t = readTres(text), r = t.resource;
  if (t.type !== "Environment") throw new Error(`not a Godot Environment (it is ${t.type ?? "nothing"})`);
  const sky = r.sky?.ref ? t.sub[r.sky.ref] : null, mat = sky?.sky_material?.ref ? t.sub[sky.sky_material.ref] : null;
  const background = rgb(r.background_color, [0, 0, 0]);
  return {
    name: r.resource_name ?? "",
    sky: mat && r.background_mode === 2
      ? { zenith: rgb(mat.sky_top_color, [0.385, 0.454, 0.55]), horizon: rgb(mat.sky_horizon_color, [0.646, 0.656, 0.67]), curve: mat.sky_curve ?? 0.15,
        floor: rgb(mat.ground_horizon_color, [0.646, 0.656, 0.67]), lower: rgb(mat.ground_bottom_color, [0.2, 0.169, 0.133]) }
      : { zenith: background, horizon: background, curve: 1, floor: background, lower: background },
    ambient: { color: rgb(r.ambient_light_color, [0, 0, 0]), energy: r.ambient_light_energy ?? 1 },
    exposure: r.tonemap_exposure ?? 1,
    fog: r.fog_enabled
      ? { color: rgb(r.fog_light_color, [0.518, 0.553, 0.608]), energy: r.fog_light_energy ?? 1, start: r.fog_depth_begin ?? 10, end: r.fog_depth_end ?? 100, curve: r.fog_depth_curve ?? 1 }
      : null,
    sun: { color: rgb(r["metadata/sun_color"], [1, 1, 1]), energy: r["metadata/sun_energy"] ?? 0, height: r["metadata/sun_height"] ?? 60, heading: r["metadata/sun_heading"] ?? 180 },
    clouds: { color: rgb(r["metadata/clouds_color"], [1, 1, 1]), amount: r["metadata/clouds_amount"] ?? 0, height: r["metadata/clouds_height"] ?? 30 },
  };
}

/** The sky colour (without clouds) looking at `elev` degrees above the horizon (negative: below), as
 *  ProceduralSkyMaterial: from the horizon to the zenith, 1 - (1 - angle/90deg)^(1/curve); below, with Godot's ground
 *  curve (0.02). sRGB 0..1. viewer/light.js does the same sum in GLSL. */
export function skyColour(c, elev) {
  const f = Math.max(-1, Math.min(1, elev / 90)); // 0 at the horizon, 1 at the zenith, -1 at the nadir
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const curve = (x, k) => Math.min(1, Math.max(0, 1 - Math.pow(1 - x, 1 / Math.max(1e-3, k))));
  return f >= 0 ? mix(c.horizon, c.zenith, curve(f, c.curve)) : mix(c.floor, c.lower, curve(-f, 0.02));
}
