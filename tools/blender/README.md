# Blender art pipeline (offline tool, nothing here ships in the game)

Blender is used offline to model and light assets. Only the finished pixel rows
go into the game, through the existing art pipeline. No Blender code, mesh or
texture is in the bundle.

## Run it (verified 2026-12-15, Linux, headless, no GPU)
```bash
python3 -m venv bpyenv
bpyenv/bin/pip install bpy pillow        # Blender 5.3.1 as a Python module, about 430 MB
bpyenv/bin/python tools/blender/render_lamp.py out.png
bpyenv/bin/python tools/blender/pixelize.py out.png lamp.json 16 16 7 tools/blender/palette-lamp.json
```
The Cycles CPU render of the lamp takes about one second at 256x256.

## Files
- `render_lamp.py`: an original lamp post built from primitives in code, sun plus warm point light, orthographic camera, transparent background.
- `pixelize.py`: premultiplied area downsample, hard alpha cut, then either median-cut to N colours or palette-locked (nearest colour in a fixed palette, `palette-*.json`).
- `palette-lamp.json`: the game's own lamp colours plus shades.

## Findings (measured by looking at the output, not assumed)
- At 16x16 the Blender lamp is worse than the existing hand-authored `tile-lamp`: the lantern glow shrinks to a few pixels and the pole becomes a thin line. The existing art was kept.
- Median-cut quantizing loses small bright accents (the gold lantern became grey). Palette-locking fixes colour but not silhouette.
- At 32x48 the same render looks good (`lamp32-preview.png`, 9 colours): gold glowing lantern, shaded pole, roof and finial. Measured by viewing the output, one asset only.
- So the technique is not for 16 px tiles. It is for larger assets (32 px props, 64 px battle sprites, cutscene panels) and for lighting data (normal and depth maps) the planned WebGL renderer can use.

## Rules for any asset made here
- Original models only, built from primitives or hand-modelled. No imported meshes, textures or reference images.
- $0: Blender and the bpy module are free (GPL tool, outputs are not covered by the GPL). Nothing from Blender is distributed in the game.
- Every asset gets a provenance line in `assets/sprites/PROVENANCE-blender.md`: scene script, date, palette file, tool versions.
- Final rows must pass `node scripts/art-gate.mjs` and `node scripts/budgets-check.mjs` (at most 16 colours per entry, within the bundle cap).

## Title keyart attempt (2026-12-15): not adopted

`render_title.py` builds a sunset landscape with a traveller and a companion from primitives.
Rendered at 512x384 it is acceptable. Downsampled to the game's 64x48 with a 16 colour limit
(`pixelize.py`), the figures dissolve into 2 to 3 pixel blobs and the sky loses its banding, so
the result is clearly worse than the hand-authored `title-keyart` already in the game.
Decision: the existing keyart stays. Blender renders only pay off for assets with room for
detail (32 px and up, battle sprites, cutscene panels), not for a 64x48 whole-scene image.
Also fixed here: `pixelize.py` crashed with more than 14 colours (letter pool too short).
