// Forge viewer (Babylon): 1.75 m mannequins made of boxes (torso, head, arms, legs with knee), to read a room's scale
// at a glance. It is the old figures file moved to Babylon: the same measures, poses and turns (three's turns, Euler
// XYZ, with turnXYZ). heading in degrees: 0 = looks north (-Z), 90 = east (+X).
import { B, lin, mix, turnXYZ, group } from "./engine.js";
import { material } from "./material.js";

const M = { thigh: 0.45, tibia: 0.45, pelvis: 0.12, torso: 0.45, neck: 0.05, headroom: 0.23, shoulder: 0.2, arm: 0.62, width: 0.38, depth: 0.22 };
export const SIDE_COLOUR = { boss: "#6a1b9a", enemy: "#b3261e", monk: "#6b5640", player: "#2f7fdc", people: "#8c8c8c" };

const POSES = {
  standing: { hip: 0, knee: 0, torso: 0, headroom: 0, arm: 0.05, elbow: 0, spread: 0.04, spreadArm: 0.08 },
  guard: { hip: 0.15, knee: -0.3, torso: -0.12, headroom: 0.1, arm: 0.95, elbow: 0.6, spread: 0.2, spreadArm: 0.25, stride: 0.35 },
  crouched: { hip: 1.45, knee: -2.05, torso: -0.55, headroom: 0.35, arm: 0.7, elbow: 0.4, spread: 0.25, spreadArm: 0.2 },
  praying: { hip: 0, knee: -1.57, torso: -0.1, headroom: -0.45, arm: 0.7, elbow: 1.3, spread: 0.08, spreadArm: -0.1 },
  asleep: { hip: 0, knee: 0, torso: 0, headroom: 0, arm: 0, elbow: 0, spread: 0.06, spreadArm: 0.12, lying: 1 },
  fallen: { hip: 0.35, knee: -0.6, torso: 0, headroom: 0.6, arm: 2.2, elbow: 0.3, spread: 0.35, spreadArm: 0.9, lying: -1 },
};

let scene = null;
const node = (parent) => group("n", scene, parent);
const turn = (n, x = 0, y = 0, z = 0) => { n.rotationQuaternion = turnXYZ(x, y, z); };
function boxAt(parent, w, h, d, mat) {
  const m = B.MeshBuilder.CreateBox("chunk", { width: w, height: h, depth: d }, scene);
  m.material = mat; m.parent = parent;
  return m;
}
/** A body piece: a box hanging from its joint (top at y = 0, towards -y). */
function piece(parent, w, h, d, mat, y = 0) {
  const pivot = node(parent);
  pivot.position.y = y;
  boxAt(pivot, w, h, d, mat).position.y = -h / 2;
  return pivot;
}
function limb(parent, x, y, length1, length2, thick, mat) {
  const upper = piece(parent, thick, length1, thick, mat, 0);
  upper.position.set(x, y, 0);
  const lower = piece(upper, thick * 0.9, length2, thick * 0.9, mat, -length1);
  return [upper, lower];
}
function hipHeight(p) {
  if (p.lying) return M.thigh + M.tibia;
  const foot = M.thigh * Math.cos(p.hip) + M.tibia * Math.cos(p.hip + p.knee);
  return p.knee <= -1.4 && p.hip < 0.3 ? M.thigh + 0.06 : foot;
}

/** A mannequin of a plan figure: a node at (x, y, z) turned to its heading. side: enemy, monk, player, people. */
export function mannequin(f, side, sc) {
  scene = sc;
  const p = POSES[f.pose] ?? POSES.standing;
  const base = lin(SIDE_COLOUR[side] ?? SIDE_COLOUR.people);
  const clothes = material(base), skin = material(mix(lin("#d2a882"), base, 0.12)), dark = material(base.scale(0.55));
  const root = group(`figure`, scene);
  const body = node(root);
  const pelvis = node(body);
  pelvis.position.y = hipHeight(p);
  const stride = p.stride ?? 0;
  for (const s of [-1, 1]) {
    const [thigh, shin] = limb(pelvis, s * M.width * 0.27, 0, M.thigh, M.tibia, 0.16, dark);
    turn(thigh, p.hip + (s > 0 ? stride : -stride * 0.5), 0, s * p.spread);
    turn(shin, p.knee - (s > 0 ? stride * 0.6 : 0));
  }
  const torso = piece(pelvis, M.width, M.torso + M.pelvis, M.depth, clothes, 0);
  turn(torso, Math.PI + p.torso);
  torso.getChildMeshes()[0].position.y = -(M.torso + M.pelvis) / 2;
  const neck = node(torso);
  neck.position.y = -(M.torso + M.pelvis + M.neck);
  turn(neck, p.headroom);
  boxAt(neck, M.headroom * 0.85, M.headroom, M.headroom * 0.9, skin).position.y = -M.headroom / 2;
  boxAt(neck, 0.05, 0.06, 0.08, skin).position.set(0, -M.headroom * 0.45, M.headroom * 0.5);
  for (const s of [-1, 1]) {
    const shoulder = node(torso);
    shoulder.position.set(s * (M.width / 2 + 0.06), -(M.torso + M.pelvis) + 0.04, 0);
    turn(shoulder, Math.PI);
    const [arm, forearm] = limb(shoulder, 0, 0, M.arm * 0.5, M.arm * 0.5, 0.11, clothes);
    turn(arm, p.arm - p.torso, 0, s * p.spreadArm);
    turn(forearm, p.elbow);
  }
  if (p.lying) {
    turn(body, p.lying > 0 ? Math.PI / 2 : -Math.PI / 2);
    body.position.set(0, M.depth / 2, p.lying > 0 ? -0.9 : 0.9);
  }
  root.position.set(f.x, f.y, f.z);
  root.rotation.y = (-(f.heading ?? 0) * Math.PI) / 180;
  return root;
}
