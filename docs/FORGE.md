# The forge: a place from a sheet, checked, walked, seen, and written as a GoldSrc map

The forge makes a place (rooms, doors, stairs, vaults, roofs, props, enemies, loot, lights) from a **sheet**, a JSON
file of rooms on a plan, and checks it: every room reached, the path walked by a body of the player's size, the
stairs climbable, the doors wide enough, the dark places measured. Its viewer draws the place in 3D in a browser
(Babylon.js) with the checks beside it, and takes pictures without a window. For a GoldSrc game it reads a sheet in
GoldSrc units, holds the place to a GoldSrc player's numbers, and writes it as a Valve 220 `.map` that the kit's
compile and checks take on. An agent can so build a map, look at it, walk it and fix it before any compiler runs.

The code is the optional pack `packs/forge` (the kit never imports it). It came from a level forge written for a
Godot game (2026-12-06), and was put into English whole on the same day: code, sheets, keys and values.

```
cd packs/forge && npm install          # once: Babylon, esbuild (the viewer's bundle), Playwright (pictures)
node packs/forge/bin.mjs check monastery                     # every check: PASS or FAIL
node packs/forge/bin.mjs view goldsrc-test                   # the viewer in the browser
node packs/forge/bin.mjs capture goldsrc-test --dir out/fg   # pictures: plan, iso, 3D, each room, the start, the light
node packs/forge/bin.mjs map goldsrc-test -o out/fg/adv_test.map --game <mod folder> --game <valve folder> --compile
```

The core (forge, checks, export) needs no `npm install`; the viewer and the pictures do.

## Commands

`node packs/forge/bin.mjs <command>`; a sheet is a path to a `.json` or a name in `packs/forge/sheets/`.

