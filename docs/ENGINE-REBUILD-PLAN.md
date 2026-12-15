# Kian's Journey: engine upgrade plan, end to end

Status: proposal for the owner's decision. Nothing in this plan has been built except where marked "done". Numbers marked "measured" were read from the repo on 2026-12-15. Numbers marked "estimate" are my judgment and are not verified.

## 1. Goal and definition of done

Goal: the game looks and runs like a modern HD-2D release (smooth lighting, depth, atmosphere, crisp pixel characters) on desktop and on a mid-range phone, with no regression in the game itself.

Done means all of these are true on the merged tree and on the live site:
- Full gate fleet green (71 gates today, 72 with the new light suite), verify-slice 48/48 and 134/134.
- Old saves still load and play (proof method in section 8).
- Bundle under the 12,582,912 byte cap in budgets.json, measured in true bytes.
- Frame times read on real hardware at 60 fps on the owner's laptop and phone (not headless).
- Canvas 2D fallback still works for devices without WebGL.
- Live site hash matches a fresh guest build of main.

## 2. What exists (measured)

- Engine: 10 modules, 11,650 lines, 632 KB of source in `src/engine`. Game: 34 modules, 24,514 lines, 1.33 MB in `src/game`. Data: 38 files, 50,232 lines, 2.56 MB. Saves: 2 files, 834 lines.
- Bundle today: 9,833,768 bytes (78.2 percent of the cap). `assets/sprites/art-data.mjs` is 5,170,116 bytes of that.
- The renderer is `src/engine/render.mjs` (363 lines). Direct canvas draw calls are concentrated in a few files: render.mjs 32, evolution.mjs 26, battle.mjs 15, hd-light.mjs 14, overworld.mjs 10, weather.mjs 8, art.mjs 4, the rest 3 or fewer. About 110 sites in total, so a rendering seam is realistic.
- Done already (merged): player shell with fullscreen, mute, screenshot, save export and import; HD light pass (grade, vignette, cave torch); night lamp glow; release build without the cheat terminal; sprite packing. In review: PR 15, global Look presets.
- Already in the game, do not rebuild: 70 ms hit stop and trauma shake, layered deterministic battle arenas, weather particles with caps.

## 3. The options, honestly compared

| | A. WebGL renderer behind a flag, game untouched | B. Port the whole game onto an engine (Phaser, melonJS) | C. Own small WebGL renderer, no library | D. Stay on Canvas 2D, add post-process passes |
|---|---|---|---|---|
| Visual ceiling | High: real lighting, bloom, water shader | High | High | Medium: blend-mode tricks only |
| Risk to the 71 gates and saves | Low: logic untouched | Very high: loop, input, audio, scenes all replaced | Low | Lowest |
| Bundle cost | Library size (estimate, must be measured first) | Library plus rewrite | Small (my own code) | None |
| Work (estimate) | Weeks | Months | Weeks to months | Days |
| Failure mode | Falls back to Canvas 2D | Stuck half-ported | Bugs in my GL code, no library to lean on | Hits the visual ceiling |

Recommendation: A, with the seam designed so C can replace the library later if the bundle cost is too high. B only if A fails its kill criteria in section 7, because B restarts everything the gates protect. D is already partly shipped (Look presets, light pass) and stays as the fallback look.

## 4. Architecture for option A

1. Draw-command seam. Introduce one interface (`rr`: fillRect, blit sprite, blit character, text, circle, set blend, begin, end) that today's Canvas 2D code implements. Move the ~110 direct ctx call sites behind it. This step changes no pixels. It is provable with golden screenshots (section 8).
2. WebGL backend. A second implementation of the same interface that batches sprites into GPU draws. Pixel-art settings: nearest-neighbour sampling, integer scale, no filtering on sprites.
3. Light buffer. The lighting pass renders lamps, windows and the torch into a light map, then multiplies it over the scene. Quality tiers: High (smooth), Low (off), Auto (step down on low RAM or slow frames).
4. Shader effects as options: bloom, water shimmer, depth of field in battle. Each is a toggle in Options, persisted in `settings.graphics` (old saves need no migration, as today).
5. Selection: build flag picks default backend, runtime falls back to Canvas 2D when WebGL fails to initialise or a frame-time guard trips. Reduced motion and photosensitivity settings gate every animated effect.
6. Library: PixiJS (MIT, verified from npm). Decision gate before adopting it: measure its minified size inside the real bundle. If it threatens the cap, write backend C instead.

## 5. Phases, with exit criteria

Each phase ends with full gates green on the merged tree, a PR, CI green, and a short evidence report. A phase that cannot go green after three genuine fix attempts is cut, not forced.

