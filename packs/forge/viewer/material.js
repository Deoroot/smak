// The forge viewer (Babylon): the materials. Everything is a StandardMaterial with a plugin (ForgePlugin) that does what in
// three were the onBeforeCompile patches:
//   - light in linear: the texture goes to linear when read and the light is added without Babylon's clamp (diffuse + ambient);
//     the final pass (style.js) sets the exposure and the sRGB. So "flat" looks like three's Lambert;
//   - the style (U): tone ramp and fog measured from the focus (as in the old viewer's style);
//   - the masonry detail (FAB): grime at the foot, corners, streaks, tone per wall and, with a texture, the strip of moss
//     (MASONRY_MOSS) chosen per texel with dithering; attributes `masonry` (vec4) and `tint`;
//   - the terrain's ground (MIX, textures.js): three more textures chosen per texel by the attribute `floor`.
// Materials are shared (cache by key): the highlight goes on the mesh (renderOverlay), not on the material.
import { B, lin } from "./engine.js";
import { MASONRY } from "../masonry.mjs";
import { SIDE, TEXELS_PER_METRE } from "../materials.mjs";

/** What the style shares (style.js sets it; it is copied into each material when painting it). */
export const U = {
  style: 0, ramp: 0, steps: 6, dither: 0.9, speck: 0.3, ceiling: 1.2, shadowTint: new B.Color3(1, 1, 1), lightTint: new B.Color3(1, 1, 1),
  fog: 0, fogStart: 20, fogEnd: 120, fogCurve: 1, fogColour: new B.Color3(), spotlight: new B.Vector3(),
};
/** The grime of the walls: 0 = no grime, moss or tone ("detail" layer off). */
export const U_MASONRY = { grime: 1 };

const UNIFORMS = [
  ["uStyle", 1], ["uRamp", 1], ["uSteps", 1], ["uRampDither", 1], ["uGrain", 1], ["uCeiling", 1], ["uShadowTint", 3], ["uLightTint", 3],
  ["uFog", 1], ["uFogStart", 1], ["uFogEnd", 1], ["uFogCurve", 1], ["uFogColour", 3], ["uFocus", 3],
  ["uGrime", 1], ["uMasonryGrime", 4], ["uMasonryStreak", 4], ["uMasonryMoss", 2],
];
const TYPE = { 1: "float", 2: "vec2", 3: "vec3", 4: "vec4" };

const FUNCTIONS = `
#ifdef MASONRY_MOSS
uniform sampler2D uMossMap;
#endif
#ifdef MIX
uniform sampler2D uFloor0, uFloor1, uFloor2;
varying vec3 vFloor;
#endif
#ifdef FAB
varying vec4 vMasonry;
varying float vTint;
#endif
float forgeBayer(vec2 p) { ivec2 q = ivec2(mod(floor(p), 4.0)); int m[16] = int[](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); return (float(m[q.y * 4 + q.x]) + 0.5) / 16.0; }
float forgeHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float masonryHash(float x) { return fract(sin(x * 12.9898 + 4.1) * 43758.5453); }
vec3 forgeToLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 forgeRamp(vec3 irr, vec3 albedo, vec3 p) {
  float lev = max(dot(irr, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  float t = clamp(lev / uCeiling, 0.0, 1.0);
  float d = (forgeBayer(gl_FragCoord.xy) - 0.5) * uRampDither + (forgeHash(floor(p * 32.0 + 0.001)) - 0.5) * uGrain;
  float q = clamp(floor(t * uSteps + 0.5 + d), 0.0, uSteps) / uSteps;
  vec3 tone = floor(irr / lev * 6.0 + 0.5) / 6.0;
  return albedo * tone * q * uCeiling * mix(uShadowTint, uLightTint, q);
}`;

// after reading the texture (sRGB): the ground or moss that falls on this texel, and to linear
const TEXTURE = `
#ifdef MIX
{
  float threshold = forgeBayer(vDiffuseUV * ${SIDE.toFixed(1)});
  if (vFloor.x > threshold) baseColor = texture2D(uFloor0, vDiffuseUV); else if (vFloor.y > threshold) baseColor = texture2D(uFloor1, vDiffuseUV); else if (vFloor.z > threshold) baseColor = texture2D(uFloor2, vDiffuseUV);
}
#endif
#if defined(FAB) && defined(MASONRY_MOSS)
if (uGrime > 0.5) {
  float colM = floor(vMasonry.y * ${(TEXELS_PER_METRE / 2).toFixed(1)});
  float edge = uMasonryMoss.x + (masonryHash(colM * 0.37) - 0.5) * uMasonryMoss.y;
  if (1.0 - vMasonry.x / max(edge, 0.01) > forgeBayer(vDiffuseUV * ${SIDE.toFixed(1)})) baseColor.rgb = texture2D(uMossMap, vDiffuseUV).rgb;
}
#endif
baseColor.rgb = forgeToLinear(baseColor.rgb);`;

