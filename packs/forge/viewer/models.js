// Forge viewer (Babylon): the props' models (models.mjs, library in models/*.mod). Each prop with a model carries a
// node `forgeModel` with one mesh per material, already sized to its box; the box stays invisible to be picked with
// the mouse and to collide when walking (the model's meshes do not collide). With "Textures: painted" each mesh with a
// forge material (md.mat) is painted like a wall; the #rrggbb colours stay flat.
import { md, meshOf, group } from "./engine.js";
import { material } from "./material.js";
import { readModels, propModel, materialColour } from "../models.mjs";
import text from "../models/monastery.mod"; // esbuild brings it in as text (bundle.mjs)

const lib = readModels(text, "monastery.mod");
if (lib.errors.length) console.error("models:", lib.errors);

/** Is there a model for this kind of prop? */
export const hasModel = (kind) => lib.models.has(kind);

/** Puts prop p's model in its group g (already turned like the prop). Returns the node, or null if there is no model or
 *  it could not be built (the box stays). edge: the function that puts the mock-up's edge. */
export function placeModel(g, p, room, scene, edge) {
  let parts;
  try { parts = propModel(lib, p, room); } catch (e) { console.error(`model of ${p.type}:`, e.message); return null; }
  if (!parts) return null;
  const node = group(`model_${p.type}`, scene, g);
  md(node).forgeModel = { turn: parts.turn };
  for (const { mat, pos, nor } of parts) {
    const m = meshOf("model", { pos, nor }, scene);
    m.parent = node;
    m.material = material(materialColour(mat));
    if (!mat.startsWith("#")) md(m).mat = mat;
    md(m).noCollide = true;
    edge(m);
  }
  return node;
}
