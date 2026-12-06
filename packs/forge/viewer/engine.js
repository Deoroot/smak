// The forge viewer (Babylon): what the engine part shares. All of Babylon comes in through here (the package index: it
// registers everything it brings, without the hand-written Register* calls of the test in tools/babylon/), plus some helpers:
//   - colours: the mock-up's hex values are sRGB; the viewer paints in linear (viewer/material.js) and the final pass
//     (viewer/style.js) goes back to sRGB, as three did with its colour management;
//   - three's rotations (Euler XYZ) as Babylon quaternions;
//   - meshes of loose triangles (geometry.mjs) and metadata (what was userData in three);
//   - the falloff of Godot's point lights ((1 - (d/range)^4)^2 / d^ATTENUATION) in place of Babylon's linear one.
// The scene uses useRightHandedSystem: x, y, z of the plan are used as they are (X east, Y up, Z south), as in three.
import * as B from "@babylonjs/core/index.js";
import "@babylonjs/loaders/glTF/2.0/index.js";
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore.js";
import "@babylonjs/core/Shaders/ShadersInclude/lightsFragmentFunctions.js";

export { B };

/** The attenuation of point lights (the one in lights.mjs: every source carries 1, as in Godot). */
export const ATTENUATION = 1;

// ── Godot's falloff on the StandardMaterial's point lights ──
{
  const k = "lightsFragmentFunctions", stale = "attenuation=max(0.,1.0-length(direction)/range);";
  const s = ShaderStore.IncludesShadersStore[k];
  if (!s?.includes(stale)) throw new Error("Babylon changed lightsFragmentFunctions: check the falloff of the lights (viewer/engine.js)");
  ShaderStore.IncludesShadersStore[k] = s.replace(stale, `{float dL=length(direction);attenuation=pow(max(1.0-pow(dL/range,4.0),0.0),2.0)/max(pow(dL,${ATTENUATION.toFixed(1)}),1e-4);}`);
}

/** sRGB (0..1) to linear. */
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** A colour of the mock-up ("#rrggbb", number 0xrrggbb, [r, g, b] sRGB 0..1 or a Color3 already linear) in linear. */
export function lin(c, k = 1) {
  if (c instanceof B.Color3) return c.scale(k);
  if (Array.isArray(c)) return new B.Color3(toLinear(c[0]) * k, toLinear(c[1]) * k, toLinear(c[2]) * k);
  const h = typeof c === "number" ? `#${c.toString(16).padStart(6, "0")}` : c;
  const s = B.Color3.FromHexString(h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h);
  return new B.Color3(toLinear(s.r) * k, toLinear(s.g) * k, toLinear(s.b) * k);
}
/** Mix of two linear colours (like three's Color.lerp, which mixes in linear). */
export const mix = (a, b, t) => B.Color3.Lerp(a, b, t);
/** HSL of a linear colour (like three's getHSL: in the working space, linear). */
export function hsl(c) {
  const s = [c.r, c.g, c.b];
  const mx = Math.max(...s), mn = Math.min(...s), l = (mx + mn) / 2;
  if (mx === mn) return { h: 0, s: 0, l };
  const d = mx - mn, sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === s[0] ? (s[1] - s[2]) / d + (s[1] < s[2] ? 6 : 0) : mx === s[1] ? (s[2] - s[0]) / d + 2 : (s[0] - s[1]) / d + 4;
  return { h: h / 6, s: sat, l };
}
/** The linear colour of an HSL (like three's setHSL: in linear). */
export function fromHsl(h, s, l) {
  h = ((h % 1) + 1) % 1; s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l));
  const f = (p, q, t) => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * 6 * (2 / 3 - t) : p; };
  let r = l, g = l, b = l;
  if (s > 0) { const q = l <= 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3); }
  return new B.Color3(r, g, b);
}

/** three's rotation (Euler XYZ, radians) as a Babylon quaternion (same axes with useRightHandedSystem). */
export function turnXYZ(x, y, z) {
  const m = B.Matrix.RotationZ(z).multiply(B.Matrix.RotationY(y)).multiply(B.Matrix.RotationX(x));
  return B.Quaternion.FromRotationMatrix(m);
}

/** The metadata of a node (what was userData in three). */
export const md = (o) => (o.metadata ??= {});

/** A new mesh with faces counter-clockwise seen from outside (like three and geometry.mjs): Babylon defaults to
 *  clockwise, also with useRightHandedSystem (its own constructors already build their data that way). */
export function newMesh(name, scene) {
  const m = new B.Mesh(name, scene);
  m.sideOrientation = B.Material.CounterClockWiseSideOrientation;
  return m;
}
/** A mesh of loose triangles { pos, nor } (geometry.mjs), with indices 0..n-1. */
export function meshOf(name, { pos, nor, uv = null, col = null }, scene) {
  const m = newMesh(name, scene), vd = new B.VertexData();
  vd.positions = pos; vd.normals = nor; vd.indices = Array.from({ length: pos.length / 3 }, (_, i) => i);
  if (uv) vd.uvs = uv;
  if (col) vd.colors = col;
  vd.applyToMesh(m);
  return m;
}

/** A group (what was Group in three): a TransformNode with its metadata. */
export function group(name, scene, parent = null) {
  const g = new B.TransformNode(name, scene);
  if (parent) g.parent = parent;
  md(g);
  return g;
}

/** The meshes of a node and of what is inside it (itself included if it is a mesh). */
export function meshesOf(node) {
  const out = node instanceof B.AbstractMesh ? [node] : [];
  return out.concat(node.getChildMeshes(false));
}

/** The background colour (sRGB hex); the hex is kept as it is (md(scene).depth) to read it back without rounding. */
export function setBackground(scene, hex) { scene.clearColor = B.Color4.FromColor3(lin(hex), 1); md(scene).depth = hex.toLowerCase(); }
