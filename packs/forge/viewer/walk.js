// The forge viewer (Babylon), "Walk" mode: like the old viewer's walk, with Babylon's rays. First person with the eye at
// 1.6 m, gravity and collisions against what the viewer draws; climbs steps up to MAX_STEP. The movement is the player's
// (viewer/movement.js over packs/forge/movement.json, like the Babylon test and Godot): velocity that approaches its goal
// exponentially, air, two gravities, jump (Space) and a brake on landing. The body is a capsule: horizontal rays at several
// heights in the direction of the step and rays downwards for the ground. Meshes with md.headOnly (room ceilings) stop
// the head and the step, but are not ground. Fixed step of 1/60 s: step() gives the same every time (the tests walk with
// it without a keyboard). It is the forge's walk, to look at places; the game's would be Havok's character controller
// (in the game's Babylon test page), with the same model.
import { B, md } from "./engine.js";
import { M, approach, airFactor, groundFactor, landingFactor, createVertical, verticalStep } from "./movement.js";

// Eye, radius and height: those of the Babylon test. The rest comes from movement.json.
export const EYE = 1.6, RADIUS = 0.3, HEIGHT = 1.75, MAX_STEP = M.step_height;
export const SPEED = M.walk_speed, RUN = M.run_speed, SENSITIVITY = 0.0025, FOV = 75;
const DT = 1 / 60, DROP = 0.4;
// Seeded fault (?seed-faults=movement): the old walk, with its numbers (2.5 / 5 m/s, step 0.35, g 9.8, velocity at once
// and no jump), so the tests can see that they measure the model and not a constant.
const OLD = new URLSearchParams(location.search).get("seed-faults")?.split(",").includes("movement") ?? false;
const OLD_N = { vel: 2.5, run: 5, g: 9.8, spacing: 0.35 };