// after the vertex colour: the grime (vMasonry = height above the ground, position along, length, height of the room)
const GRIME = `
#ifdef FAB
if (uGrime > 0.5) {
  float h = vMasonry.x, a = vMasonry.y, L = vMasonry.z, H = vMasonry.w;
  float col = floor(a * ${(TEXELS_PER_METRE / 2).toFixed(1)});
  float g = mix(uMasonryGrime.x, 1.0, smoothstep(0.0, uMasonryGrime.y, h));
  g *= mix(uMasonryGrime.z, 1.0, smoothstep(0.0, uMasonryGrime.w, min(a, L - a)));
  if (masonryHash(col) < uMasonryStreak.x) {
    float length = uMasonryStreak.z * (0.3 + 0.7 * masonryHash(col + 17.0));
    g *= 1.0 - uMasonryStreak.y * clamp((h - (H - length)) / length, 0.0, 1.0);
  }
  baseColor.rgb *= g * vTint;
}
#endif`;

// the light: diffuse (with shadows) + ambient, times the albedo; ramp and fog if there is a style
const FINAL = `
{
  vec3 albedoF = diffuseColor * baseColor.rgb;
  #ifdef STYLE_UNLIT
  color.rgb = albedoF;
  #else
  vec3 irrF = diffuseBase + vAmbientColor / max(diffuseColor, vec3(0.004));
  color.rgb = (uStyle > 0.5 && uRamp > 0.5) ? forgeRamp(irrF, albedoF, vPositionW) : irrF * albedoF;
  color.rgb += vEmissiveColor;
  #endif
  if (uStyle > 0.5 && uFog > 0.5) {
    float fN = pow(clamp((distance(vPositionW, uFocus) - uFogStart) / max(0.001, uFogEnd - uFogStart), 0.0, 1.0), uFogCurve);
    color.rgb = mix(color.rgb, uFogColour, fN);
  }
}`;

/** The plugin of each material. op: { unlit, isMasonry, moss (texture), mix ([3 textures]) }. */
export class ForgePlugin extends B.MaterialPluginBase {
  constructor(material, op = {}) {
    super(material, "Forge", 300, { FORGE: false, STYLE_UNLIT: false, FAB: false, MASONRY_MOSS: false, MIX: false });
    this.op = op;
    this._enable(true);
  }
  getClassName() { return "ForgePlugin"; }
  isCompatible(language) { return language === B.ShaderLanguage.GLSL; }
  prepareDefines(d) {
    d.FORGE = true; d.STYLE_UNLIT = !!this.op.unlit; d.FAB = !!this.op.isMasonry; d.MASONRY_MOSS = !!(this.op.isMasonry && this.op.moss && this._material.diffuseTexture);
    d.MIX = !!this.op.mix;
  }
  getAttributes(attributes, scene, mesh) {
    if (this.op.isMasonry) attributes.push("masonry", "tint");
    if (this.op.mix) attributes.push("floor");
  }
  getSamplers(s) { s.push("uMossMap", "uFloor0", "uFloor1", "uFloor2"); }
  getUniforms() {
    return {
      ubo: UNIFORMS.map(([name, size]) => ({ name, size, type: TYPE[size] })),
      fragment: UNIFORMS.map(([n, s]) => `uniform ${TYPE[s]} ${n};`).join("\n"),
    };
  }
  bindForSubMesh(ubo) {
    const F = MASONRY;
    ubo.updateFloat("uStyle", U.style); ubo.updateFloat("uRamp", U.ramp); ubo.updateFloat("uSteps", U.steps); ubo.updateFloat("uRampDither", U.dither);
    ubo.updateFloat("uGrain", U.speck); ubo.updateFloat("uCeiling", U.ceiling); ubo.updateColor3("uShadowTint", U.shadowTint); ubo.updateColor3("uLightTint", U.lightTint);
    ubo.updateFloat("uFog", U.fog); ubo.updateFloat("uFogStart", U.fogStart); ubo.updateFloat("uFogEnd", U.fogEnd); ubo.updateFloat("uFogCurve", U.fogCurve);
    ubo.updateColor3("uFogColour", U.fogColour); ubo.updateVector3("uFocus", U.spotlight);
    ubo.updateFloat("uGrime", U_MASONRY.grime);
    ubo.updateFloat4("uMasonryGrime", F.grime.depth, F.grime.height, F.grime.corner, F.grime.width);
    ubo.updateFloat4("uMasonryStreak", F.streaks.part, F.streaks.strength, F.streaks.length, 0);
    ubo.updateFloat2("uMasonryMoss", F.moss.height, F.moss.noise);
    if (this.op.isMasonry && this.op.moss) ubo.setTexture("uMossMap", this.op.moss);
    if (this.op.mix) this.op.mix.forEach((t, i) => ubo.setTexture(`uFloor${i}`, t));
  }
  getActiveTextures(list) { if (this.op.moss) list.push(this.op.moss); if (this.op.mix) list.push(...this.op.mix); }
  getCustomCode(type) {
    if (type === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
#ifdef FAB
attribute vec4 masonry; attribute float tint; varying vec4 vMasonry; varying float vTint;
#endif
#ifdef MIX
attribute vec3 floor; varying vec3 vFloor;
#endif`,
        CUSTOM_VERTEX_MAIN_END: `
#ifdef FAB
vMasonry = masonry; vTint = tint;
#endif
#ifdef MIX
vFloor = floor;
#endif`,
      };
    }
    return { CUSTOM_FRAGMENT_DEFINITIONS: FUNCTIONS, CUSTOM_FRAGMENT_UPDATE_ALPHA: TEXTURE, CUSTOM_FRAGMENT_UPDATE_DIFFUSE: GRIME, CUSTOM_FRAGMENT_BEFORE_FOG: FINAL };
  }
}

