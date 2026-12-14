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
