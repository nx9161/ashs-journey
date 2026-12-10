# Kian: Trail Trainer

Open `kian-trail-trainer.bbmodel` as a Generic Model in [Blockbench](https://www.blockbench.net/). It has 26 editable parts and an embedded palette. The guest game uses baked four-direction sprites, not WebGL or a 3D model download.

After editing the geometry, run `node scripts/build-trail-trainer.mjs` and `node scripts/build.mjs`. Keep +Z forward, retain integer coordinates and axis-aligned cubes, and select a palette swatch for the south face of each part. Names beginning with “Left” and “Right” distinguish the leg and boot stride. The bike, surf, fishing and battle poses use their existing 2D artwork with the same trainer palette.

The classic battle UI uses the game's existing type chart. The displayed multipliers describe type matchup only, not predicted damage. No Pokémon service, key, asset download, or new runtime dependency is required.