| Command | What it does |
|---|---|
| `forge <sheet> [--seed N] [--out plan.json]` | the plan, as JSON (default `out/forge/<sheet>.plan.json`) |
| `check <sheet> [--seed N]` | every check, PASS or FAIL (the tests' `--seed-faults` spoil a copy to show each check fails) |
| `view [<sheet>] [--port 8765]` | serves the viewer (`/viewer/viewer.html?sheet=<name>&seed=N`) |
| `capture <sheet> [--dir folder] [--seed N]` | the viewer's pictures, headless. The monastery and the sampler have their own sets (and `--light`, `--surroundings`, `--styles`, `--masonry`, `--framings`); any other sheet gets `plan`, `iso`, `whole`, `whole_open`, `whole_open_painted`, `room_<id>` for each room, `walk_start`, `walk_start_light`, `whole_light` |
| `map <sheet> -o x.map [--game folder ...] [--no-props] [--no-detail] [--force] [--compile [--fast] [--threads N] [--out x.bsp]]` | the place as a Valve 220 map (below); with `--compile`, `compare` runs on the new `.bsp` and its result is printed: PASS needs map-check, map-reach and compare |
| `compare <sheet> <x.bsp or x.map> [--game folder ...] [--seed N]` | the plan against the compiled map (below) |

The checks also run in the viewer (the left panel lists them; a fault is pointed at in red in the view).

## The sheet

Axes: **x east, y up, z south**, in metres (or in GoldSrc units with `"profile": "goldsrc"`, below). A room's box is
`box: [x0, z0, x1, z1]` on the plan; its floor is at `y0`, its height `height`. Walls are 0.4 m thick (16 units in a
GoldSrc sheet), centred on the box's edges. Sides are `n` (z0), `s` (z1), `w` (x0), `e` (x1). Examples in
`packs/forge/sheets/`: `goldsrc-test.json` (three rooms), `outpost-yard.json` (a canyon yard, a hall of the prop kit, a lit tunnel, a
control room in alarm: the GoldSrc showcase), the sampler (every shape), the monastery (35 rooms,
surroundings, versions).

| Key | Meaning |
|---|---|
| `place`, `name`, `note`, `layer` | the sheet's id, its title, a note, its layer number |
| `profile` | `"goldsrc"`: the sheet is in GoldSrc units and held to the GoldSrc profile |
| `entrance`, `exits` | the room the player enters by; the rooms that lead out |
| `level_exits[]` | level exits: `id`, `type`, `room`, `side`, `at` (where along the side, 0 to 1) |
| `door` | the default door: `width`, `height` |
| `eye` | the eye's height |
| `light` | the light goal: `ambient`, `sky` (what the sky adds in an open room), `dark` (the share of the path that may be dark, as `[least, most]` percent), `profile` |
| `materials` | the sheet's own materials, painted like the forge's (below) |
| `rooms[]` | `id`, `name`, `type`, `box`, `y0`, `height`; `sky` (open to the sky), `covering` (why a covered room needs no roof), `mat` (`wall`, `floor`, `ceiling`, `courtyard`, `tread`), `shapes[]`, `props[]`, `lights[]`, `fight` (a kind of fight), `loot` (how many loot spots), `climb` (a stair: `from`, `to` sides, `rise`), `gallery` (a cloister's gallery width), `floorplan` (`rectangular` or `round`), `mood`, `brightness` (every light of the room times it), `purpose`, `state`, `play` (what the room is for, its state, its play: text) |
| room `type` | `room`, `stair` (a straight stair), `cloister`, `outdoor`, `village` |
| `doors[]` | `a`, `b` (the rooms), `type`, `width`, `height`, `y` (the sill), `at`, `crown` (its head: `round_arch`...), `name`, `starts_open`, `opened_by` and `need` (a gate), `one_way` with `from` (a drop or a ladder only down: the path, loops and shortcut pass it from `from` only) |
| door `type` | `open` (the default), `arch`, `window`, `secret`, `trapdoor`, `walled_up`, `collapsed`, `barred` (opens from `from` only), `grille`, `broken`, `gate` (a door the game shuts and opens: a GoldSrc func_door named `name`) |
| `shapes[]` | shapes in a room: `arcade`, `pillars`, `vault`, `apse`, `buttresses`, `openings`, `breach`, `dome`, `cone`, `well`, `spiral_stair`, `roof`, `chimney`, `blocks`, `rocks`; with `side`, `at`, `width`, `height`, `spacing`, `pillar`, `impost`, `arch_rise`, `depth`... and `mat` |
| `props[]` | furniture: `type` (`bed`, `table`, `bench`, `desk`, `altar`, `hearth`, `well`...), `n`, `size`, `toward`, `gen` (`wall`, `scattered`, `rows`, `placed`), `side`, `rows` |
| `lights[]` | `source` (`torch`, `candle`, `lamp`, `brazier`, `hearth`, `sodium`, `dim`), `side`, `at`, `x`, `y` (over the room's floor), `z`, `on` (over a prop) |
| `path`, `loops`, `shortcut`, `views` | the main path (room ids), its loops, a shortcut (`from`, `to`, `factor`), sightlines (`from`, `toward`) |
| `fights` | `enemies` (how many for each kind of fight), `hard_ones`, `separation`, `wall_margin` |
| `figures[]` | `faction` (`player` = the player), `room`, `x`, `z`, `heading` (0 north, 90 east), `pose` |
| `surroundings` | the land round the place: terrain (`margin`, `level`, `apron`, `slope`, `drop`), `path`, `forest`, `treeline`, `grounds`, `profiles` (skies, Godot `.tres` files) |
| `versions[]`, `framings[]` | versions of the place (other doors, rooms, fights, bosses); saved camera framings |

Two shapes are for places that are not built of masonry:

- **`blocks`**: boxes given whole, `boxes: [{ box: [x0, z0, x1, z1], y0, height, mat, walkable }]` (`y0` in the sheet's
  heights, as a room's; the room's floor by default). Crates, machines, tanks, gantries: each a piece of its own
  material; a `walkable` one is walked on and does not count as blocking a passage.
- **`rocks`**: rough boulders (convex hulls) along the room's `sides` (or `"all"`), from the wall inwards up to `depth`,
  one about every `spacing`, rising to `reach` (0 to 1) of the room's height, of the room's wall material. A boulder
  over a door is left out. An outdoor room so becomes a canyon or a cave carved from rock. With `jitter` (0 to 1) their
  spacing, size and turn vary; with `scatter: n`, `n` free boulders of about `size` are strewn over the floor; both keep
  out of the lane (`lane` wide, from each door to the room's middle) and `clear` from the doors.

Outdoor shapes (`shapes-outdoor.mjs`) and the prop kit (`kit.mjs`), lengths in the sheet's units:

- **`cliffs`**: rock walls of slanted convex slabs along `sides`, `depth` deep, one about every `spacing`, overlapping,
  each leaning back (`lean`), to an uneven top about `reach` of the room's height; `overhangs` (0 to 1) of them get a lip
  over the player's head (from 2.4 m up); none within `clear` of a door's front. In a room sealed by itself
  (`goldsrc.sky_box: false`) the wall behind them is sky above their lowest crest, so the skyline is the rock's.
- **`ground`**: the floor raised in swells, triangles of a height field `cell` apart, up to `relief` high, `wavelength`
  between swells, flat for `apron` before each door and at least `least` thick; no slope over `max_slope` degrees (20
  unless told: the relief is cut down to keep it). The walk, the figures and the export's entities stand on it exactly.
  The `slope` check (GoldSrc) fails any walkable top steeper than the engine's 45.6 degrees.
- **`kit`**: brush props, chunky and bevelled, each a `func_detail` in the map: `type` `crates` (`n`, `size`), `pipes`
  (`n`, `radius`, `y`, on brackets), `tray`, `beams` (across the ceiling every `spacing`), `railing`, `catwalk` (a deck
  `y` up and `width` deep along a wall, posts, a railing, and a stair down at `stair` `start` or `end`, `stair_width` the
  deck's unless told, its risers the profile's), `console` (`width`, `depth`, `height`, a slanted top and a screen),
  `tank` (`radius`, `height`, bands and a cap), `barrier` (`n`, `length`), `lamp` (a fixture that brings its own light).
  `place`: `wall` (`side`, `at`, `span` or `length`, `from_wall`), `corner` (`corner` nw/ne/sw/se), `door` (beside the
  door to room `door`, `hand` left/right/both), `scatter` (`n` at random, out of the `lane` and `clear` of doors and of
  what is there), `ceiling` (along the room's long axis or `axis`, the beams' and pipes' own). Anything of the kit
  standing in a doorway is left out. The parts' materials: `crate`, `metal`, `pipe`, `beam`, `grating`, `rail`,
  `console`, `screen`, `tank`, `barrier`, `lamp` (the shape's `mat` changes them).

**Light** (`lighting.mjs`): a room's `mood` (`sodium`, `cold`, `alarm`, `warm`; the sheet's `light.mood` for the
rest) colours every light in it; its `brightness` (1) multiplies their energy, and the sheet's `light.brightness`
(`{ "sodium": 0.8, "alarm": 1.4 }`) every room of that mood's (dark side rooms, lit ways on). `light.fill: true` or
`{ spacing, tunnel, energy, below }` gives each covered room fixtures by its size where no light of its own is near: one
flat on the ceiling every `spacing` square, and in a room as long as `tunnel` (2.5) times its width, on its walls one
side then the other; each hangs `below` (10 units, the sheet's units) under its room's ceiling, whatever the room's
height, so a 144-high corridor's lights are over a jumping player's head. A room with `lit: false` is left dark on
purpose. Each fixture is written as a brush of `lamp` with its `light`.

Shape pieces are convex: `box`, `prism` (`pts`, `y0`, `y1`), `profile` (a profile swept along `axis` from `from` to
`to`, `pts` as `[t, y]`), `solid` (the hull of `vs`); `opening: true` makes one an opening that cuts the walls.

**Materials**: `ashlar`, `rubble`, `brick`, `tile`, `plaster`, `boards`, `flagstones`, `earth`, `grass`, `rock`,
`leaf_litter`, `moss`, `water` (`materials.mjs`). A sheet adds its own in `materials`, each painted by a pattern of
`paint.mjs` (`coursed`, `rubble`, `tile`, `plaster`, `boards`, `earth`, `grass`, `water`) with up to four `inks`:

```json
"materials": { "metal_wall": { "pattern": "coursed", "inks": ["#4e5458", "#2e3236", "#5e6468"], "course": 32, "piece": 32, "variation": 0, "joint": 1, "noise": 0.06, "tone": 0.08 } }
```

The plan the forge returns keeps the sheet's words: `rooms`, `doors`, `pieces`, `props`, `enemies`, `loot`, `figures`,
`lights`, `surroundings`, `measures`; every item carries `rule`, the path of the sheet's line that made it, so a fault
names the line to change.

## The GoldSrc profile

`"profile": "goldsrc"` makes every length of the sheet a GoldSrc unit (`packs/forge/goldsrc.mjs`): the forge turns
them into metres at 39.37 units a metre, and the export turns them back, so a sheet's whole numbers come back whole.
The `goldsrc`, `light` and `materials` blocks are not converted. The numbers, all in units:

| | |
|---|---|
| player | 72 tall standing, 36 crouched, 32 wide; a step of 18; a jump of 45 (63 with the legs drawn up) |
| door (checked) | at least 48 wide and 80 high; the sheet's default door is 64 x 96 |
| corridor (checked) | 64 between the walls' faces: two players pass |
| stairs | a straight stair's riser is 16, no step over 18 (checked), 80 clear over each step |
| room height (checked) | at least 80 under the ceiling |
| walls, slabs | 16 thick |
| parapet | a drop over 36 at a walked edge wants one |

The walk check (`walk`) moves the GoldSrc body over the place; `stairs` holds each step to 18; `door_size`,
`corridor` and `headroom` are checks of their own, which pass on a metric sheet. `door_size` also holds the doors
to the monsters' bodies: `goldsrc.bodies` gives each monster script's `[width, height]`, and every door of a room
that monster is put in (by a fight, a wave spot or a boss) must let it through.

## The map

`map` forges and checks the sheet (a failing sheet is not written unless `--force`), and writes a Valve 220 `.map`
(`export-map.mjs`, through the kit's `make/maps/source.mjs`):

- **rooms**: a floor slab, four walls cut by the doors and by the shapes' openings (a wall two rooms share is made
  once), a ceiling slab unless the room is open to the sky, has a roof, or is covered by the rooms above;
- **doors**: a gap; a walled-up one filled; a window filled with CLIP; a secret door a `func_door` that opens when
  used; a trapdoor a hole with a `func_ladder`; a **gate** a `func_door` named by its `name`, Toggle (spawnflags 32,
  and 1 more with `starts_open`), moving up: the game's script shuts and opens it;
- **shapes and props**: each convex piece one brush, in a `func_detail` (`--no-detail`, `--no-props`);
- **the sky**: a hollow box of sky round all, 64 out and 16 thick: the map cannot leak; outdoor rooms' open edges are
  CLIP up to the sky. With `goldsrc.sky_box: false` the map is **sealed by its own rooms**: outdoor rooms get walls of
  their material, and each room open to the sky a lid of sky; nothing is compiled that is not played;
- **entities**: `info_player_deathmatch` x `goldsrc.starts` (4) and an `info_player_start` round the player's figure;
  for the msscript plugin, `info_ms_charselect` there, `info_ms_checkpoint` for each `goldsrc.checkpoints` entry
  (`radius`, `targetname cp_<room>` or `id`; `angles` from `heading`, or `toward` a room's middle or a door by its name
  or id: the respawn's yaw; `when`, `target` as given), an `info_target` with `msscript_monster` for each enemy (the script from
  `goldsrc.monsters[<fight kind>]` or `["*"]`) and one with `msscript_item`/`msscript_count` for each loot spot
  (`goldsrc.loot`); a `light` for each light (brightness `energy x 100`), a `light_environment` when a room sees the
  sky (`goldsrc.sun`: `color`, `brightness`, `pitch`, `yaw`); worldspawn's `wad`, `skyname` (`goldsrc.sky`) and
  `MaxRange`.

Axes: map x = forge x, map y = - forge z, map z = forge y; yaw = 90 - `heading`.

**A strike** (the msscript plugin's arenas and bosses; the block's `x` and `z` are the sheet's, units on a units
sheet):

| Key | Written as |
|---|---|
| `goldsrc.arenas[]`: `room`, `name`, `inset`, `doors`, `exits`, `target`, `wave_gap`, `message`, `when` | a `func_ms_arena`: a box of AAATRIGGER, the room less `inset`, with `targetname`, `doors` and `exits` (the gates' names, by commas), `target`, `wavegap`, `message`, `when` |
| `goldsrc.waves[]`: `arena`, `wave`, `monster`, `count`, `x`, `z`, `spread`, `delay`, `heading` | an `info_ms_wave` on the floor of the room at `x`, `z` |
| `goldsrc.bosses[]`: `room`, `name`, `monster`, `title`, `x`, `z`, `radius`, `height`, `doors`, `exits`, `target`, `when`, `health`, `final`, `heading`, `chest` | an `info_ms_boss` (`targetname`, `name` = the title...), and with `chest: { x, z, heading }` an `info_ms_strike_chest` naming the boss |
| `goldsrc.models[]`: `model`, `x`, `z`, `lift`, `heading`, `clip`; or `room`, `side`, `at`, `from_wall` | a static model (`goldsrc.model_class`, `ts_model` unless told) on the floor (the highest ground under a standing player's footprint) at `x`, `z`, or by a room's wall (`side` n/s/e/w, `at` 0 to 1 along it, `from_wall` out) facing into the room; with `clip: [x0, z0, x1, z1, height]` round that spot, a box of CLIP in the `func_detail`, since the model does not collide; `clip: "auto"` takes the box from the model's first sequence (`bbmin`, `bbmax`) turned by its yaw, said when the model is not found |

**Wiring** (the entities a co-op facility map needs: trigger boxes, buttons, gates, and the msscript plugin's proposed spawns, placed monsters, objectives, holds and caches). `name` is the targetname:

| Key | Written as |
|---|---|
| `goldsrc.triggers[]`: `room` (less `inset`, 16) or `box` `[x0, z0, x1, z1]`, `height`, `name`, `target`, `once` (true), `delay`, `wait`, `master`, `killtarget` | a `trigger_once` (`once: false`: `trigger_multiple`) of AAATRIGGER from the room's floor, its height or the room's |
| `goldsrc.buttons[]`: `room`, `side` (n/s/w/e), `at` (0.5), `y` (48 over the floor), `size` (24), `name`, `target`, `locked_by`, `wait` (-1: stays in), `delay` | a `func_button` 8 deep on the wall's face, of `*button` (the console's texture unless the table has one), moving into the wall; `locked_by` is its `master` |
| a gate's `opened_by`, `need` | a `game_counter` named `opened_by`, `health` = `need` (1), fire once, targeting the gate: two buttons (or an arena and a button) that target it open it on the second fire |
| `goldsrc.spawns[]`, `placed[]`, `objectives[]`, `holds[]`, `caches[]`: `x`, `z` (or the `room`'s middle), `lift` (16), `heading` or `toward`, `name`, and the entity's own keys | an `info_ms_spawn`, `info_ms_monster`, `info_ms_objective`, `info_ms_hold`, `info_ms_cache` with every other key as given (`when`, `target`, `monster`, `count`, `maxlive`, `interval`, `total`, `until`, `hidden`, `wake`, `msscript_monster`, `message`, `need`, `done`, `step`, `seconds`, `radius`, `height`, `doors`, `ammo`, `health`, `uses`...; a list joined with commas) |

A door to keep shut until a fight is won is a gate whose `name` (or `opened_by`) an arena's, a boss's or an objective's
`target` names. A name the block gives that the sheet has not (a door, an arena, a room) is a warning, and so is a
`target`, `master`, `killtarget` or `until` of any entity that names no entity of the map.

**Materials**: `TS_MATERIALS` in `goldsrc.mjs` gives each material a texture of The Specialists' `.wad` files:

| Material | Texture | .wad |
|---|---|---|
| ashlar | mr_ashlar | meridian.wad |
| rubble | stonewall1 | specialists.wad |
| brick | bricks | specialists.wad |
| tile | wall4 | specialists.wad |
| plaster | mr_plaster | meridian.wad |
| boards | wood4a | specialists.wad |
| flagstones | mr_stone | meridian.wad |
| earth | dusty1 | specialists.wad |
| grass | cs_grass | specialists.wad |
| rock | rocks | specialists.wad |
| leaf_litter | grass1_mossy | specialists.wad |
| moss | cs_greengrass | specialists.wad |
| water | mr_green | meridian.wad |
| the sky, clip, a trigger | sky, clip, aaatrigger | halflife.wad |

The sheet's `goldsrc.materials` adds or changes lines (`{ name, wad, scale }`: `scale` in units a texel, 1 if not
given; `"*gate"` for its gates), so a sheet's own materials get their textures; another mod passes its own table to
`planToMap(plan, { materials })`. The prop kit's textures (`crate` xcrate5b, `metal` metal2, `pipe` metal_rusty5eee,
`beam` beam1c, `grating` boiler1b, `rail` metal2, `console` comp3c, `screen` panel3, `tank` metal_rusty5ccc, `barrier`
crete28, `lamp` ~trn_lt1) are in the same table.

**Texture fitting** (`fit.mjs`, with the textures' sizes read from the `.wad` files): a wall's face holds whole tiles
from its room's corner (the scale moved at most a quarter from the table's, the same both ways) with the tile's foot on
the floor; the face a wall shows the room beyond is fitted to that room, and a covered room's wall toward an open one
keeps its own material (a building's front seen from the yard). A floor holds whole tiles from its corner. A room's
`trim: [{ mat, y, height }]` is a band of that material round its walls (`y` up from the floor), one tile high whatever
the texture's height (a hazard stripe, a skirting, a beam). A prop's box holds its texture whole on each face with
`fit: "whole"` in the table (a crate, a screen, a lamp), else whole tiles at the table's scale. Slanted faces (a rock, a
roof) are aligned to the face. Without the sizes (no `--game`) textures are world-aligned as before.

**Water**: a room's `water: { depth, y, box: [x0, z0, x1, z1], alpha }` is a `func_water` (skin -3, render mode 2) of the
table's `"*water"` texture, from the floor up `depth`; no `"*water"` in the table, or a name without the leading `!`
the engine needs for water, is a warning (none of the mod's or Half-Life's `.wad` files read here has one: a sheet
gives its own).

The `.wad` files are found by name in the `--game` folders (the mod's first). The map is looked over by the kit's
`checkPlan` against those textures; with `--compile` it is compiled with VHLT (`VHLT_DIR`, `docs/MAPS-MAKING.md`;
`--threads N`), a leak is said with its place, and the `.bsp` goes through `smak map-check --engine xash` and
`smak map-reach`.

## The compiled map against the sheet

The viewer and the checks see the sheet; what the export and VHLT made of it can differ, and small things are where
it shows. Three tools look at the compiled map itself, with the kit's own reading of it (`make/maps/space.mjs`: the
map's clip hulls, as the game moves a player; `check/maps/reach.mjs`: the walk test; `check/maps/scene3d.mjs`: the faces
`smak map-viewer` draws).

```
node packs/forge/compare.mjs goldsrc-test out/fg/adv_test.bsp            # FAULT and NOTE lines, PASS or FAIL (exit 1)
node packs/forge/serve.mjs goldsrc-test --bsp out/fg/adv_test.bsp --game <mod> --game <valve>   # the viewer, "Map" selector
node packs/forge/capture.mjs goldsrc-test --bsp out/fg/adv_test.bsp --game <mod> --game <valve> --dir out/fg
```

**`compare.mjs`** holds the plan against a `.bsp` (or the `.map`, before the compile). Every place the forge's walk
stands a GoldSrc player is sampled every 16 units; the map is asked whether a standing player fits there and where its
floor is. It says: a room **filled** or **missing** (solid where the sheet has floor), a floor **higher** or **lower**
than the sheet's, or **none**; each passable **door** walked across by a standing player (stepping up and dropping as one
does), with its width, height and sill in the map; every **entity** the export writes found at its place (missing,
moved), the player's figure, enemies, loot and lights at the sheet's places, a spot **in solid** or with no room for a
body; rooms and spots the walk test does **not reach** on foot from the places to start; and a **leak** (the void outside
the world open, or the compiler's `.pts` beside the `.bsp`). Within half a wall plus a body of a wall, and over a riser,
what differs is a NOTE: the forge stands a player at the box's edge, where the map's wall face is 8 units in, and its round
foot at a step's foot where a box body stands on its top. A door's sill or height off by a step or less is a NOTE too.
Under the export's own CLIP (a model's box, a window, a boulder's column) nothing is compared; a brush entity made only
of the trigger texture (in a `.bsp`: left no face, and not a wall, door or train) stops nothing, whatever its class, so a
mod's trigger box such as `func_ms_arena` is not taken as solid.

**Style targets.** `goldsrc.targets` (`{ "width": [200, 260], "corridor_width": [112, 160], "headroom": [128, 176],
"corridor_headroom": [128, 176], "sight": [600, 800], "corridors": [30, 100] }`, units; `corridors` the percent of the
floor under 176 wide) has compare measure the map as `smak map-measure` does (its walked floor: medians of width,
headroom and sight; a corridor is floor under 176 wide) and say each as a NOTE, and a WARN when out of its range. They
are never faults.

On `goldsrc-test` it passes with one note, the stair's risers. Two older notes were the forge's to fix: a straight
stair's treads ran from the walls' middles, so the first tread stood in the hall's doorway (sill 16, the doorway 96 high
where the sheet says 112): they now run between the walls' faces (`climb.inset`, half a wall unless told); and the walk
took each room's floor to the box's edge, 8 units past the wall's face each side: on a GoldSrc sheet it now stops where
a standing body touches the face.

**The viewer's "Map" selector** (with `serve.mjs --bsp`, or `?map=` in the address): `sheet`; `compiled`, the compiled
map's faces in the same scene and camera, with the game's textures and lightmaps under "Textures: painted" and their
mean colours shaded by slope under "flat" (Walk mode then walks the compiled faces; clip brushes are not drawn and do not
stop it); `both`, the compiled faces see-through over the sheet's; `differences`, compare.mjs's samples as squares on the
sheet's floor (red filled, orange higher, yellow lower, magenta no floor, blue not reached, grey the walls' band) and a red
box at each fault. Sky faces show in Walk mode only; ceilings follow "Roofs".

**Walk mode on a GoldSrc sheet** walks the GoldSrc player: the eye at 64, 32 wide, 72 tall, a step of 18, a jump of 45
(`viewer/walk.js` takes the body; `viewer.js` gives the profile's). A metric sheet walks the forge's own body as before.

**`capture.mjs --bsp`** (`capture-bsp.mjs`) writes, in `compiled/`: `whole_*`, `walk_start_*`, `storey_<n>_*` (each
storey's plan, cut 48 units over its floor) and `section_<n>_*` (a side section along each straight stretch of the main
path), each `_sheet` and `_compiled` in the same camera, and `pairs.png` with them side by side; `differences_iso`,
`differences_plan`; the kit's own `kit_storeys.png` and `kit_section_<n>.png` (`smak map-storeys`, `map-section`); and
`eye_<spot>.png` with `eyes.png`, `smak map-view` at a standing player's eye at each place to start, path room (from its
door), checkpoint, fight or arena centre (looking at the door the path comes in by) and boss (from its door and from its
spot). The viewer's API for such pictures: `map(mode)`, `mapInfo()`, `cut(y)`, `section([x, z], [x, z], y0, y1)`,
`ready()` (every shader compiled: a large place's first plan came out empty without it).

Tests: `node packs/forge/test/compare.mjs` (the export broken on purpose: a door walled, the loft lifted 24 units, a
monster taken out, a light moved, a monster in a wall; each said), and with `--vhlt <folder> --game <mod> --game <valve>`
the compiled map agreeing and a leak; `node packs/forge/test/viewer-bsp.mjs --vhlt ... --game ...` (the selector, the
GoldSrc body's eye, step and jump, and that body walking the compiled map up the stair into the loft).

## Engine limits measured (Xash3D FWGS, a The Specialists 3.0 build, 2026-12-06)

Two of them are **errors** of the export (`LIMITS` in `goldsrc.mjs`): a brush past ±8000 units, and 3000 entities or
more. Such a map fails, with the reason, and is not compiled.

| Limit | Measured |
|---|---|
| extent | VHLT refuses a brush past ±32767 (`hlcsg: outside world`); maps with rooms at ±8192, ±12288, ±16384 and ±32000 compiled and loaded on the dedicated server with no error, spots and checkpoints at ±31728 read. The kit's own test held ±8000 in the client and lost collision at ±12000 (`check/maps/budget.mjs`): keep the play inside ±8000 |
| one big room | a single hollow room 32768 wide stops hlbsp (`MAX_LEAF_FACES`); 16384 wide went past the lightmap blocks (allocblock 201 of 64) |
| entities | the mod's `max_edicts` is 4098; a map with 3500 `info_target` ran, 3800 and more crashed the server in a Metamod plugin at load: keep a map's entities well under 3000 (the kit's budget warns at 1500 static ones) |
| compile (VHLT's chart) | faces 65535 (world 32768), clipnodes 32767, leaves 32760 (world 8192), planes 32768, nodes 32767, marksurfaces 65535, models 512, entity text 2 MB, allocblock 64 |
| engine (FWGS `bspfile.h`, for statistics, not checked at load) | clipnodes 32767 in the BSP 30 format, entities 8192, models 2048, textures 2048, lighting 32 MB, visibility 16 MB; static entities 3096 |

## Tests

`node test/212-pack-forge.mjs` (in the kit's selftest): the forge, the units, the GoldSrc checks failed by seeded
faults, the export, the strike's entities and the limits. The pack's own: `node packs/forge/test/<name>.mjs`
(`forge`, `format`, `monastery`, `versions`, `retry`, `models`, `compare`, `outdoor-kit` (the texture fit, cliffs,
ground and its slope, boulders and the lane, the prop kit, the fill lights and moods, water, a model's clip and place,
the bin's `compare`; each with a case broken on purpose); the viewer's need the npm install: `viewer`,
`viewer-walk`, `viewer-versions`, `framings`, `edit`, `edit-version`, `surroundings`, `style`, `format-viewer`); each
ends in PASS or FAIL, `--seed-faults` where it has one.

## Third-party code

Installed by `npm install` in `packs/forge`, not kept in the kit: Babylon.js (`@babylonjs/core`, `@babylonjs/loaders`,
Apache-2.0), esbuild (MIT), Playwright (Apache-2.0). The viewer's bundle (`viewer/dist`) is made from them and not
kept either.
