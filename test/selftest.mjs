// SMAK checked against itself, with no game files:   node test/selftest.mjs      (npm test)
// A model is made from nothing, then read, changed in every way the kit can change one, checked and drawn.
// Run it first on a new machine: if it passes, Node is new enough and the kit is whole.
//
// The cases are in one file an area, beside this one, and run in the order below. That order matters: the
// first case builds the knife model that the others start from, and a few later cases use what an earlier
// one found. What they share (the temp folder, `test`, `sure`, the knife) is in helper.mjs; the two
// fixture-*.mjs files hold the small models that more than one area uses.
import { finish } from "./helper.mjs";

const areas = [
  "00-architecture", // layers.json: every file in a layer, no import pointing up; orphans, budget and game names measured
  "01-format", // a model written from nothing reads back; check; poses; the mesh
  "02-images", // PNG and BMP, a picture with holes, a texture replaced
  "03-change", // meshes swapped and added, bones added, animations replaced and added, textures put inside
  "04-render-and-kits", // render, sheet, strip, uvMap; the axe and bow kits
  "05-workshop", // turned surfaces, creases, ridges, bands, bosses, a leaf, a tube
  "06-bodies", // putBody and carryPicture
  "07-wear", // a head in a helmet, one size to another, graft to the bone above, several models as one
  "08-place", // paint by place, loose pieces, graft by the bones' names
  "09-islands", // a picture's islands, paint by island, soft edges, passes, blur, copyBody
  "10-layers", // layers of a picture: values, distances, regions, busy, layerMap
  "11-commandline", // bin/smak.mjs
  "12-servers", // the viewer and the editor
  "14-orbit-and-normals", // render with a distance; copyBody with normals stored as nothing
  "15-obj", // Wavefront .obj files read, stood up and made into models; `smak obj`
  "16-mcp", // the MCP server: the protocol, the guide by section, info, check, render, and run
  "17-library-faults", // a file cut short, skins of two sizes, a texture given twice, a shape's own normals
  "18-tool-faults", // the command lines' wrong arguments, addresses a server cannot read, a taken port
  "20-maps-read", // compiled maps: read, entities changed and put back, contents, visibility, light, textures, .wad files
  "21-maps-make", // brushes, a map written and read, the plan check, the leak hint, the compile where VHLT is installed
  "22-maps-draw", // pictures of a map: views, plans, the source drawn; the map commands; the MCP tools on a map
  "23-maps-walk", // the walk test, entities at their true size, sections, storeys, views through openings
  "24-maps-mods", // entity definitions from an FGD and learned from maps, a mod's profile and rules, the files entities name
  "25-maps-seen", // a map's pictures with the game's files: models textured and posed, sprites, the sky, `{` holes
  "26-maps-play", // the walk test playing more: jumps across gaps, one-way places, slopes too steep to stand on
  "28-maps-profile", // a profile's ways out and the model it gives an entity; --mod on the picture commands
  "27-play", // the play driver: steps made actions, a map played through a fake driver, `smak play`'s refusals
  "29-monster-parts", // a monster's parts: hit boxes, attachments, controllers, an animation's travel and box, the floor's line
  "30-animate", // animations written as poses: turns in the model's axes, a leg bent to its foot, keys, the walk's measures
  "31-items", // a submodel added before the last bodypart and its bases, a piece laid on one that is there, an item's family, `smak item`
  "32-map-faults", // a walked floor at 0 asked as yes or no, entities switched off, markers and wiring, a counter with no brush, scripts placed
  "33-compile-light", // a compile seen to work and stopped at its time, the portals foretold, a draft; the light on a map's floors
  "34-fbx-read", // FBX read: binary (32 and 64 bit, zlib arrays) and text, polygons cut, texture coordinates turned, nodes placed
  "35-glb-read", // glTF read: a .glb and a .gltf with its .bin, a turned node, a picture inside, strips and fans, sparse numbers
  "36-import-model", // a bought model as a prop (true size, fitted, on its base) and as a piece (its grip found or told, a shield's face)
  "37-import-rig", // a file's skeleton, skin and animations made a studio model's, from FBX and from glTF
  "38-import-commandline", // smak import: a file, a prop, a folder with its sheet and table, --anim; smak item with a bought model
  "39-import-faults", // what the readers refuse and say: cut short, old versions, Draco, a .bin not given, a JPEG, wrong options
  "40-play-heard", // the play driver hearing the game: until, expect, the view, a place, a session kept and served, the sheet
  "43-maps-reach", // a body by its name, a ladder off the grid, teleports, walls that give way, why each part of the floor is not walked to, a profile's lists
  "41-play-steps", // the play driver's later steps: from where an until hears, a tap, the view turned to a place, a block repeated, a run that stays
  "42-play-fight", // a fight played by one step: the nearest enemy found, faced and struck, heals, deaths, and what happened counted
  "45-map-small-faults", // stairs with no step level with the upper floor and treads on the grid, hlvis's time said and not foretold, one map's own scripts
  "44-maps-measure", // a map in numbers (widths, headroom, sight) and beside others; maps at one scale; views from starts together, a view of one colour left out
  "46-reskin", // an island given pixels of its own, a re-skin by rules with its pictures before and after, `smak reskin`, check --source
  "47-sequence-from", // an animation of frames of another, backwards or held; `smak sequence-add --from`
  "48-animate-hold", // a held thing aimed and gripped, a bone held at a turn of its own, the quaternions, a fall kept on the ground, yaw with a named view
  "49-compose", // a piece composed on an imported rig's parts before building; the workshop's skinned body
  "50-play-session-long", // a session's run quiet for long still answered (headers at once, a beat, no fetch); folders laid over, what changed put
  "51-map-bands-open", // a band left empty at a place on purpose, said by a key the bands rule reads: only the true faults told
  "52-play-fight-ways", // a fight that prefers a kind of enemy, sidesteps round a crowd to it, dodges a place it is warned of
  "53-play-runner", // a line said before its step, sections and a run from one, kept values, a travel, the summary, the script lint
  "54-play-fight-reach", // an enemy a fight cannot get at (passed over, stopped at, gone to, shot at), a ranged weapon drawn and put back, a quiet without its line, a census, a walk that moves nobody
  "55-map-encounters", // how a spawn area's monsters come (fired by what, seen appearing, back soon, races at war, a far reward), a map's character
  "56-map-roleplay", // switched lights as the map starts, rooms carved in textures of their own, a map's wiring, a line of sight in one walk, The Specialists' profile
  "57-map-ground", // spaces of any outline carved, paths and curves, brushes turned, a cliff, maps from an SVG or a PNG sketch
  "58-map-viewer", // a map as a 3D scene, props held against the world (stuck, floating, facing a wall), the map viewer served
  "59-map-country", // cliffs that lean along an outdoor map's rock, ground that rises and falls, patches, paths, a broken wall on a slant
  "60-reduce", // fewer triangles: the quadric reducer keeps a shape closed, its border, its volume and its charts
  "62-sprites", // a .spr written as it is read
  "63-sounds", // a sound file written as it is read, measured, checked as the engine needs it, and its loudness
  "65-mod-code", // a mod's entities read from its C++ source and an FGD written from them; Biped's bones in their languages
  "81-rigid", // a bodypart added that keeps every body number, one taken out, the header named, rigid pieces laid into as many as the limits need
  "82-solids", // convex solids in plain JavaScript: closed, facing out, convex, their points counted
  "83-kitbash", // the kitbash kit's 45 parts: closed, within their reach, the same for one seed
  "85-motion-overlaps", // pieces on bones driven into each other: a pair swung together caught, a pair apart not
  "86-unwrap", // pieces unfolded into nets on one picture: no texel twice, true density, mirrored halves on one
  "88-reproportion", // bones made longer and shorter: every turn kept, the feet on the ground, a walk that does not slide, rigid pieces whole; the feet's slide measured
  "89-animations-elsewhere", // animations kept in <name>01.mdl files posed by the pictures, posesFor and the overlaps
  "105-sweep-slab", // the sweep's drops: no fall through a slab a body does not fit on by a wall
  "104-fixtures", // lamps built as fixtures: a sconce on a wall facing any way, a chandelier; stairs of open treads
  "103-fitted", // a picture fitted to a brush: its corner on each face's, whole when asked, words that read on every side
  "96-map-teams", // a map's two teams as ts_matchmode splits them, its spawn file, sight and walks across; profiles by name, the game found, a mod's own dressing, lamp faces
  "95-rcbot-waypoints", // RCBot's .rcw read and written byte for byte
  "19-example-and-kit-faults", // the examples' wrong arguments and refused models; the kits' fittings and rings
  "108-play-native", // the Steam game's driver against a fake engine: the console loop, a command once, a map entered, its screenshot, its refusals
  "113-demo", // a GoldSrc demo read: each frame's view of the player, its command, the server's movement settings
  "107-broken-cases", // every checker failing an input broken in one way, by the sentence it must give, and passing its twin whole
  "124-bsp2", // Xash's BSP2 read beside version 30: told by its header, the same shape and numbers, 32 bit numbers kept, grey light, walked and checked
  "160-maps-doors", // room before a door (check/maps/doorways.mjs): both sides of a clear door with room, a crate and a prop with no clip each found on their side, each door seen from both sides from where it is seen, map-doors' PASS and FAIL lines
  "183-form", // form: boxes measured against round things (axes, bare edges, silhouette), a chamfered box, profiles extruded and swept into brushes and meshes, the limits, check's form warning
  "174-pvs", // checkPvs: the faces drawn from where players stand, from the compiled visibility; BSP2 too; the heat map
  "189-make-builders", // the make layer's form builders: sloped faces wear their picture in their plane, turned snaps when told, frame places, roof, dome, arcade, tree, railing kinds, scale
  "190-exact-turns", // turned exact at any angle (the pieces of a form keep sharing their planes), snap on request through frame.place and arcade, dome exact, checkPlan's off-grid fact, compileMap's warnings grouped by kind; with VHLT_DIR an arcade at 12 degrees and a dome compiled rounded and exact, hlbsp's ambiguous leaves 0 for the exact
  "191-map-battery", // mapBattery and smak map-battery: every player-facing check over a built map in one place (reach, light, door and opening fronts, spawn looks, sky gaps, coplanar faces, PVS, budget, sweep, the compile's log) on the kit's fixtures; reachOf's room-sized floor not walked to as a warning, lightReport's boxes of any height and rooms not walked to, sweepOf's bound; with VHLT_DIR a door with a pillar before it compiled
  "192-map-coplanar-skygaps", // coplanarFaults (a brush entity's face on another looking the same way) and skyGaps from every eye on the kit's fixtures (a slit under a roof, an arch against a wall in the open), the CLI
  "193-motion", // motion: one animation measured bone by bone, the summary the bands hold, the hard faults (a pop, lockstep, foot slide, a tail) on a biped made from nothing, check's grouped motion warning, smak motion and its picture
  "194-screen", // the game's eye: a view model on the player's screen (Hor+ 16:9), every frame, onion skin, beside, the GIF's rate; the screen covered and a mesh seen into, smak motion's WARN lines
  "195-map-drive", // driveOf and smak map-drive: a vehicle's way along a line (waypoints by class and number, nearest next, points; closed) on the kit's drive fixture (five roads: whole, a pit, a step, no north wall, a block); with VHLT_DIR the fixture is made again
  "196-wad-check", // checkWad and smak check on a .wad: names, duplicates, sizes in 16s, the four mips, a { texture's key colour, animated sets; the writer's refusal of a long name
  "197-sweep-texture", // a texture along a sweep (sweepProfile and loftBrush `along`, alongAxes: v the arc length, equal on both sides of a join) and compileMap's `hulls` (point hull file); with VHLT_DIR a room compiled both ways
  "198-props-ground", // props on the floor: a model's foot, the floor under each point of it, a prop that floats or stands over a slope or an edge (propsOf, the battery's props), groundProps standing each prop on a compiled floor; with VHLT_DIR a ramp compiled, a prop across it warned of, grounded and quiet
  "199-floor-cover", // floorCover and smak map-cover: floor with solid under it and no face (a hole the game draws) on the kit's two rooms with a floor face taken out of the face lump, walked and on the whole grid, an ignore box, the battery's cover; with VHLT_DIR a room of CLIP, a func_wall step, a trigger and turned prisms in func_detail read as no hole
  "200-split", // buildMdl cuts a submodel over 2048 points or normals into bodyparts after the last, all shown by body 0, every corner's point, normal, pixel and bone kept (the same corners posed, the same pixels drawn); check's error names the heaviest meshes and the way out
  "201-map-look", // lookOf, lookAgainst, lookSheet and smak map-look: a view beside its reference on pictures whose answer is known (itself, darker, grey, even against pools of light, a HUD left out by a box), the sheet, the CLI
  "202-pack-gltf", // the glTF pack (packs/gltf): the two rooms as a .glb held against the specification, each texture's area, the walls facing in, map-view's picture, a { texture masked, tools and sky left out, a model placed twice on one mesh; the lit way: sets with TANGENT, the lamps, texture lights, a set of another texture left out
  "203-pack-solid", // the solid pack (packs/solid): booleans on the kit's meshes through manifold-3d, closed, by volume, textures and normals carried, a model of a cut passing check; the refusals and the install sentence with no package
  "205-faults-v12", // what the mess hall found in 1.2: reach's seen boxes and the battery passing them and --ignore, a fog entity that is no place gone to, the help and the light's line
  "204-pack-assets", // the assets pack (packs/assets), no network: Poly Haven's list searched and kept, the download through a stand-in for the network, a small glTF in metres made a prop standing upright on z = 0 at its true size and at a height, its picture carried, an opacity map made holes, a file on its side failed, the sheet, the credit, the command's refusals
  "206-pack-materials", // the materials pack (packs/materials), no network: ambientCG's and Poly Haven's lists kept and searched together, the sets downloaded through a stand-in (a zip unpacked, DirectX's normal only when alone), a material made from a small set (its size, it tiles, 256 colours, the set and its json, the normal turned), a part mended, the folder a .wad checkWad passes colour for colour, marks on colour and normal together, the sheet, the refusals
  "207-faults-v14", // what the lounge found in 1.3: a face of more than 28 points before the compile (L3), a model too heavy to draw said (L4), a sweep whose section changes (L1), loft faced by its volume (L2), a model's lit set (L6), a model's origin in solid (L5)
  "208-pack-godot", // the Godot pack (packs/godot): the two rooms as a Godot 4 project read back with no Godot: the two .glb packs/gltf's own, the start, the ambient and the probe's box the map's, each option, the refusals, own.gd kept, the command
  "209-pack-signs", // the signs pack (packs/signs): a sign drawn by a program onto a texture: its stroke font, words laid in a box, the shapes, neon's glow and emissive, a lit panel, paint worn over a material of packs/materials with its set carried over and taken by packs/gltf's lit way, a plate, the folder a .wad checkWad passes, the sheet, the command's refusals
  "210-kit-faults", // what a district found in 1.4: a uv in texels refused in a sentence (D14), rails no room (D4), a dark room's place (D5), form's count of what it measured (D3), the compile's log written (D9), carve's hidden faces (D2), the picture helper
  "211-pack-remaster", // the remaster pack (packs/remaster): two zones on the kit's two rooms held to their boxes, each fault said, the zones' textures in one .wad, what an eye sees that a zone cannot change, the commands
  "212-pack-forge", // the forge pack (packs/forge): a place forged from a sheet and checked, a sheet in GoldSrc units turned into metres and back, the GoldSrc checks (door, corridor, headroom, stairs) each failed by a seeded fault, the plan written as a Valve 220 map with the game's entities that checkPlan passes
];

