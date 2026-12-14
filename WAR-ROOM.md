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
