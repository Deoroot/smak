// The forge's lighting pass (forge.mjs calls it after makeLights): the kit's lamps lit, a room's mood, and rooms that a
// sheet leaves dim given fixtures by their size. No Node: the viewer forges with it too.
//   room "mood": "sodium" | "cold" | "alarm" | "warm"   every light of the room takes that colour (the sheet's
//                                       `light.mood` for every room that gives none)
//   room "brightness": 0.5            every light of the room times that (a dark side room, a lit way on); the sheet's
//                                       `light.brightness`: { "sodium": 0.8, ... } times each mood's rooms as well
//   sheet "light": { "fill": true }   or { "fill": { "spacing": 240, "tunnel": 2.5, "energy": 2.2, "below": 10 } }: a covered room
//                                       gets a fixture on its ceiling for each `spacing` square of floor that no light
//                                       of its own is near; a long narrow one (as long as `tunnel` times its width)
//                                       gets them on its walls instead, one side and the other, every `spacing`.
//                                       Each hangs `below` (10 units) under its room's ceiling, never in the walk space.
//                                       `spacing` and `below` in the sheet's own units (GoldSrc units on a units sheet). A room with
//                                       "lit": false is left as it is (a dark place on purpose).
// A fixture is a light with its object (`fixture: true`): the export writes the object as a brush of "lamp".

/** The colours of the moods (0 to 1). */
export const MOODS = { sodium: [1, 0.62, 0.3], cold: [0.8, 0.9, 1], alarm: [1, 0.16, 0.1], warm: [1, 0.8, 0.55] };
/** A fixture's light, as lights.mjs's SOURCES: energy, range (m), attenuation; its colour the mood's or a cold white. */
export const FIXTURE = { energy: 2.2, range: 9, attenuation: 1, color: [0.92, 0.95, 1] };

const moodOf = (sheet, s) => MOODS[s?.mood ?? sheet.light?.mood] ?? null;

/** The lights of the kit's lamps (pieces with `lamp`), and every light of a room with a mood in its colour. */
export function lightPass(sheet, rooms, pieces, lights) {
  const byId = new Map(rooms.map((s) => [s.id, s])), out = [...lights];
  for (const p of pieces) {
    if (!p.lamp) continue;
    const s = byId.get(p.room), x = (p.x0 + p.x1) / 2 + (p.lamp.out ?? 0) * (p.lamp.dir?.[0] ?? 0), z = (p.z0 + p.z1) / 2 + (p.lamp.out ?? 0) * (p.lamp.dir?.[1] ?? 0);
    out.push({ id: `light_${out.length}`, source: "fixture", room: p.room, rule: `${p.rule} lamp`, x, y: p.lamp.y, z, ...FIXTURE, energy: FIXTURE.energy * heightFactor(s),
      object: { x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2, z: (p.z0 + p.z1) / 2, w: p.x1 - p.x0, h: p.y1 - p.y0, d: p.z1 - p.z0 } });
  }
  out.push(...fill(sheet, rooms, out));
  for (const l of out) {
    const s = byId.get(l.room), m = moodOf(sheet, s), f = (s?.brightness ?? 1) * (sheet.light?.brightness?.[s?.mood ?? sheet.light?.mood] ?? 1);
    if (m && !l.error) l.color = m;
    if (f !== 1 && !l.error) l.energy *= f;
  }
  return out;
}
/** A taller room's fixtures shine harder: 1 at 3.5 m of height, up to 2.5. */
const heightFactor = (s) => Math.min(2.5, Math.max(1, (s?.height ?? 3) / 3.5));

/** The fixtures a sheet's `light.fill` asks for. */
function fill(sheet, rooms, lights) {
  const want = sheet.light?.fill;
  if (!want) return [];
  const o = want === true ? {} : want, k = sheet.__profile?.scale ?? 1, spacing = (o.spacing ?? 6 * k) / k, tunnel = o.tunnel ?? 2.5, below = (o.below ?? 0.25 * k) / k, out = [];
  for (const s of rooms) {
    if (s.sky || s.lit === false || s.floorplan === "round") continue;
    const [x0, z0, x1, z1] = s.box, y0 = s.y0 ?? 0, w = x1 - x0, d = z1 - z0, own = [...lights, ...out].filter((l) => l.room === s.id && !l.error);
    const top = y0 + s.height, energy = (o.energy ?? FIXTURE.energy) * heightFactor(s), y = top - below - 0.12, rule = `rooms.${s.id} light.fill`;
    const near = (x, z) => own.some((l) => Math.hypot(l.x - x, l.z - z) < spacing * 0.6);
    const add = (l) => { out.push({ id: `light_${lights.length + out.length}`, source: "fixture", room: s.id, rule, ...FIXTURE, energy, fixture: true, ...l }); own.push(out.at(-1)); };
    if (Math.max(w, d) >= tunnel * Math.min(w, d)) {
      // a tunnel: on the walls, one side then the other, just under the ceiling
      const alongX = w >= d, len = alongX ? w : d, n = Math.max(1, Math.round(len / spacing)), wy = top - below - 0.12;
      for (let i = 0; i < n; i++) {
        const t = (alongX ? x0 : z0) + (len * (i + 0.5)) / n, side = i % 2 ? 1 : -1, face = 0.205;
        const [x, z] = alongX ? [t, side < 0 ? z0 + face : z1 - face] : [side < 0 ? x0 + face : x1 - face, t];
        if (near(x, z)) continue;
        const into = alongX ? [0, -side] : [-side, 0];
        add({ x: x + into[0] * 0.35, y: wy, z: z + into[1] * 0.35, object: { x: x + into[0] * 0.1, y: wy, z: z + into[1] * 0.1, w: alongX ? 0.5 : 0.2, h: 0.24, d: alongX ? 0.2 : 0.5 } });
      }
      continue;
    }
    const nx = Math.max(1, Math.round(w / spacing)), nz = Math.max(1, Math.round(d / spacing));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = x0 + (w * (i + 0.5)) / nx, z = z0 + (d * (j + 0.5)) / nz;
      if (near(x, z)) continue;
      add({ x, y, z, object: { x, y: top - 0.06, z, w: 0.7, h: 0.12, d: 0.3 } });
    }
  }
  return out;
}