// one after another: each file runs its cases as it is loaded, and the servers' cases wait for their answers
// `npm test` runs the fast suite (under two minutes, no compiler, every commit); `npm run test:slow` (`--slow`) runs
// every area. An area is slow when it took 5 seconds or more, timed on 2026-11-09 (SMAK_TIMINGS=1 prints each area's
// time): the ones that build whole sites and run their checks, or start many command lines. 107-broken-cases is slow
// too, 606 s, but its registry assertion (every checker has a broken case or a reason) stays in the fast suite: the
// cases are only registered there (SMAK_FAST=1, test/broken/case.mjs) and run in the slow one.
const slow = new Set([
  "108-play-native", // 50 s
  "11-commandline", // 6 s
  "18-tool-faults", // 12 s
  "19-example-and-kit-faults", // 21 s
  "22-maps-draw", // 19 s
  "23-maps-walk", // 9 s
  "44-maps-measure", // 7 s
  "107-broken-cases", // 606 s: the cases run only in the slow suite
]);
const everything = process.argv.includes("--slow") || process.env.SMAK_SLOW === "1";
if (!everything) process.env.SMAK_FAST = "1";

const timings = [];
const skipped = [];
for (const area of areas) {
  if (slow.has(area) && !everything && area !== "107-broken-cases") {
    skipped.push(area);
    continue;
  }
  const started = Date.now();
  await import(`./${area}.mjs`);
  timings.push([area, Date.now() - started]);
}

if (process.env.SMAK_TIMINGS) {
  for (const [area, ms] of timings) console.log(`TIME  ${String(ms).padStart(7)} ms  ${area}`);
}
if (skipped.length) console.log("\nfast suite: " + skipped.length + " slow areas left to npm run test:slow (" + skipped.join(", ") + "); the broken cases are registered, not run"); // prettier-ignore
finish();
