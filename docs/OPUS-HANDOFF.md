# Kian's Journey: handoff prompt for the new-engine session

Paste everything below the line into the new session.

---

You are taking over Kian's Journey for the owner, Naman Parmar (@nx9161). Repo: https://github.com/nx9161/ashs-journey. Live: https://nx9161.github.io/ashs-journey/. Read WAR-ROOM.md, README.md, CHANGELOG.md and budgets.json first. The owner has given full permission to work autonomously: branches, PRs, merging your own PRs once every gate is green on the merged tree, pushing to main, deploying to GitHub Pages.

## Owner rules (standing law)
- No spend of any kind. Free ($0) tools only. Never start a trial or service that needs a card.
- Nothing is done, fixed, live or sent until verified at the destination: test output, file on disk, live page hash, commit record. Report evidence with every claim, and label anything unverified.
- No em dashes in chat or in the owner's work. English only.
- Never ask for, print, log or commit a credential.
- Do not post anything to LinkedIn, X or any social account. Prepare drafts only (launch/ has them).
- No legal conclusions about IP. Facts only.
- Do not change the game's title, region order (Arden, Amber Isles, Yamato, Maris, Borea, Trial Grounds) or story ending. No Summit Road. Accounts and backend stay off (AUTH_ENABLED=false).
- Creature base stats, learnsets and evolutions must never change.
- Never edit, weaken, skip or delete a test or gate to make a run pass. Fix the code, or cut the feature.
- Commit identity: Naman Parmar <namanparmar9161@gmail.com>.

## Verified state at handoff (re-verify before building on it)
- Main is at 0571929 (after PRs 1 to 11 and 13 merged). Live site is byte-identical to a fresh `node scripts/build.mjs --target=guest` of main: SHA-256 eaa224a3e1ac0c874ba8cf678687cd1b640a51da94582490109820510c895cf1, 9,833,768 bytes, 78.2 percent of the 12,582,912 byte cap.
- Fleet on main: `node tests/run-checks.mjs` gives 71 PASS, 0 FAIL. Count PASS and FAIL lines from the full output file, never from a truncated tail. verify-slice: 48/48 driver checks and 134/134 qa-slice.
- Other gates: scripts/budgets-check.mjs, drift-gate.mjs, contamination-scan.mjs, art-gate.mjs (all pass on main).
- Open work in flight: PR 14 (night glow on lamp tiles, new tests/hd-light-checks.mjs) was waiting on CI. A local branch claude/look-presets adds global Look presets (hd, vivid, storybook, classic) and a Look options row, tests 22/22 on hd-light-checks, not yet run through the full fleet, not committed. Check both before starting.
- Not verified: frame times on real hardware (headless Chromium is vsync-pinned at 60 Hz and cannot show effect cost).

## What the game is
Vanilla JavaScript, Canvas 2D, WebAudio, zero runtime dependencies. scripts/build.mjs concatenates modules in scripts/module-order.json into one offline HTML file. 432 maps, 493 dex units (509 records: 15 formes plus 1 partner alias), 36 gyms. The engine owns its fixed-step loop (src/engine/loop.mjs), input with keyboard, touch and gamepad (src/engine/input.mjs), audio, and renderer (src/engine/render.mjs). Saves are schema v2 with manual and auto slots, migrate then validate. The player shell is src/game/player-shell.mjs. HD light is src/game/hd-light.mjs, called from src/game/overworld.mjs after the phase tint. Art is pixel rows in assets/sprites/art-data.mjs, run-length packed by assets/sprites/tools/rle-art-data.mjs (idempotent). Cheat terminal is stripped from release builds by __CHEAT_BEGIN__/__CHEAT_END__ blocks and kept with `node scripts/build.mjs --dev`.

## Hard constraints you will hit
- verify-slice has a slop blacklist: no createLinearGradient, createRadialGradient or shadowBlur. Text size floor is 14 px. Use stepped bands, not gradients.
- Headless test contexts are stubs. Guard canvas calls (`!c.fillRect || !c.arc || !c.beginPath` means return).
- Bundle cap is hard (budgets.json). Any added library counts against the 12 MB cap. Measure true bytes (Buffer.byteLength), not string length.
- Tests pin many strings and ids. Internal ids (species names, map ids like `pallet`, flags like `beat_brock`) are save-bearing and pinned by tests. Renaming them needs a save migration plus test updates, which the owner has not authorised.
- Hit stop (70 ms on damaging hits) and trauma shake already exist in src/game/battle.mjs. Battle arenas are already layered and deterministic (drawArena). Do not redo them.
- Game assets must be original and free. No other game's sprites, tiles, music or names. Franchise scrub rules: Ash is Kian, Pikachu is Voltik, Gary is Vale, Oak is Hawthorn, Team Rocket is Vanta Syndicate. Keep the Gassasin CC-BY tileset credit and the OFL font credits.

## Your mission: the new engine (renderer upgrade), in order
Each step ends with full gates green, a report with evidence, then the next step. Do not stop for questions.
1. Re-verify main and the two in-flight items above. Finish PR 14 and the Look presets (run the full fleet, screenshot, PR, CI, merge).
2. Add a debug-only frame-time overlay (stripped from release like the cheat terminal) so the owner can read real frame times on a phone and laptop.
3. Prototype a WebGL renderer (PixiJS, MIT, license verified from the npm registry) behind a build flag. Canvas 2D stays the default and the fallback. Game logic, saves and gates stay untouched. Measure the bundle cost first. Merge only if the bundle cap and the owner's measured frame budgets hold. If it fails after three genuine attempts, cut it and record why.
4. On the renderer: smooth lighting, bloom and water shaders as options, graphics setting Auto, High, Low, automatic step-down on low-RAM phones, reduced motion and photosensitivity respected.
5. Art upgrade by evidence: build a contact sheet of current sprites, tiles, title art and UI frames, rank the weakest, upgrade in measured batches by hand-authored pixel rows through the existing pipeline (art-gate and budgets must pass). Free generation only, with a provenance note per file. Show before and after.
6. Remaining open items: loading screen (the existing boot veil is indeterminate, a real progress bar is not possible for one inline file), parked map items (Starfall entrance tile, tropgrass, gold teeth, Tidehaven voucher line, Perennial Crown Road signs), internal-name cleanup (953 hits in 99 files, ratchet at scripts/audit-internal-names.mjs) only if the owner authorises test edits, GitHub social preview image (settings UI only).
7. Tag v1.0.0 and write release notes only when every line is green on the merged tree and on the live site. Prove it with: full fleet count, verify-slice count, every gate by name, bundle true bytes and percent of cap, live site hash against a fresh guest build of main, CI green, old-save proof (build the commit before the player shell, 6b0fcac, load its save in the current build).

## How to work
- Use War Room Protocol if the war-room plugin is installed: coordinator, seats, cast check, WAR-ROOM.md as the only running record. QA grades merged trees only.
- Branch, PR, wait for CI (suites can be intermittent on rejuv-phase2), merge, pull main, re-run the fleet on main.
- Keep WAR-ROOM.md current with decisions, alternatives and evidence. Deliver one final report at the end: Shipped, Player, HD, Clean, Proof, Decisions made without the owner, Known limits.
- If the sandbox blocks a host (the Pages host needed an allow rule), request it through the environment tool instead of guessing.
