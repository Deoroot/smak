# packs/forge: a place from a sheet, checked, seen, and written as a GoldSrc map

An optional pack: a level forge that makes rooms, doors, stairs, shapes, props, enemies, loot and lights from a JSON
sheet, checks them (reach, path, walk with the player's body, stairs, doors, darkness...), draws them in a Babylon
viewer with the checks beside it, takes pictures headless, and writes the place as a Valve 220 `.map` for the kit's
compile and checks. A sheet with `"profile": "goldsrc"` is in GoldSrc units and held to a GoldSrc player.

The guide: `docs/FORGE.md` (commands, the sheet's keys in English, the GoldSrc profile, the export, the engine limits).

```
cd packs/forge && npm install
node bin.mjs check goldsrc-test
node bin.mjs capture goldsrc-test --dir out/fg
node bin.mjs map goldsrc-test -o out/fg/adv_test.map --game <mod folder> --game <valve folder> --compile
```

The forge, its checks and the export need no install; the viewer and the pictures need Babylon.js
(`@babylonjs/core`, `@babylonjs/loaders`, Apache-2.0), esbuild (MIT) and Playwright (Apache-2.0).