// ── the materials factory ──
let scene = null;
const cache = new Map();
/** All the materials made (style.js and light.js change how many lights they take). */
export const ALL = new Set();
let lightsPerMaterial = 4;
/** The scene they are made in (once, at start). */
export function useScene(s) { scene = s; }
/** How many lights each material takes (Babylon recompiles those that change). */
export function setLightsPerMaterial(n) { lightsPerMaterial = n; for (const m of ALL) m.maxSimultaneousLights = n; }
/** Again the current ones: the glTF loader raises every material's to the scene's number of lights. */
export const restoreLights = () => setLightsPerMaterial(lightsPerMaterial);

function make(key, op, build) {
  if (cache.has(key)) return cache.get(key);
  const m = new B.StandardMaterial(`m${cache.size}`, scene);
  m.specularColor = new B.Color3(0, 0, 0);
  m.maxSimultaneousLights = lightsPerMaterial;
  build(m);
  m.ambientColor = m.diffuseColor.clone();
  m.metadata = { op };
  m.plugin = new ForgePlugin(m, op);
  cache.set(key, m); ALL.add(m);
  return m;
}
const transparent = (m, alpha) => { if (alpha < 1) { m.alpha = alpha; m.disableDepthWrite = true; } };
const colourKey = (c) => (c instanceof B.Color3 ? c.toHexString() : String(c));

/** A flat-colour material (sRGB, like the mock-up's). op: { alpha, emissive, unlit, isMasonry, vertices, twoSided }. */
export function material(c, { alpha = 1, emissive = 0, unlit = false, isMasonry = false, twoSided = false } = {}) {
  const op = { unlit, isMasonry };
  return make(`c|${colourKey(c)}|${alpha}|${emissive}|${unlit}|${isMasonry}|${twoSided}`, op, (m) => {
    m.diffuseColor = c instanceof B.Color3 ? c.clone() : lin(c);
    if (emissive) m.emissiveColor = lin(emissive);
    transparent(m, alpha);
    m.backFaceCulling = !twoSided;
  });
}
/** A material with a texture (a Babylon Texture). op: { alpha, cutout, isMasonry, moss, mix, color }. */
export function texturedMaterial(tex, { alpha = 1, cutout = false, isMasonry = false, moss = null, mix = null, color = null, twoSided = false } = {}) {
  const op = { isMasonry, moss: isMasonry ? moss : null, mix };
  const key = ["t", tex.uniqueId, alpha, cutout, isMasonry, moss?.uniqueId, mix?.map((t) => t.uniqueId).join("+"), color ? colourKey(color) : "", twoSided].join("|");
  return make(key, op, (m) => {
    m.diffuseColor = color ? (color instanceof B.Color3 ? color.clone() : lin(color)) : new B.Color3(1, 1, 1);
    m.diffuseTexture = tex;
    transparent(m, alpha);
    if (cutout) { tex.hasAlpha = true; m.useAlphaFromDiffuseTexture = false; m.transparencyMode = B.Material.MATERIAL_ALPHATEST; m.alphaCutOff = 0.5; }
    m.backFaceCulling = !twoSided;
  });
}
