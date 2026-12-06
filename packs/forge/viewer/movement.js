// Babylon test: the player's movement with the feel of Arx Fatalis, the same model as Godot
// (the game's Godot movement model script) with the same values (packs/forge/movement.json). Read from the Arx Libertatis
// code and rewritten; nothing copied. Pure functions, without Babylon: the game's movement test measures their curves.
//  - the speed approaches its goal exponentially (response 9/s: 63 % in 0.11 s, 95 % in 0.33 s), and on release it
//    slides a little; in the air, the same law with a goal that depends on the direction (forward almost whole, sideways little);
//  - the jump rises straight (jump_height in rise_time, no gravity) and falls with the slow gravity; the high one
//    (the ground's) sticks to steps and low edges until the fall passes fall_start;
//  - the jump press is remembered jump_buffer s; after landing from a jump, half a step for a while.
import VALUES from "../movement.json" with { type: "json" };

/** The shared values, without the notes. */
export const M = Object.freeze(Object.fromEntries(Object.entries(VALUES).filter(([k]) => k !== "_notes")));

/** Brings the horizontal velocity [x, z] closer to the goal [mx, mz] with the exponential law; below corte, with no goal, stopped. */
export function approach([x, z], [mx, mz], response, dt, cut = M.stop_cutoff) {
  const f = Math.exp(-response * dt), rx = mx + (x - mx) * f, rz = mz + (z - mz) * f;
  if (mx * mx + mz * mz < 1e-8 && Math.hypot(rx, rz) < cut) return [0, 0];
  return [rx, rz];
}
/** The same law as the gain of a step of dt s (what Havok's character controller asks for in "acceleration"). */
export const gain = (response, dt) => 1 - Math.exp(-response * dt);
/** Part of the velocity sought in the air. f: 1 forward, -1 back; l: side. Forward beats side and side beats back;
 *  with no keys, 0 (the air brakes). */
export function airFactor(f, l, m = M) {
  if (f > 0) return m.air_forward;
  if (l !== 0) return m.air_side;
  if (f < 0) return m.air_back;
  return 0;
}
/** Part of the velocity on the ground by direction (like the game player's _direction_factor): with forward, whole (also
 *  diagonally, as in Arx); otherwise less sideways (side_factor) and less backwards (back_factor). */
export function groundFactor(f, l, m = M) {
  if (f > 0) return 1;
  const n = Math.hypot(f, l);
  if (n === 0) return 1;
  let k = 1 + (m.side_factor - 1) * (Math.abs(l) / n);
  if (f < 0) k *= 1 + (m.back_factor - 1) * (-f / n);
  return k;
}
/** Multiplier of the velocity `since` s after landing from a jump. */
export const landingFactor = (since, m = M) => (since < m.landing_time ? m.landing_brake : 1);

/** The player's vertical state (jump and fall). */
export const createVertical = () => ({ vy: 0, ascent: 0, falling: false, fromJump: false, sinceLanding: Infinity, memory: 0, inAir: false });

/**
 * One vertical step of dt s. e: { jump (pressed in this step), resting (stands on ground), ceiling (hits above) }.
 * Changes s and returns { vy, jump_info (took off in this step), landed (touched ground in this step) }.
 */
export function verticalStep(s, { jump = false, resting = false, ceiling = false }, dt, m = M) {
  s.sinceLanding += dt;
  s.memory = jump ? m.jump_buffer : Math.max(0, s.memory - dt);
  let jump_info = false, landed = false;
  const climbSpeed = m.jump_height / Math.max(m.rise_time, 1e-3);
  if (s.ascent > 1e-4 && !ceiling) { s.ascent -= dt; s.vy = climbSpeed; }
  else if (s.ascent !== 0) { s.ascent = 0; s.vy = 0; s.falling = true; }
  else if (!resting) {
    if (!s.falling && -s.vy >= m.fall_start) s.falling = true;
    s.vy -= (s.falling ? m.fall_gravity : m.gravity) * dt;
  } else {
    if (s.inAir) { landed = true; s.falling = false; if (s.fromJump) { s.fromJump = false; s.sinceLanding = 0; } }
    s.vy = 0;
    if (s.memory > 0) { s.vy = climbSpeed; s.ascent = m.rise_time - dt; s.fromJump = true; s.memory = 0; jump_info = true; }
  }
  s.inAir = !resting || jump_info || s.ascent !== 0;
  return { vy: s.vy, jump_info, landed };
}
