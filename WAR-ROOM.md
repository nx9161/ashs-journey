# WAR-ROOM.md: Kian's Journey release mission

Mission record. If it is not here, it did not happen. Facts only; no legal conclusions.

## Cast check (first entry)

| Domain | Seat | Status |
| --- | --- | --- |
| Coordination, merge queue, owner reporting | Coordinator | seated |
| Diff review | Lead Code Reviewer | seated (self-review pass per PR, plus Copilot bot where quota allowed) |
| Grading merged trees | QA Lead | seated (full fleet + gates + browser proof on the merged tree) |
| Engine, player shell | Game Architect | seated |
| HD-2D look | Art Director | seated |
| Frame budget, bundle size | Performance | seated |
| Saves, migrations | Save Systems | seated |
| Maps, warps, reachability | Level Design | seated (gates: reachability, warps, HM grants, encounter census) |
| IP facts, license hygiene | General Counsel | seated, facts only |
| Release, repo finish, launch kit | Release | seated |
| Audio | Audio | skipped: no audio change in this mission |
| Backend | Backend | skipped: accounts stay OFF, guest build only |

## Phase 0: state of the game (verified)

- main HEAD at start: 7ad88ce (PRs #1 to #3 merged). Fleet 69 PASS / 0 FAIL, bundle 12,209,479 B (97.0 percent of 12,582,912).
- PR #4 (internal-names ratchet) and PR #5 (sprite RLE) re-tested together on a merged tree: fleet 70 PASS / 0 FAIL, verify-slice 134/134, budgets/drift/contamination/art gates green, bundle 9,832,035 B (78.1 percent). Decision: merge both. Merged as b16f27b and 6b0fcac.
- Live site vs main: UNVERIFIED from this sandbox (the Pages host is blocked by the network policy). Method to close it: compare the served file's SHA-256 to a fresh build's.

## Phase 1: player

### Research (capped), licenses recorded

| Candidate | License | Verdict |
| --- | --- | --- |
| EmulatorJS | GPL-3.0 | Not allowed (GPL). Also cannot run this game: it needs a ROM image and a libretro core. |
| RetroArch web player / libretro | GPL-3.0 | Not allowed (GPL). Same technical blocker. |
| webrcade | not confirmed in this pass | Emulator host, same ROM blocker; not evaluated further. |
| game-shell (deathcap) | MIT | Fullscreen, pointer lock, timing wrapper only. Stale, adds a dependency for features the game already has (fullscreen, input). Not adopted. |
| HypeFrame (chr15m) | not confirmed | Screen/input scaffold for new games. Not adopted. |
| love.js | per project | Player for LOVE games only. Not applicable. |

### Compatibility verdict

A true emulator cannot run this game without porting it to a ROM or a new engine: Kian's Journey is a vanilla JavaScript Canvas 2D program, and emulator front ends load ROM images through native cores compiled to WebAssembly. A port is forbidden by the mission, so none was attempted. No permissive turnkey player provides save slots, file export and import, screenshots and display modes for a native canvas game.

### Decision (rule: simpler, faster on a phone, easier to verify)

No third-party player was adopted. The game has a zero runtime dependency law, and the only permissive candidates add code for features already present. Instead a thin adapter, `src/game/player-shell.mjs`, wraps the existing canvas: Play gate, Menu panel (pause, mute, music volume, screenshot, fullscreen, pixel-sharp or smooth scaling), save export and import as files for the manual and autosave slots (validated with the game's own migrate and validate pipeline), gamepad connect notices. Native gamepad polling, touch controls, and fullscreen (F) already existed in the engine.

Limits recorded: save slots are the game's two slots (manual, autosave), not arbitrary named slots; the Play gate sits on top of the existing legal splash.

### Evidence so far

- Playwright (Chromium) on dist/standalone.html: Play gate shown, gate dismissed on click, Menu panel opens, zero console errors at 1280x720 and 390x844.
- Frame time over 180 frames: avg 16.65 ms, p95 16.70 ms, max 16.80 ms at both sizes (title scene).

## Mistakes and countermeasures

- Reported 95.7 percent of cap, wrong: the build log printed string length, not bytes. Cause: `.length` on a UTF-16 string. Fix: log uses `Buffer.byteLength` (merged in #2). Countermeasure: always cross-check logged sizes with `ls -l`.
- Counted fleet PASS lines from a truncated tail (21 instead of 66). Countermeasure: count from the full output file.

## Phase 3a: release build without the cheat terminal

Decision (owner rule): cheat terminal stays in development builds and is removed from the public release by a build flag.

- Mechanism: `__CHEAT_BEGIN__` / `__CHEAT_END__` line markers in src (the two CHEAT TERMINAL NPCs in maps3.mjs; `cheatClaimItem`, `cheatClaimBadge`, `openCheatShop` and the `npc.cheat` branch in overworld-systems.mjs). `scripts/build.mjs` strips them from every shipped edition; `node scripts/build.mjs --dev` or `KIAN_DEV_BUILD=1` keeps them. The no-edition full source build used by the test suites keeps them.
- Gate: `scripts/audit-release-census.mjs` (hard gate). Release guest, release personal and committed dist carry 0 terminal markers; the dev build carries 25 (non-vacuity).
- Remaining "cheat" strings in the release bundle, listed honestly: `cheatDeliverMon` (5 hits) is the cap-safe story gift delivery used by story events and pinned by 5 test files, so it was not renamed; one `'cheat'` token in an NPC property list (inert); the English verb in one NPC line of dialogue. None is a player-reachable terminal.
- Drift gate: `stripAuthBlocks` (the build's own strip oracle) now also removes cheat blocks and cheat-mentioning comment lines, mirroring `transform()`. The gate script itself is unchanged; the proof "guest equals strip(full source build)" stays exact.
- Mistake: first run had verify-slice 133/134 and drift FAIL because the oracle did not mirror the comment-line strip. Cause: two strip implementations. Countermeasure: both now carry the same rule, and the gate caught it.

## Phase 2a: HD light pass (prototype, shipped as an engine system)

- `src/game/hd-light.mjs`, called from the overworld render after the phase tint and before weather. Every map inherits it through its own flags: outdoor day gets a faint warm grade, `indoor` maps a lamp-lit warmth, `dark` maps (14) a stepped cave torch ring around the player, all maps an edge vignette and a sky-lit top / shaded foreground in stepped bands.
- Settings: Options has Graphics AUTO / HIGH / LOW and Lighting effects ON / OFF (`state.settings.graphics`, optional, old saves need no migration; schema validation accepts both). Auto steps down to LOW on devices reporting 2 GB RAM or 2 cores. LOW and OFF draw nothing. Nothing animates, so Reduced Motion and photosensitivity are respected by construction.
- Decision log (rule: gates decide): first version used canvas gradients; verify-slice's slop blacklist (no gradient or glow APIs in src) failed it, and the test harness canvas stub crashed ten suites. The blacklist is an art rule, so the effect was rewritten as stepped pixel bands, and the pass was guarded against limited 2D contexts. No gate or test was edited.
- Evidence: Dawnwick, same frame before and after (shots in the scratchpad, to be copied into launch/): 189,451 of 263,168 pixels in the game view changed (max channel delta 65); left edge sample (47,38,32) to (33,22,24); center unchanged. Fleet 71 PASS / 0 FAIL.
- Frame time: 16.67 ms average at 1000x700 and 390x844 both before and after, but this is headless Chromium pinned to 60 Hz vsync, so it cannot show a cost smaller than the frame budget. A CPU-timed measurement on a real mid-range phone is NOT done.
- Not done in Phase 2: Y-sorted foreground occlusion beyond what the engine already has, lamp and window night glow, water sparkle, new particles, battle parallax and hit stop, UI restyle. Recorded as cut for this release, not as shipped.

## Phase 3b: repo finish and launch kit (PR #9, merged fd3c6e2)
- Added LICENSE (all rights reserved plus third-party credits), CHANGELOG.md, launch/ (LinkedIn draft, X draft, capture shot list, 12 screenshots), README screenshots section and the --dev build note.
- Nothing in launch/ was posted anywhere.
- Evidence: fleet 71 PASS, 0 FAIL on the merged tree (counted from the full output file), CI green on the PR branch.

## Phase 1b: old-save compatibility proof (verified)
Method: built the pre-player-shell commit 6b0fcac (guest, 9,832,035 bytes, no `ps-gate`), ran its own headless slice harness in a scratch copy (outside the repo) and dumped the save it wrote: manual slot, schema v2, map `gym`, 1 badge, party of 3 at level 22, money 1200. Loaded that exact JSON into the current main build (dist/standalone.html) through localStorage, chose Continue: Manual Save, then PLAY AS GUEST.
Result: the game opened in Flintridge Gym with the objective line and Dex 2/181, accepted movement, and showed map-name banners. 0 page errors, 0 console errors. The manual slot stayed byte-for-byte as written by the old build.
Notes: the title menu has no direct entry for the old autosave bug path; New Game with a save present warns "A save already exists" and does not overwrite. The Trainer ID Terminal stub still shows on Continue (documented F1 design, left alone because tests pin it).
Not proven: a save written by the live site's current build (sandbox cannot reach the Pages host); a Tidehaven-into-Maris late save.

## Decisions (no owner input)
1. No third-party player adopted. EmulatorJS and RetroArch are GPL-3.0 and need a ROM; the permissive options found do not fit a Canvas 2D game. The player shell is a thin in-repo adapter. Rule: license and simplest verifiable option.
2. v1.0.0 NOT tagged. The prompt allows a tag only when every line is green and these are not: internal names, full HD scope, live-site verification, loading progress, GitHub social preview.
3. Internal-names zero gate NOT built. 953 hits in 99 files are mostly save-bearing ids (species, map ids, flags) and are pinned by test files, and tests may not be edited. A rename needs a migration plus test updates, so it is cut and reported.
4. Parked items (Starfall entrance tile, tropgrass, gold teeth, Tidehaven voucher line, Perennial Crown Road signs) were not changed. Each needs map or tile context I could not verify here. The voucher text in `src/data/items.mjs` and `quests.mjs` reads consistently as written.
5. HD scope cut to the light pass (see Phase 2a). Battle parallax, hit stop, night glow, new particles and UI restyle are not built.

## Open items at the end of this run
- (closed 2026-12-15, see Live verification below) Live site vs main hash.
- Frame times: headless Chromium is vsync-pinned at 16.67 ms, so no real cost was measured.
- GitHub social preview image can only be set in the repo settings UI.
- Loading screen with a progress bar is not built.

## Phase 1c: permissive player survey (correction received after PR #6 had already merged)
A message relayed from another of the owner's chats asked for a candidate-by-candidate survey of permissive (MIT, BSD, Apache-2.0, zlib) HTML5 player shells and runtimes before merging PR #6, and adoption of the best fit unless every candidate cannot host this game. PR #6 (b5e795d) was already merged when that arrived, so this survey is retroactive. Licenses and dates below were read from the npm registry on 2026-12-14 (`registry.npmjs.org`, latest version metadata), not from the search summaries. The GitHub API refused repos not attached to this session, so repo-level facts for non-npm items come from search summaries and are marked as such.

What the game already owns (checked in `src/engine`): its own fixed-step loop (`loop.mjs`), its own input with keyboard, touch D-pad and gamepad polling (`input.mjs`, `navigator.getGamepads`), WebAudio (`audio.mjs`), a Canvas 2D renderer (`render.mjs`), and DOM UI. Anything that also owns loop, input or rendering duplicates or conflicts with it.

| Candidate | License (verified how) | Last publish | Class | Fits? | Reason |
|---|---|---|---|---|---|
| game-shell | MIT (npm) | 2015-10-12 | shell | No | Stale for 11 years. Takes over the frame loop and input events; the game has its own. Its fullscreen and pointer-lock wrappers are thin calls to browser APIs the adapter already uses. |
| micro-game-shell | ISC (npm) | 2022-10-12 | shell | No | ISC is permissive but not in the owner's list. Timing, pointer lock, fullscreen and resize only, all already covered. |
| js-gamepad-overlay | MIT (npm) | 2020-06-07 | touch overlay | No | The game already ships its own touch D-pad, A and B, wired into its edge-detected input. A second overlay would duplicate it and stale since 2020. |
| gameinputjs | MIT (npm) | 2026-11-03 | gamepad input | No | Maintained, but `input.mjs` already polls the Gamepad API and maps pads. Adds weight, no missing feature. |
| gamepadzilla | AGPL-3.0-or-later (npm) | 2025-01-02 | touch overlay | Excluded | AGPL is barred. |
| melonJS | MIT (npm) | 2026-12-13 | engine | No | A game built to its API. Hosting this game means replacing its loop, renderer, input, scenes and audio, which is a rewrite. Forbidden by the mission. |
| Phaser | MIT (npm) | 2026-12-10 | engine | No | Same reason. |
| PixiJS | MIT (npm) | 2026-11-11 | renderer | No | Same reason, and a renderer swap. |
| Excalibur | BSD-2-Clause (npm) | 2026-11-13 | engine | No | Same reason. |
| LittleJS | MIT (npm) | 2026-12-03 | engine | No | Same reason. |
| PlayCanvas | MIT (npm) | 2026-12-09 | engine | No | 3D-first engine, same reason. |
| HTMLGameKit | MIT (npm) | 2026-10-16 | declarative game kit | No | Builds games from its own web components. Not a host for an existing game. |
| love.js | MIT front end (search summary, unverified) | n/a | runtime | No | Runs LOVE (Lua) games. Cannot run a JavaScript game. |
| Godot HTML5 shell, Emscripten shells | per their projects, not checked | n/a | export shells | No | Shells for Godot or C/C++ exports. Not applicable. |
| EmulatorJS, RetroArch web | GPL-3.0 (known, not re-read this session) | n/a | emulator front ends | Excluded | GPL is barred, and they run ROM images. |

Not read this session: Ruffle (Flash emulator, known to run SWF only), webrcade (emulator front end). Both are for formats this game does not use.

Verdict: no permissive candidate can host this game as content. The engines and renderers would need the game rewritten, and the shells, overlays and input libraries cover only what the game already implements. Keeping the thin in-repo adapter (`src/game/player-shell.mjs`) is the decision under the correction's own condition. The checkable inputs are the table above and the game's `src/engine/input.mjs` and `loop.mjs`.
Limit: this is a survey of the candidates I could name and check in one session, not a proof that no suitable player exists anywhere.

## Live verification (2026-12-15, verified)
The owner's environment allowed `nx9161.github.io` on this date. Method: `curl` the live page, SHA-256 it, then build main at d399827 with `node scripts/build.mjs --target=guest` (the target `pages.yml` uses) and SHA-256 `dist/standalone.html`.
Result: both are 9,833,768 bytes with SHA-256 eaa224a3e1ac0c874ba8cf678687cd1b640a51da94582490109820510c895cf1, HTTP 200. The live site is byte-identical to a fresh guest build of main, which includes the player shell, the light pass, the no-cheat release build and the sprite packing. That is 78.2% of the 12,582,912 byte cap. GitHub CI on main: deploy, build, build-verify, suites, audits, track-b and triage all success.
Still unverified: frame times on real hardware, and a scripted playthrough against the live URL.