/** camera: the one from camera.js; solids(): the meshes that collide; notify(): after each step. */
export function createWalk({ camera, canvas, solids, notify }) {
  // the body that walks: the forge's own unless enter() is given another (a GoldSrc sheet's player: viewer.js)
  const DEFAULT = { name: "forge", eye: EYE, radius: RADIUS, height: HEIGHT, step: OLD ? OLD_N.spacing : MAX_STEP, jump: M.jump_height };
  const bd = { ...DEFAULT };
  let mv = M;
  const st = { active: false, pos: new B.Vector3(), vy: 0, vx: 0, vz: 0, vert: createVertical(), jumpBefore: false, floor: true, yaw: 0, pitch: 0, boxes: [], hotkeys: new Set(), loop: false, start: null };
  let t0 = 0, acc = 0;
  const ray = new B.Ray(B.Vector3.Zero(), new B.Vector3(0, -1, 0), 1);

  // Thin instances (trunks) are not looked at by intersectsMesh: the ray is passed to each nearby instance (like three's
  // raycaster with InstancedMesh).
  const local = new B.Ray(B.Vector3.Zero(), new B.Vector3(0, -1, 0), 1), inv = new B.Matrix(), worlds = new WeakMap();
  function meshHit(m, far) {
    if (!m.hasThinInstances) { const h = ray.intersectsMesh(m, false); return h.hit ? h.distance : Infinity; }
    if (!worlds.has(m)) worlds.set(m, m.thinInstanceGetWorldMatrices().map((w) => ({ w, c: w.getTranslation() })));
    let best = Infinity;
    for (const { w, c } of worlds.get(m)) {
      if (Math.abs(c.x - ray.origin.x) > far + 4 || Math.abs(c.z - ray.origin.z) > far + 4) continue;
      w.invertToRef(inv); B.Ray.TransformToRef(ray, inv, local);
      const h = m.intersects(local, false, undefined, false, w, true);
      if (h.hit && h.distance < best) best = h.distance;
    }
    return best;
  }
  function hit(o, d, far, cands) {
    ray.origin.copyFrom(o); ray.direction.copyFrom(d); ray.length = far;
    let best = Infinity;
    for (const m of cands) best = Math.min(best, meshHit(m, far));
    return best;
  }
  function near(margin) {
    const p = st.pos, out = [];
    for (const { m, mn, mx } of st.boxes) if (p.x > mn.x - margin && p.x < mx.x + margin && p.z > mn.z - margin && p.z < mx.z + margin && p.y + bd.height + margin > mn.y && p.y - margin < mx.y) out.push(m);
    return out;
  }
  function groundAt(x, z, y, from, all) {
    let g = -Infinity;
    const cands = all.filter((m) => !md(m).headOnly), down = new B.Vector3(0, -1, 0), o = new B.Vector3();
    for (const [dx, dz] of [[0, 0], [bd.radius * 0.6, 0], [-bd.radius * 0.6, 0], [0, bd.radius * 0.6], [0, -bd.radius * 0.6]]) {
      o.set(x + dx, y + from, z + dz);
      const d = hit(o, down, 50, cands);
      if (d < Infinity) g = Math.max(g, o.y - d);
    }
    return g;
  }
  function advance(dx, dz, cands) {
    const length = Math.abs(dx + dz);
    if (length < 1e-6) return 0;
    const d = new B.Vector3(Math.sign(dx), 0, Math.sign(dz)), side = new B.Vector3(-d.z, 0, d.x), o = new B.Vector3();
    let free = length;
    for (const h of [bd.step + 0.05, (0.9 * bd.height) / HEIGHT, (1.4 * bd.height) / HEIGHT, bd.height - 0.05]) for (const s of [-0.85, 0, 0.85]) {
      o.copyFrom(st.pos).addInPlace(side.scale(s * bd.radius)); o.y += h;
      free = Math.min(free, hit(o, d, length + bd.radius, cands) - bd.radius);
    }
    return Math.max(0, free) * Math.sign(dx + dz);
  }
  const ceilingAt = (x, z, y, cands) => hit(new B.Vector3(x, y + 0.05, z), new B.Vector3(0, 1, 0), bd.height + 1, cands) + 0.05;

  function step(dt = DT, keys = null) {
    const k = keys ?? {
      forward: st.hotkeys.has("KeyW") || st.hotkeys.has("ArrowUp"), back: st.hotkeys.has("KeyS") || st.hotkeys.has("ArrowDown"),
      left: st.hotkeys.has("KeyA") || st.hotkeys.has("ArrowLeft"), right: st.hotkeys.has("KeyD") || st.hotkeys.has("ArrowRight"),
      sprint: st.hotkeys.has("ShiftLeft") || st.hotkeys.has("ShiftRight"), jump: st.hotkeys.has("Space"),
    };
    const cands = near(2);
    const f = (k.forward ? 1 : 0) - (k.back ? 1 : 0), l = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    const s = Math.sin(st.yaw), c = Math.cos(st.yaw), n = Math.hypot(f, l) || 1;
    const dx = (-s * f + c * l) / n, dz = (-c * f - s * l) / n; // normalised direction (heading 0 = north, -z)
    // does it stand on ground? (g: the ground under the feet, up to a step above)
    const g0 = groundAt(st.pos.x, st.pos.z, st.pos.y, bd.step + 0.01, cands);
    const grounded = g0 >= st.pos.y - 1e-4 || (st.floor && g0 > st.pos.y - DROP);
    if (OLD) { st.vx = dx * (k.sprint ? OLD_N.run : OLD_N.vel) * (f || l ? 1 : 0); st.vz = dz * (k.sprint ? OLD_N.run : OLD_N.vel) * (f || l ? 1 : 0); }
    else {
      const jump = !!k.jump && !st.jumpBefore; st.jumpBefore = !!k.jump;
      const ceiling = st.vert.ascent > 0 && ceilingAt(st.pos.x, st.pos.z, st.pos.y, cands) < bd.height + st.vert.vy * dt + 0.02;
      const gr = grounded && st.vert.ascent === 0 && st.vert.vy <= 0;
      const r = verticalStep(st.vert, { jump: jump, resting: gr, ceiling: ceiling }, dt, mv);
      st.vy = r.vy;
      const vel = k.sprint && f > 0 ? M.run_speed : M.walk_speed;
      if (gr && !r.jump_info) {
        const q = vel * groundFactor(f, l) * landingFactor(st.vert.sinceLanding);
        [st.vx, st.vz] = approach([st.vx, st.vz], [dx * q * (f || l ? 1 : 0), dz * q * (f || l ? 1 : 0)], M.response, dt);
      } else {
        const q = vel * airFactor(f, l);
        [st.vx, st.vz] = approach([st.vx, st.vz], [dx * q, dz * q], M.air_response, dt);
      }
    }
    if (st.vx || st.vz) {
      for (const [ax, az] of [[st.vx * dt, 0], [0, st.vz * dt]]) {
        if (!ax && !az) continue;
        const a = advance(ax, az, cands), nx = st.pos.x + (ax ? a : 0), nz = st.pos.z + (az ? a : 0);
        if (Math.abs(a) < Math.abs(ax + az) - 1e-6) { if (ax) st.vx = 0; else st.vz = 0; } // the wall eats that part
        const g = groundAt(nx, nz, st.pos.y, bd.step + 0.01, cands);
        const y = g > st.pos.y ? g : st.pos.y;
        if (g > st.pos.y && ceilingAt(nx, nz, y, cands) < bd.height) continue;
        st.pos.x = nx; st.pos.z = nz;
      }
    }
    const g = groundAt(st.pos.x, st.pos.z, st.pos.y, bd.step + 0.01, cands);
    const rising = !OLD && st.vert.ascent > 0; // rising in a jump: does not stick to the ground
    if (!rising && (g >= st.pos.y - 1e-4 || (st.floor && g > st.pos.y - DROP && st.vy <= 0))) { st.pos.y = g; st.vy = 0; st.floor = true; }
    else {
      if (OLD) st.vy -= OLD_N.g * dt;
      st.pos.y += st.vy * dt; st.floor = false;
      if (!rising && st.pos.y <= g) { st.pos.y = g; st.vy = 0; st.floor = true; }
      if (st.pos.y < -60) { st.pos.copyFrom(st.start); st.vy = 0; st.vx = st.vz = 0; Object.assign(st.vert, createVertical()); }
    }
    placeCamera();
  }
  function placeCamera() {
    camera.eye(st.pos.x, st.pos.y + bd.eye, st.pos.z, st.yaw, st.pitch, FOV, 0.05);
    notify?.(state());
  }
  const mod360 = (a) => ((a % 360) + 360) % 360;
  const state = () => ({ active: st.active, x: st.pos.x, y: st.pos.y, z: st.pos.z, heading: mod360((-st.yaw * 180) / Math.PI), floor: st.floor, body: { ...bd } });

  const onKey = (e) => { if (!st.active) return; if (e.type === "keydown") st.hotkeys.add(e.code); else st.hotkeys.delete(e.code); if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault(); };
  const onMouse = (e) => {
    if (!st.active || document.pointerLockElement !== canvas) return;
    st.yaw -= e.movementX * SENSITIVITY;
    st.pitch = Math.max(-1.45, Math.min(1.45, st.pitch - e.movementY * SENSITIVITY));
    placeCamera();
  };
  const onClick = () => { if (st.active && document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {}); };
  addEventListener("keydown", onKey); addEventListener("keyup", onKey); addEventListener("mousemove", onMouse);
  canvas.addEventListener("click", onClick);
  function loop(t) {
    if (!st.active || !st.loop) return;
    acc = Math.min(0.25, acc + (t - t0) / 1000); t0 = t;
    while (acc >= DT) { step(DT); acc -= DT; }
    requestAnimationFrame(loop);
  }

  return {
    /** body: { name, eye, radius, height, step, jump } in metres (the forge's own when not given). */
    enter({ x, y, z, heading = 0, loop: withLoop = true, body = null }) {
      Object.assign(bd, DEFAULT, body ?? {}); mv = bd.jump === M.jump_height ? M : { ...M, jump_height: bd.jump };
      st.boxes = solids().map((m) => { m.computeWorldMatrix(true); const b = m.getBoundingInfo().boundingBox; return { m, mn: b.minimumWorld.clone(), mx: b.maximumWorld.clone() }; });
      st.pos.set(x, y, z); st.start = st.pos.clone(); st.vy = 0; st.vx = st.vz = 0; Object.assign(st.vert, createVertical()); st.jumpBefore = false; st.floor = true; st.yaw = (-heading * Math.PI) / 180; st.pitch = 0;
      st.active = true; st.loop = withLoop; st.hotkeys.clear();
      const g = groundAt(x, z, y, 1, near(2)); if (g > -Infinity) st.pos.y = g;
      placeCamera();
      if (withLoop) { t0 = performance.now(); acc = 0; requestAnimationFrame(loop); }
    },
    leave() {
      if (!st.active) return;
      st.active = false; st.hotkeys.clear();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      camera.normal();
    },
    spacing: step, state: state,
    look(heading) { st.yaw = (-heading * Math.PI) / 180; placeCamera(); },
    get active() { return st.active; },
  };
}
