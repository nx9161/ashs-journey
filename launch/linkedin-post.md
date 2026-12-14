I built a full creature-collecting RPG that runs in a browser tab, and it's free to play.

Kian's Journey: 64 towns across four regions, 432 maps, 493 original creatures, 36 gyms, an 11-arc story. Everything in it (code, art, creatures, story, music) is original to the project.

The part I care about as a data science grad student is how it's built and checked:
- Vanilla JavaScript, Canvas 2D and WebAudio. No game engine, no runtime dependencies.
- A fixed-timestep engine with a headless harness, so the same game logic runs under a test fleet of 70+ hard gates in CI: reachability of every map, warp landings, encounter tables, item sources, save migrations, size and performance budgets.
- Saves are versioned, validated and migrated, with backups and file export and import.
- The shipped bundle is one offline file under a 12 MB budget. I shrank it by 2.4 MB with lossless run-length packing of the sprite data, verified identical against the original.

What I learned: gates that fail loudly beat good intentions. Two of my own changes this month were caught by them (an art rule and a legibility floor) before they reached players.

Play it: https://nx9161.github.io/ashs-journey/
Code: https://github.com/nx9161/ashs-journey
