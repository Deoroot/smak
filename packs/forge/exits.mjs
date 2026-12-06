// The forge: the level's exits with their zone (what the game steps on to leave: game/src/world/plan.js → ExitZone) and the
// enemy groups with their leader (game/src/groups/). No Node or engine: forge.mjs uses it (puts both in the plan)
// and checks.mjs (the "level_exits" and "groups" checks).
//
// In the sheet, apart from "exits" (the rooms one leaves through, which "reach", "secrets" and "walk" look at):
//   "level_exits": [
//     { "id": "hamlet", "type": "village", "at": "end_of_path" }     at the end of the surroundings' path (going down to the village)
//     { "id": "layer_2", "type": "descent", "room": "crypt", "side": "n" }   a strip of the room against that side
//   ]
//   type: "village" (back to Vigilia) or "descent" (the next layer). Without "side", the whole room.
//   An exit in a closed room is placed but not reached (the crypt in the demo, behind its grate).
// In the plan: level_exits: [{ id, type, room, box: [x0, z0, x1, z1, y0, y1], rule }].
//
// Groups: the enemies of a room's fight are a group (`group` = id of the room; the boss goes apart, alone). If there are
// two or more, one is the leader (`leader: true`): the one the room says ("leader": index among its own) or the first.

/** Exit types and what the game does with each (game/src/world/exit.js). */
export const EXIT_TYPES = { village: "village", descent: "next_layer" };
/** Depth (m) of the strip of an exit against a side of its room. */
export const EXIT_DEPTH = 1.5;
/** How far (m) the zone keeps from the walls of its room. */
export const EXIT_MARGIN = 0.3;
/** Height (m) of the zone above the floor (and how far it goes below, for sloping ground). */
export const EXIT_HEIGHT = 3, EXIT_BELOW = 1;
/** At the end of the path: how far before the last point (m) the zone goes, and its side (m) at least. */
export const BEFORE_END = 4, END_SIDE = 4;

/** The zone of an exit, or { error } if the sheet asks for something that is not there. */
function zoneOf(sx, rooms, surroundings) {
  if (sx.at === "end_of_path") {
    const pts = surroundings?.path?.points;
    if (!pts?.length) return { error: "asks for the end of the path and the place has no surroundings path" };
    // the point BEFORE_END m from the last one, counting back along the path
    let i = pts.length - 1, walked = 0;
    while (i > 0 && walked < BEFORE_END) { walked += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]); i -= 1; }
    const [x, y, z] = pts[i], m = Math.max(END_SIDE, (surroundings.path.width ?? 3) + 1) / 2;
    return { room: surroundings.path.from ?? null, box: [x - m, z - m, x + m, z + m, y - EXIT_BELOW, y + EXIT_HEIGHT] };
  }
  const s = rooms.get(sx.room);
  if (!s) return { error: `room ${sx.room} does not exist` };
  let [x0, z0, x1, z1] = [s.c.x0 + EXIT_MARGIN, s.c.z0 + EXIT_MARGIN, s.c.x1 - EXIT_MARGIN, s.c.z1 - EXIT_MARGIN];
  if (sx.side === "n") z1 = z0 + EXIT_DEPTH;
  else if (sx.side === "s") z0 = z1 - EXIT_DEPTH;
  else if (sx.side === "w") x1 = x0 + EXIT_DEPTH;
  else if (sx.side === "e") x0 = x1 - EXIT_DEPTH;
  else if (sx.side) return { error: `side "${sx.side}" (n, s, e, w)` };
  // on a stair, the floor of the strip is that of the side it touches: down at "from", up at "to"
  const y = s.climb && sx.side === s.climb.to ? s.c.y0 + s.climb.rise : s.c.y0;
  return { room: s.id, box: [x0, z0, x1, z1, y, y + EXIT_HEIGHT] };
}

/** The level exits of the sheet, with their zone. rooms: Map id → room with `c` (forge.mjs). */
export function makeLevelExits(sheet, rooms, surroundings) {
  return (sheet.level_exits ?? []).map((sx, i) => {
    const z = zoneOf(sx, rooms, surroundings);
    return { id: sx.id ?? `exit_${i}`, type: sx.type, room: z.room ?? sx.room ?? null, box: z.box ?? null, ...(z.error ? { error: z.error } : {}), rule: `level_exits[${i}] ${sx.id ?? ""}`.trim() };
  });
}

