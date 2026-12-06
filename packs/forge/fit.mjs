// Textures fitted to their faces, as a mapper fits them by hand (export-map.mjs uses it): whole tiles across a wall from
// the room's corner, the tile's foot on the floor, a band (a trim, a hazard stripe) one tile high at its own height, a
// floor tiled from the room's north-west corner, a block's or a prop's faces each holding whole pictures. The scale is
// the table's (`scale`, units a texel) moved at most FIT_MOST either way to make the tiles whole, the same both ways
// (nothing stretched); a face it cannot fit keeps the table's scale, lined up all the same.
//
// The map's axes (Valve 220, make/maps/source.mjs textureAxes "world"): a wall looking along +-y wears u = +x, one
// looking along +-x wears u = +y, both v = -z; a floor or a ceiling u = +x, v = -y. A picture's texel s = p.u / su + ou,
// so ou = -a0 / su puts the tile's edge at a0, and ov = z0 / sv the tile's foot at the floor z0. Slanted faces (a rock, a
// ramp) are not fitted here: they wear the table's scale aligned to the face ("auto"), so nothing is stretched there.

/** How far the table's scale may move to fit whole tiles (a share of it); past it the scale is kept. */
export const FIT_MOST = 0.25;

/** The table's scale as a number (a texture's line: { name, scale }). */
const baseOf = (t) => (Array.isArray(t.scale) ? t.scale[0] : t.scale ?? 1);
/** An offset kept within one tile (texels). */
const wrap = (v, n) => { const w = ((v % n) + n) % n; return Math.abs(w - n) < 1e-6 ? 0 : Math.round(w * 1e4) / 1e4; };

/** The scale that puts whole tiles of `texels` over `length` units, near `base` (null when it would move too far). */
export function wholeScale(length, texels, base) {
  if (!(length > 0 && texels > 0)) return null;
  const n = Math.max(1, Math.round(length / (texels * base))), s = length / (n * texels);
  return Math.abs(s / base - 1) <= FIT_MOST + 1e-9 ? s : null;
}

/**
 * A wall's face fitted: `t` the table's line ({ name, scale }), `size` its picture [w, h] in texels, the face's stretch
 * along the wall from a0 to a1 (map units along u: x for a wall looking along y, y for one looking along x), its floor
 * z0 and top z1. `band`: one tile from z0 to z1 (a trim). `along`: the whole wall's own a0 and a1 when this face is a
 * piece of it (between doors), so every piece wears the same tiling.
 */
export function wallFit(t, size, { a0, a1, z0, z1, band = false, along = null }) {
  const base = baseOf(t), [tw, th] = size, [w0, w1] = along ?? [a0, a1];
  let su = wholeScale(w1 - w0, tw, base) ?? base, sv = su;
  if (band) { sv = (z1 - z0) / th; su = wholeScale(w1 - w0, tw, sv) ?? sv; }
  return { name: t.name, scale: [su, sv], offset: [wrap(-w0 / su, tw), wrap(z0 / sv, th)] };
}

/** A floor's or a ceiling's face fitted from the room's north-west corner (x0, y1 in the map), whole tiles each way. */
export function floorFit(t, size, { x0, x1, y0, y1 }) {
  const base = baseOf(t), [tw, th] = size;
  const su = wholeScale(x1 - x0, tw, base) ?? base, sv = wholeScale(y1 - y0, th, base) ?? base;
  return { name: t.name, scale: [su, sv], offset: [wrap(-x0 / su, tw), wrap(y1 / sv, th)] };
}

/**
 * A box's six faces each fitted to the face itself (a block, a prop, a crate): `{ top, bottom, north, south, east, west }`
 * for make/maps/source.mjs's box. `whole`: one picture to a face, stretched to it (a crate's side, a screen); otherwise
 * whole tiles near the table's scale, from the face's corner. min and max are the box's map corners.
 */
export function boxFit(t, size, min, max, { whole = false } = {}) {
  const base = baseOf(t), [tw, th] = size;
  const face = (ua, va) => {
    const lu = max[ua] - min[ua], lv = max[va] - min[va];
    const su = whole ? lu / tw : wholeScale(lu, tw, base) ?? base, sv = whole ? lv / th : wholeScale(lv, th, base) ?? base;
    // v runs down (-z on a side, -y on a top): the picture's top row at the face's top
    return { name: t.name, scale: [su, sv], offset: [wrap(-min[ua] / su, tw), wrap(max[va] / sv, th)] };
  };
  const side = (ua) => face(ua, 2), flat = face(0, 1);
  return { top: flat, bottom: flat, north: side(0), south: side(0), east: side(1), west: side(1), slanted: { name: t.name, scale: [base, base] } };
}
