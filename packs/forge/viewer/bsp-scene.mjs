// The compiled map for the forge viewer (Node side): the .bsp read and meshed by the kit's own scene (check/maps/scene3d.mjs,
// what `smak map-viewer` draws), turned into the forge's axes and metres, with its textures and lightmaps as pictures, and
// the sheet held against it (compare.mjs) for the "differences" view. serve.mjs serves it under /bsp/:
//   /bsp/scene.json   { name, batches: [{ texture, kind, positions, uv, luv }], textures: [{ name, flat }], lightmap,
//                     compare: { ok, faults, notes, marks, samples } }   positions in metres (x east, y up, z south)
//   /bsp/tex/<n>.png  a texture (the game's, from the --game folders; otherwise a flat colour); /bsp/lightmap.png
import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { png } from "../../../core/image.mjs";
import { readBsp } from "../../../core/maps/bsp.mjs";
import { sceneOf3d, sceneTextureRgba } from "../../../check/maps/scene3d.mjs";
import { forge, loadSheet } from "../sheets.mjs";
import { compare } from "../compare.mjs";
import { SCALE } from "../goldsrc.mjs";

/** The scene of a compiled map for the viewer, and its pictures: `{ json, picture(path) }`. */
export function bspScene({ file, games = [], sheet = null, seed = 1 }) {
  const bsp = readBsp(readFileSync(file)), plan = sheet ? forge(loadSheet(sheet), seed) : null, k = plan?.profile?.scale ?? SCALE;
  const scene = sceneOf3d(bsp, { folders: games, models: false });
  const batches = scene.world.filter((b) => b.kind !== "tool").map((b) => {
    const p = b.positions, positions = new Array(p.length);
    for (let i = 0; i < p.length; i += 3) { positions[i] = p[i] / k; positions[i + 1] = p[i + 2] / k; positions[i + 2] = -p[i + 1] / k; }
    return { texture: b.texture, kind: b.kind, positions, uv: b.uv, luv: b.luv ?? null }; // luv: on the lightmaps' picture, 0 to 1
  });
  const textures = scene.textures.map((t) => ({ name: t.name, flat: t.flat ?? meanOf(t) }));
  const json = JSON.stringify({ name: basename(file), version: statSync(file).mtimeMs, batches, textures, lightmap: Boolean(scene.lightmap), compare: plan ? compare(plan, bsp, { file }) : null });
  const pictures = new Map();
  const picture = (path) => {
    if (!pictures.has(path)) {
      const n = /^tex\/(\d+)\.png$/.exec(path), entry = n ? scene.textures[Number(n[1])] : null;
      if (entry) { const { width, height, rgba } = sceneTextureRgba(entry); pictures.set(path, png(width, height, rgba)); }
      else if (path === "lightmap.png" && scene.lightmap) pictures.set(path, png(scene.lightmap.width, scene.lightmap.height, scene.lightmap.rgba));
      else return null;
    }
    return pictures.get(path);
  };
  return { json, picture };
}

/** A texture's mean colour (for the flat look). */
function meanOf(t) {
  if (!t.pixels || !t.palette) return [128, 128, 128];
  const sum = [0, 0, 0], step = Math.max(1, Math.floor(t.pixels.length / 4096));
  let n = 0;
  for (let i = 0; i < t.pixels.length; i += step, n++) for (let c = 0; c < 3; c++) sum[c] += t.palette[t.pixels[i] * 3 + c];
  return sum.map((v) => Math.round(v / n));
}

/** A route handler for serve.mjs: answers /bsp/... (true) or leaves the route (false). The scene is made again when the
 *  .bsp changes. */
export function bspRoutes(options) {
  let kept = null;
  const current = () => { const v = statSync(options.file).mtimeMs; if (kept?.v !== v) kept = { v, ...bspScene(options) }; return kept; };
  return (route, res) => {
    if (!route.startsWith("/bsp/")) return false;
    const now = current(), path = route.slice(5);
    if (path === "scene.json") { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(now.json); return true; }
    const p = now.picture(path);
    if (p) res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" }).end(p); else res.writeHead(404).end("not here");
    return true;
  };
}
