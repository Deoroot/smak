// Forge viewer (Babylon), the "Style" selector and the final pass, like the old style file. Each style is a file of
// styles/ (plain = the mock-up). With any other one it is painted with the light of the place's profile (sky-profile.mjs:
// sky, ambient light, sky light with shadow, fog) and per pixel:
//   - low internal resolution (lines): the engine paints fewer pixels (setHardwareScalingLevel) and the canvas is
//     enlarged without smoothing (CSS pixelated);
//   - ramp and fog: in each material (U of material.js);
//   - outline: depth and normals of Babylon's GeometryBufferRenderer;
//   - screen bits and dither, vignette, exposure and the step to sRGB: the final pass (PostProcess), which always runs
//     (with "plain" it only does the exposure and the sRGB: everything is painted in linear).
import { B, lin, md, meshesOf } from "./engine.js";
import { U, ALL } from "./material.js";
import { environmentProfile } from "../sky-profile.mjs";

/** The selector's styles (styles/<name>.json). */
export const STYLES = ["plain", "psx", "ramps"];
/** Side of the sky light's shadow map (px) and its bias (Babylon). */
export const SHADOW = 4096, BIAS = 0.0004, NORMAL_BIAS = 0.03;
/** Radius of the sky dome (m) and scale of its clouds' noise (like the old sky file). */
export const SKY_RADIUS = 400, CLOUD_SCALE = 1.4;

/** A ramp tint: the colour (sRGB hex) in linear with luminance 1. */
const tint = (hex) => { const c = lin(hex), l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b || 1; return c.scale(1 / l); };