- Phase E0, measure (small). Frame-time overlay stripped from release. Owner reads real numbers on laptop and phone. Exit: baseline frame times recorded in WAR-ROOM.md.
- Phase E1, seam (medium). Move direct ctx calls behind `rr`. Exit: golden screenshot parity, zero changed pixels on a set of at least 12 reference views, fleet green.
- Phase E2, WebGL backend, parity mode (large). Backend draws exactly what Canvas does. Exit: parity within an agreed pixel tolerance on the reference views, frame times at or better than Canvas on the owner's devices, bundle under cap.
- Phase E3, lighting (medium). Light map for lamps, windows, torch, time of day. Exit: before and after screenshots on Dawnwick, Route 1, a cave, an interior, and one night scene; tests pin the light rules.
- Phase E4, effects (medium). Bloom, water shimmer, particles, battle depth, all behind toggles and Auto step-down. Exit: owner-measured frame budgets hold on the phone with effects on High.
- Phase E5, art upgrade (large, parallel to E3 and E4). Contact sheet audit, then hand-authored pixel art in batches through the existing pipeline (art-gate and budgets pass), most-seen assets first. Exit per batch: before and after, bundle bytes, art-gate result.
- Phase E6, finish. Loading screen, parked map items, release notes, launch kit refresh. Internal-name cleanup only if the owner authorises test edits.
- Phase E7, ship. Merge, deploy, live hash check, old-save proof, tag v1.0.0 only if every line of section 1 is green.

## 6. Art plan (the other half of "everything")

- Free and original only. No other game's assets, names or reference images. Free generation tools only, with a provenance note per file.
- Hand-authored pixel rows through `assets/sprites/` and `rle-art-data.mjs`, so art-gate and the sprite budget keep working.
- Order: title art and UI frames, Dawnwick and Route 1 tiles, then the creatures players see first, then towns by traffic.
- Measured limits: 4,907 art entries exist, so this is batches over time, not one pass.

## 7. Kill criteria (stop and cut, record the reason)

- WebGL bundle cost pushes the guest bundle past 90 percent of the cap and backend C is not smaller: cut the library, keep the seam and Canvas 2D.
- Parity cannot be reached within tolerance after three genuine attempts: ship the seam only.
- Phone frame times on High miss 60 fps with the owner's device after tuning: ship High as laptop-only and Auto defaults the phone to the Canvas look.
- Any change that breaks old-save loading: reverted, not debated.

## 8. Test and proof strategy

- Golden screenshots: a fixed list of views (title, Dawnwick day and night, Route 1, cave, interior, three battles, menus) captured on the Canvas backend and compared per phase.
- All existing gates run on every merged tree. Never edit, weaken or skip a gate.
- Old-save proof: build commit 6b0fcac (before the player shell), write a save, load it in the new build, continue, check no errors.
- Live proof: fresh `node scripts/build.mjs --target=guest` of main hashed against the live page.
- Headless Chromium is vsync-pinned, so performance claims come only from the owner's real devices.

## 9. Owner decisions (answered 2026-12-15)

1. Scope: full port to an engine (option B). Library: PixiJS if it fits the bundle. Priority: lighting and effects first. Test edits for internal names: no.
2. Conflict I found and how I resolve it. Option B as written replaces the loop, input, audio and scene layers, but 71 suites import and pin those modules, and the owner's rule forbids editing tests. Both cannot hold. Ruling (recorded as a decision under the owner's decision rules): do the port as a staged replacement. Each engine layer (renderer first, then loop and input, then audio) is replaced behind the same module interface the tests already call, one layer per PR, with the old implementation kept until the new one passes every gate. PixiJS is a renderer, not a full engine, so it covers the first layer only; if a later layer cannot keep the interface, that layer stays as is and the reason is recorded.
3. First build order is therefore E0 (frame-time overlay), E1 (seam behind `rr`), E2 (PixiJS backend in parity mode), E3 (lighting), E4 (effects). The art upgrade runs in parallel batches.
4. Still open, defaults applied until the owner says otherwise: bundle up to 90 percent of the cap, devices to be named for frame-time measurement, v1.0.0 only after every line in section 1 is green.

## 10. Original open decisions (for the record)

1. Scope: option A (renderer behind a flag), or B (full port onto an engine)?
2. Library: PixiJS if it fits the bundle, or my own small WebGL backend from the start?
3. Priority: lighting and effects first, or the art upgrade first?
4. Devices: which phone and laptop will you measure frame times on, and what is the minimum phone I must support?
5. Test edits: may I edit pinned tests for the internal-name cleanup (953 hits), or leave the internal layer as it is?
6. Bundle: is it acceptable to use up to 90 percent of the 12 MB cap, or do you want to keep more headroom?
7. Release: tag v1.0.0 after E4, or only after the art upgrade?
