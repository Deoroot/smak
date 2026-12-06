// The forge, masonry detail: the measures (MASONRY) and where each piece goes (masonryBoxes: plinths, cornices, eaves and
// corner stones on the facades). No engine: both viewers draw it (viewer/masonry.js).
// The numbers go in MASONRY (the tests change them to seed faults).

/** Measures in metres. juts: how far it sticks out of the wall face. */
export const MASONRY = {
  plinth: { height: 0.7, juts: 0.1 },
  cornice: { height: 0.25, juts: 0.14 },
  eaves: { juts: 0.5, thick: 0.2 },
  corner: { height: 0.45, long_sides: [0.6, 0.35], juts: 0.07 },
  /** Brightness of each part over that of its wall (the dressed stone, lighter; the plinth, darker). */
  clearing: { plinth: 0.8, cornice: 1.35, corner: 1.55, eaves: 1 },
  /** Own tone of each wall: +/- this over the brightness. */
  tint: 0.1,
  /** depth: brightness at the foot of the wall; height: how high it rises; corner: brightness at the edge; width: how far it goes in. */
  grime: { depth: 0.6, height: 2.0, corner: 0.72, width: 0.8 },
  /** Streaks under the cornice: the part of the columns (of 2 texels) that streak, darkness and maximum length (m). */
  streaks: { part: 0.3, strength: 0.3, length: 3.5 },
  /** Moss: up to what height (m) and how much the edge varies (m). */
  moss: { height: 0.75, noise: 0.5 },
  /** Material of each part (materials.mjs). */
  mats: { plinth: "rubble", cornice: "ashlar", corner: "ashlar", eaves: "boards" },
};
export const THICKNESS = 0.4; // that of viewer/scene.js
const PROBE = 0.3; // how far from the face to look for a room

const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h / 4294967296; };
/** Tone of a wall (from its place: always the same). */
export const tintOf = (r) => 1 + (hash(`${r.axis}${r.c.toFixed(2)}${r.a0.toFixed(2)}${r.y0.toFixed(2)}`) * 2 - 1) * MASONRY.tint;

/** Box in the wall's frame: along [a0, a1], outwards [n0, n1] (in absolute coordinate of the normal axis), height [y0, y1]. */
function wallBox(r, a0, a1, n0, n1, y0, y1) {
  const [x0, x1, z0, z1] = r.axis === "z" ? [a0, a1, Math.min(n0, n1), Math.max(n0, n1)] : [Math.min(n0, n1), Math.max(n0, n1), a0, a1];
  return { x0, x1, y0, y1, z0, z1 };
}

/** Does the point (x, y, z) fall inside an interior room? */
const insideOf = (rooms) => (x, y, z) => rooms.some((s) => s.type !== "outdoor" && x > s.box[0] && x < s.box[2] && z > s.box[1] && z < s.box[3] && y >= s.y0 && y < s.y0 + s.height);

/** The boxes of a plan's masonry detail, from the wall rectangles: [{ part, room, wall, x0..z1 }]. */
export function masonryBoxes(wallRects, rooms) {
  const F = MASONRY, inside = insideOf(rooms), out = [];
  const inWorld = (r, a, n) => (r.axis === "z" ? [a, n] : [n, a]);
  const free = (r, a, n, y) => { const [x, z] = inWorld(r, a, n); return !inside(x, y, z); };
  // does the wall go on in line past that end? (then it is not a corner)
  const continues = (r, a) => wallRects.some((o) => o !== r && o.axis === r.axis && Math.abs(o.c - r.c) < 0.05 && o.y0 < r.y1 && o.y1 > r.y0 && o.a0 < a + 0.05 && o.a1 > a - 0.05 && !(o.a0 >= r.a0 - 0.01 && o.a1 <= r.a1 + 0.01));
  for (const r of wallRects) {
    if (r.a1 - r.a0 < 0.3) continue;
    const mid = (r.a0 + r.a1) / 2, yp = r.y0 + 0.5;
    for (const side of [-1, 1]) {
      const face = r.c + side * (THICKNESS / 2), outward = (d) => face + side * d, probe = outward(PROBE);
      if (!free(r, mid, probe, yp)) continue; // this side faces a room: not a facade
      const put = (part, c) => out.push({ part, room: r.room, wall: r.id, side: side, ...c });
      // projecting corners: the end is a corner of the room, outside there is no room and the wall does not go on in line
      const corner = (a, towards) => Math.abs(a - (towards < 0 ? r.begin : r.end)) < 0.02 && free(r, a + towards * PROBE, probe, yp) && !continues(r, a);
      const e0 = corner(r.a0, -1), e1 = corner(r.a1, 1), wraps = r.axis === "z"; // walls along x cover the corner
      (r.projection ??= {})[side] = [e0, e1];
      const ext = (s) => [r.a0 - (e0 && wraps ? s : 0), r.a1 + (e1 && wraps ? s : 0)];
      const onFloor = Math.abs(r.y0 - r.floor) < 0.02, atTop = Math.abs(r.y1 - r.ceiling) < 0.02;
      const zTop = onFloor ? r.y0 + Math.min(F.plinth.height, r.y1 - r.y0) : r.y0;
      if (onFloor && F.plinth.height > 0) { const [a0, a1] = ext(F.plinth.juts); put("plinth", wallBox(r, a0, a1, outward(-0.01), outward(F.plinth.juts), r.y0, zTop)); }
      const cTop = atTop ? r.y1 - Math.min(F.cornice.height, r.y1 - zTop) : r.y1;
      if (atTop && F.cornice.height > 0) { const [a0, a1] = ext(F.cornice.juts); put("cornice", wallBox(r, a0, a1, outward(-0.01), outward(F.cornice.juts), cTop, r.y1)); }
      // eaves: the flat roof sticks out of the facade if there is no other room above
      if (atTop && r.flatRoof && F.eaves.juts > 0 && free(r, mid, r.c - side * (THICKNESS / 2 + PROBE), r.y1 + 0.5) && free(r, mid, probe, r.y1 + 0.5)) {
        const [a0, a1] = ext(F.eaves.juts);
        put("eaves", wallBox(r, a0, a1, face, outward(F.eaves.juts), r.y1, r.y1 + F.eaves.thick));
      }
      // corner stones, alternating (on the neighbouring wall, the other way round)
      for (const [has, a, towards] of [[e0, r.a0, 1], [e1, r.a1, -1]]) {
        if (!has || F.corner.height <= 0) continue;
        for (let y = zTop, k = r.axis === "x" ? 1 : 0; y + 0.05 < cTop; y += F.corner.height, k++) {
          const l = F.corner.long_sides[k % 2], s = wraps ? F.corner.juts : 0, b0 = a - towards * s, b1 = a + towards * l;
          put("corner", wallBox(r, Math.min(b0, b1), Math.max(b0, b1), outward(-0.01), outward(F.corner.juts), y, Math.min(cTop, y + F.corner.height)));
        }
      }
    }
  }
  return out;
}