/** Marks the leader of the enemies of a room's fight (in place): the index the room says, or the first. */
export function markLeader(s, enemies) {
  const ofGroup = enemies.filter((e) => !e.boss);
  if (ofGroup.length < 2) return enemies;
  const k = Number.isInteger(s.leader) && s.leader >= 0 && s.leader < ofGroup.length ? s.leader : 0;
  ofGroup[k].leader = true;
  return enemies;
}

const insideBox = (c, x, y, z) => x >= c[0] && x <= c[2] && z >= c[1] && z <= c[3] && y >= c[4] && y <= c[5];

/** "level_exits" check: every exit is of a type the game knows, has a zone, and the zone is where it should be
 *  (inside its room, or on the path); if the sheet has "exits", some has a zone; no zone covers the place where the player starts (they would leave on arriving) or
 *  the entrance; there is at least one exit to the village and it can be reached (its room is not closed). */
export function checkLevelExits(plan) {
  const f = [], where = [];
  const exits = plan.level_exits ?? [];
  const rooms = new Map(plan.rooms.map((s) => [s.id, s]));
  const mark = (text, c) => { f.push(text); if (c) where.push({ text, x: (c[0] + c[2]) / 2, y: c[4] + 1, z: (c[1] + c[3]) / 2 }); };
  for (const sx of exits) {
    if (sx.error) { f.push(`${sx.rule}: ${sx.error}`); continue; }
    if (!(sx.type in EXIT_TYPES)) mark(`${sx.rule}: type "${sx.type}" (${Object.keys(EXIT_TYPES).join(", ")})`, sx.box);
    const c = sx.box;
    if (!c || !(c[2] > c[0] && c[3] > c[1] && c[5] > c[4])) { f.push(`${sx.rule}: no zone`); continue; }
    const s = rooms.get(sx.room);
    const onPath = (plan.surroundings?.path?.points ?? []).some(([x, y, z]) => insideBox(c, x, y, z));
    const inRoom = s && c[0] >= s.box[0] - 1e-6 && c[2] <= s.box[2] + 1e-6 && c[1] >= s.box[1] - 1e-6 && c[3] <= s.box[3] + 1e-6;
    if (!inRoom && !onPath) mark(`${sx.rule}: the zone is not inside ${sx.room ?? "its room"} or on the path`, c);
    for (const p of (plan.figures ?? []).filter((q) => q.faction === "player")) {
      if (insideBox(c, p.x, p.y + 0.1, p.z)) mark(`${sx.rule}: the zone covers the place where the player starts (they would leave as soon as they arrived)`, c);
    }
  }
  if ((plan.exits ?? []).length && !exits.length) f.push(`the sheet has exits (${plan.exits.join(", ")}) and none in level_exits: the game would have no way out`);
  const toVillage = exits.filter((sx) => sx.type === "village" && !sx.error);
  if (exits.length && !toVillage.length) f.push("no exit goes back to the village");
  if (toVillage.length && toVillage.every((sx) => rooms.get(sx.room)?.closed)) f.push("every exit to the village is in a closed room: one cannot go back");
  return { id: "level_exits", ok: f.length === 0, faults: f, where };
}

/** "groups" check: a group is of a single room; if it has two or more enemies, one and only one is the leader; a
 *  lone enemy (or the boss) is nobody's leader. */
export function checkGroups(plan) {
  const f = [], where = [];
  const byGroup = new Map();
  for (const e of plan.enemies) if (e.group) byGroup.set(e.group, [...(byGroup.get(e.group) ?? []), e]);
  for (const [g, es] of byGroup) {
    const roomsOf = [...new Set(es.map((e) => e.room))];
    const leaders = es.filter((e) => e.leader);
    const bad = (text, e) => { f.push(text); where.push({ text, x: e.x, y: e.y + 1, z: e.z }); };
    if (roomsOf.length > 1) bad(`group ${g} joins enemies of ${roomsOf.join(", ")}: they would warn each other from one room to another`, es[0]);
    if (es.length >= 2 && leaders.length !== 1) bad(`group ${g} (${es.length} enemies) has ${leaders.length} leaders`, es[0]);
    if (es.length < 2 && leaders.length) bad(`group ${g} has a single enemy and marks it leader`, es[0]);
  }
  return { id: "groups", ok: f.length === 0, faults: f, where };
}
