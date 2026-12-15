# Changelog

All notable changes to Kian's Journey. Dates are 2026.

## Unreleased (release hardening, December)

### Added
- Play page: Play gate, Menu panel with pause, mute, music volume, screenshot, fullscreen, sharp or smooth scaling, and save export and import as files for both save slots.
- HD light pass: warm grade, edge vignette, sky-lit top and shaded foreground, and a cave torch ring, applied to every map through its own flags. Options gain Graphics AUTO / HIGH / LOW and Lighting effects ON / OFF.
- Hard gates: `audit-save-slot-calls`, `audit-species-count`, `audit-internal-names` (ratchet), `audit-release-census`; `verify-slice` joins the hard gate list.

- Night lamp glow on lamp, lantern-post and cave-lantern tiles.
- Global Look presets (HD default, Vivid, Storybook, Classic) in Options.
- Frame-time readout: add `#fps` to the page address to show fps, average and worst frame time. Inert otherwise, no network.

### Changed
- Release builds no longer contain the debug Cheat Terminal. `node scripts/build.mjs --dev` keeps it for development.
- Sprite data is packed with lossless run-length coding: the guest bundle went from 12,209,479 to 9,832,035 bytes (78.1 percent of the 12 MB cap).
- The build log reports true bytes (it printed character counts before).

### Fixed
- `verify-slice` read the manual save slot after a default (autosave) call, crashing the headless playthrough.
- CI `suites` job resolves Chrome explicitly for the real-browser checks.

## Earlier work

64 towns, 432 maps, 493 original Kin, 36 gyms, an 11-arc story across Arden, the Amber Isles, Yamato, Maris, Borea and the Trial Grounds, touch and gamepad support, and offline play. See the git history.