// ── the sky dome (Godot's ProceduralSkyMaterial calculation and a band of still clouds) ──
B.Effect.ShadersStore.forgeSkyVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 world, viewProjection;
uniform vec3 uEye;
varying vec3 vDir;
void main() { vec4 w = world * vec4(position, 1.0); vDir = w.xyz - uEye; gl_Position = viewProjection * w; }`;
B.Effect.ShadersStore.forgeSkyFragmentShader = `
precision highp float;
uniform vec3 uZenith, uHorizon, uGround, uBelow, uCloudColour;
uniform float uCurve, uClouds, uCloudsHigh, uScale;
varying vec3 vDir;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noiseAt(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), u.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { return noiseAt(p) * 0.55 + noiseAt(p * 2.1 + 3.7) * 0.28 + noiseAt(p * 4.3 + 9.1) * 0.17; }
void main() {
  vec3 d = normalize(vDir);
  float f = clamp(d.y, -1.0, 1.0), ang = 1.0 - acos(f) / 1.5707963;
  vec3 c = ang >= 0.0 ? mix(uHorizon, uZenith, clamp(1.0 - pow(1.0 - ang, 1.0 / max(uCurve, 0.001)), 0.0, 1.0))
                      : mix(uGround, uBelow, clamp(1.0 - pow(1.0 + ang, 50.0), 0.0, 1.0));
  float elev = ang * 90.0;
  if (uClouds > 0.0 && elev > 0.3 && elev < uCloudsHigh) {
    vec2 p = d.xz / max(d.y, 0.035) * uScale;
    float n = fbm(p);
    float band = smoothstep(0.3, 3.0, elev) * (1.0 - smoothstep(uCloudsHigh * 0.55, uCloudsHigh, elev));
    float k = smoothstep(1.0 - uClouds, 1.0 - uClouds + 0.12, n) * band;
    c = mix(c, uCloudColour * (0.8 + 0.4 * n), k);
  }
  gl_FragColor = vec4(c, 1.0);
}`;
function createSky(scene) {
  const mat = new B.ShaderMaterial("sky", scene, "forgeSky", {
    attributes: ["position"], uniforms: ["world", "viewProjection", "uEye", "uZenith", "uHorizon", "uGround", "uBelow", "uCloudColour", "uCurve", "uClouds", "uCloudsHigh", "uScale"],
  });
  mat.backFaceCulling = false; mat.disableDepthWrite = true;
  const mesh = B.MeshBuilder.CreateSphere("sky", { diameter: SKY_RADIUS * 2, segments: 24 }, scene);
  mesh.material = mat; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.renderingGroupId = 0;
  Object.assign(md(mesh), { sky: true, noShadow: true });
  // centred on the camera each frame, and the first to be painted
  scene.onBeforeRenderObservable.add(() => { const c = scene.activeCamera; if (c) mesh.position.copyFrom(c.globalPosition); });
  mat.onBindObservable.add(() => mat.getEffect()?.setVector3("uEye", scene.activeCamera.globalPosition));
  mesh.setEnabled(false);
  return {
    mesh,
    set(p) {
      const c = p.sky;
      mat.setColor3("uZenith", lin(c.zenith)); mat.setColor3("uHorizon", lin(c.horizon)); mat.setColor3("uGround", lin(c.floor)); mat.setColor3("uBelow", lin(c.lower));
      mat.setFloat("uCurve", c.curve); mat.setColor3("uCloudColour", lin(p.clouds.color)); mat.setFloat("uClouds", p.clouds.amount); mat.setFloat("uCloudsHigh", p.clouds.height); mat.setFloat("uScale", CLOUD_SCALE);
    },
  };
}

// ── the final pass ──
B.Effect.ShadersStore.forgeFinalFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler, tDepth, tNormal;
uniform vec2 uRes;
uniform float uBits, uDither, uExposure, uOutline, uOutlineStrength, uOutlineDepth, uOutlineNormal, uOrtho;
uniform vec3 uVignette;
float bayer(vec2 p) { ivec2 q = ivec2(mod(floor(p), 4.0)); int m[16] = int[](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); return (float(m[q.y * 4 + q.x]) + 0.5) / 16.0; }
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
void main() {
  vec3 c = texture2D(textureSampler, vUV).rgb * uExposure;
  if (uOutline > 0.5) {
    float d0 = abs(texture2D(tDepth, vUV).x), limit = uOutlineDepth * (uOrtho > 0.5 ? 40.0 : d0), isEdge = 0.0;
    vec3 n0 = normalize(texture2D(tNormal, vUV).xyz);
    for (int k = 0; k < 4; k++) {
      vec2 o = k == 0 ? vec2(1, 0) : k == 1 ? vec2(-1, 0) : k == 2 ? vec2(0, 1) : vec2(0, -1);
      vec2 uv2 = vUV + o / uRes;
      float d1 = abs(texture2D(tDepth, uv2).x);
      vec3 n1 = normalize(texture2D(tNormal, uv2).xyz);
      if (d0 > 0.0 && (d1 - d0 > limit || d1 == 0.0)) isEdge = 1.0;
      else if (abs(d1 - d0) <= limit && dot(n0, n1) < uOutlineNormal && d1 > d0) isEdge = max(isEdge, 0.6);
    }
    c *= mix(1.0, uOutlineStrength, isEdge);
  }
  c = toSrgb(clamp(c, 0.0, 1.0));
  if (uVignette.x > 0.0) {
    float r = length(vUV - 0.5) * 2.0;
    c *= 1.0 - uVignette.x * smoothstep(uVignette.y - uVignette.z, uVignette.y, r);
  }
  if (uBits < 7.99) {
    float n = exp2(uBits) - 1.0, d = (bayer(gl_FragCoord.xy) - 0.5) * uDither;
    c = clamp(floor(c * n + 0.5 + d), 0.0, n) / n;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

/**
 * scene, camera (camera.js's), base: the mock-up's lights (they are turned off with a style or with "Light").
 * Returns { active, name, load, set, setByHand, refresh, refreshShadows, draw, info, profile, profileOf, shadows }.
 */
export function createStyle({ scene: scene, camera: camera, base }) {
  const engine = scene.getEngine(), canvas = engine.getRenderingCanvas();
  const styles = new Map(), profiles = new Map(), sky = createSky(scene);
  const sun = new B.DirectionalLight("styleSun", new B.Vector3(0, -1, 0), scene);
  sun.autoUpdateExtends = false; sun.autoCalcShadowZBounds = false; sun.setEnabled(false);
  const shadow = new B.ShadowGenerator(SHADOW, sun);
  shadow.usePercentageCloserFiltering = true; shadow.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM;
  shadow.bias = BIAS; shadow.normalBias = NORMAL_BIAS;
  shadow.getShadowMap().refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  let style = null, profile = null, name = "plain", profileName = null, world = null, lightOn = false, last = null, gb = null, exposure = 1;
  const empty = B.RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene, false);
  const post = new B.PostProcess("forgeFinal", "forgeFinal", ["uRes", "uBits", "uDither", "uExposure", "uOutline", "uOutlineStrength", "uOutlineDepth", "uOutlineNormal", "uOrtho", "uVignette"], ["tDepth", "tNormal"], 1, camera);
  post.onApply = (ef) => {
    const C = style?.outline && gb, V = style?.vignette;
    ef.setFloat2("uRes", post.width, post.height);
    ef.setFloat("uBits", style?.bits ?? 8); ef.setFloat("uDither", style?.dither ?? 0); ef.setFloat("uExposure", exposure * (style ? profile?.exposure ?? 1 : 1));
    ef.setFloat("uOutline", C ? 1 : 0); ef.setFloat("uOrtho", camera.mode === B.Camera.ORTHOGRAPHIC_CAMERA ? 1 : 0);
    if (C) {
      ef.setFloat("uOutlineStrength", style.outline.strength); ef.setFloat("uOutlineDepth", style.outline.depth); ef.setFloat("uOutlineNormal", style.outline.normal);
      const t = gb.getGBuffer().textures;
      ef.setTexture("tDepth", t[gb.getTextureIndex(B.GeometryBufferRenderer.DEPTH_TEXTURE_TYPE)]);
      ef.setTexture("tNormal", t[gb.getTextureIndex(B.GeometryBufferRenderer.NORMAL_TEXTURE_TYPE)]);
    } else { ef.setTexture("tDepth", empty); ef.setTexture("tNormal", empty); } // with nothing set, the unit may hold a shadow map (and the drawing fails)
    ef.setFloat3("uVignette", V?.strength ?? 0, V?.radius ?? 1, V?.softness ?? 0.5);
  };

  /** What casts shadow and receives it: the whole world except the transparent and what is marked noShadow. */
  function shadows(on) {
    const list = [];
    for (const o of world ? meshesOf(world) : []) {
      const d = md(o), yes = on && !d.noShadow && !d.sky;
      o.receiveShadows = yes;
      if (yes && (o.material?.alpha ?? 1) >= 1 && !d.annotation) list.push(o);
    }
    shadow.getShadowMap().renderList = list;
    shadow.getShadowMap().resetRefreshCounter();
  }
  /** Fits the sky light's shadow to the place's box ([[x0,y0,z0],[x1,y1,z1]]) and aims it. */
  function aim(box) {
    const c = new B.Vector3((box[0][0] + box[1][0]) / 2, (box[0][1] + box[1][1]) / 2, (box[0][2] + box[1][2]) / 2);
    const r = Math.max(box[1][0] - box[0][0], box[1][2] - box[0][2]) * 0.55 + 6;
    const a = (profile.sun.height * Math.PI) / 180, b = (profile.sun.heading * Math.PI) / 180;
    const pos = c.add(new B.Vector3(Math.sin(b) * Math.cos(a) * 250, Math.sin(a) * 250, -Math.cos(b) * Math.cos(a) * 250));
    sun.position = pos; sun.direction = c.subtract(pos).normalize();
    sun.orthoLeft = -r; sun.orthoRight = r; sun.orthoTop = r; sun.orthoBottom = -r; sun.shadowMinZ = 10; sun.shadowMaxZ = 520;
    shadow.getShadowMap().resetRefreshCounter();
  }
  function setLights() {
    const on = !!style && !lightOn;
    sun.setEnabled(on);
    for (const b of base) b.setEnabled(!style && !lightOn);
    if (!lightOn) scene.ambientColor = on && profile ? lin(profile.ambient.color, profile.ambient.energy) : new B.Color3(0, 0, 0);
    if (!style || !profile) return;
    sun.diffuse = lin(profile.sun.color); sun.intensity = profile.sun.energy; sun.specular = new B.Color3(0, 0, 0);
  }
  /** The internal resolution: `lines` high, in blocks of block px. The canvas measures whole blocks (what is left over
   *  of the view, less than a block, stays at the top and right, outside), stuck to the bottom left: like three's. */
  function scale() {
    const box = canvas.parentElement, cw = Math.max(1, box.clientWidth), ch = Math.max(1, box.clientHeight);
    const size = style?.lines ? Math.max(1, Math.round(ch / style.lines)) : 1;
    const w = `${Math.ceil(cw / size) * size}px`, h = `${Math.ceil(ch / size) * size}px`;
    if (canvas.style.width !== w || canvas.style.height !== h) { canvas.style.width = w; canvas.style.height = h; engine.resize(); }
    if (engine.getHardwareScalingLevel() !== size) engine.setHardwareScalingLevel(size);
    canvas.style.imageRendering = size > 1 ? "pixelated" : "auto";
    return size;
  }
  /** The outline: the GeometryBufferRenderer only with the world's (neither the sky nor the annotations). */
  function outline() {
    if (style?.outline) {
      gb ??= scene.enableGeometryBufferRenderer();
      gb.generateNormalsInWorldSpace = true;
      gb.renderList = world ? meshesOf(world).filter((o) => !md(o).sky && !md(o).annotation) : [];
    } else if (gb) { scene.disableGeometryBufferRenderer(); gb = null; }
  }

  return {
    get active() { return !!style; },
    get name() { return name; },
    async load(n, profileUrl) {
      if (n !== "plain" && !styles.has(n)) {
        const r = await fetch(`/styles/${n}.json`);
        if (!r.ok) throw new Error(`styles/${n}.json: HTTP ${r.status}`);
        styles.set(n, await r.json());
      }
      if (profileUrl && !profiles.has(profileUrl)) {
        const r = await fetch(`/sheet-files/${profileUrl}`);
        if (!r.ok) throw new Error(`${profileUrl}: HTTP ${r.status}`);
        profiles.set(profileUrl, environmentProfile(await r.text()));
      }
    },
    /** Sets style n with the profile of profileUrl (or a profile by hand) over the world; box: the place's or its surroundings'. */
    set(n, profileUrl, m, box, light) {
      name = n; style = n === "plain" ? null : styles.get(n); world = m; lightOn = !!light;
      profile = typeof profileUrl === "object" && profileUrl ? profileUrl : profiles.get(profileUrl) ?? null; profileName = typeof profileUrl === "string" ? profileUrl : profile?.name ?? null;
      if (style && !profile) throw new Error("a style needs the place's profile (surroundings.profiles in the sheet)");
      U.style = style ? 1 : 0;
      const R = style?.ramp;
      U.ramp = R ? 1 : 0;
      if (R) Object.assign(U, { steps: R.steps, dither: R.dither, speck: R.speck, ceiling: R.ceiling, shadowTint: tint(R.shadow_tint), lightTint: tint(R.light_tint) });
      const N = style && profile.fog && style.fog !== false ? profile.fog : null;
      U.fog = N ? 1 : 0;
      if (N) Object.assign(U, { fogStart: N.start, fogEnd: N.end, fogCurve: N.curve, fogColour: lin(N.color, N.energy) });
      sky.mesh.setEnabled(!!style);
      if (style) { sky.set(profile); aim(box); }
      setLights();
      this.refresh(m, light);
    },
    setByHand(obj, m, box, light) { styles.set("(by hand)", obj); this.set("(by hand)", profile, m, box, light); },
    /** After changing materials or models (textures, Light): redoes the shadows and the outline. */
    refresh(m, light) {
      world = m; lightOn = !!light;
      if (style) shadows(true); else if (!lightOn) shadows(false);
      setLights(); outline(); scale();
      for (const x of ALL) x.markAsDirty(B.Material.MiscDirtyFlag);
    },
    refreshShadows() { if (style) shadow.getShadowMap().resetRefreshCounter(); },
    /** Before painting: the fog's focus and the exposure (that of "Light"). Returns whether there is a style. */
    draw(focus, ex = 1) {
      U.spotlight.copyFrom(focus); exposure = ex;
      const size = scale();
      last = { width: canvas.clientWidth, height: canvas.clientHeight, internal: [engine.getRenderWidth(), engine.getRenderHeight()], block: size };
      return !!style;
    },
    info() {
      return { style: name, profile: profileName, ...(last ?? {}), bits: style?.bits ?? 8, ramp: style?.ramp ?? null, outline: style?.outline ?? null,
        fog: U.fog ? { start: U.fogStart, end: U.fogEnd, color: profile.fog.color } : null, sky: profile?.sky ?? null, sun: profile?.sun ?? null };
    },
    get profile() { return profile; },
    profileOf: (url) => profiles.get(url) ?? null,
    /** The style's sun shadow (light.js shares the list of what casts shadow). */
    shadows,
  };
}
