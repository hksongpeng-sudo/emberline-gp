[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/hksongpeng-sudo/emberline-gp/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/hksongpeng-sudo/emberline-gp/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

# EMBERLINE GP

An original top-down circuit racer for the [make.fun best racing game bounty](https://make.fun/bounty/best-racing-game-20261202-2000).

Six cars race three laps around Emberline Circuit, a volcanic ash track with a hairpin that punishes late braking, glowing ember cracks in the infield and red/white curbs on the corners. Brake early, carry speed through the esses, and keep the field close — the rivals rubber-band to stay in the fight for the whole race.

## Play

Open `game/index.html` in a desktop browser (Chrome). Keyboard + mouse, no network requests.

- Arrows / WASD — drive (up accelerates, down brakes and reverses)
- Space — handbrake for drifting through the hairpin
- Enter — start, R — restart, M — mute, click — start / restart
- `?demo=1` — attract mode: the player car drives itself
- `?laps=N` — race N laps instead of three

The HUD shows the lap counter, your position out of six, the race clock, a live speed readout in km/h with a speed bar, your last and best lap times, and a minimap. The race ends with a results screen: full standings and every lap time.

## How it is built

All art is hand-drawn on Canvas; all sound is synthesized with WebAudio. No copied assets, no libraries.

- `game/track.js` — the circuit: Catmull-Rom centreline, curvature, off-track tests, and the pre-rendered ash-and-ember paint layer
- `game/car.js` — car physics (grip, slide, drift), the five AI rivals with rubber-banding, and car painting
- `game/audio.js` — synthesized engine hum, skid noise, countdown beeps and the finish fanfare
- `game/render.js` — camera, HUD, menus, results screen and minimap
- `game/race.js` — the state machine, input, main loop, particles and skid marks
- `main.ts` (Node 22) copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with `buildDossier` from `vendor/makefun-game.ts`.
