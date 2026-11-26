# Kestrel over Salt Coast

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/yossapr/kestrel-coast/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/yossapr/kestrel-coast/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

A low-poly arcade flight game for the browser: an evening run down a golden coastline in the Kestrel K-7,
through eight rings from the airstrip, round the lighthouse, up the fjord and back onto runway 29 before the
light goes.

![Kestrel over Salt Coast](screenshots/1-cover.jpg)

## Play

Open `game/index.html` — it runs offline, with no network, no build step and no dependencies beyond the
three.js build vendored in `game/vendor/`. Any static file server works too:

```sh
node serve.ts            # http://127.0.0.1:8080 (--port 8097, --host 0.0.0.0 to change it)
```

The server adds the two things a reload needs — HEAD and a 304 on a matching ETag — and sends the MIME
types the game uses.

| key | action |
| --- | --- |
| `W` / `S` | pitch down / up |
| `A` / `D` | roll left / right |
| `Q` / `E` | rudder |
| `Shift` / `Ctrl` | throttle up / down |
| `Space` | airbrake |
| `C` | chase / cockpit camera |
| `P` | pause |
| `R` | restart |
| `M` | mute |

Thread all eight rings to finish; your time and best time are shown at the end. The flight model is arcade:
bank to turn, keep the speed up, and watch the terrain — the ridge behind the airstrip is real. Below 600 ft
the HUD blinks `PULL UP` with the height under it, so a low pass down the fjord is a choice and not a surprise.

## What is in the box

- `game/` — the whole game, plain ES modules and one HTML page. Nothing is fetched at runtime.
  - `src/world.js` — the island: heightfield terrain, ocean, sky, clouds, airstrip with runway 29,
    lighthouse, fjord village, wind turbines, boats, trees and the eight-ring course.
  - `src/aircraft.js` — the Kestrel K-7: flight model, control surfaces, gear, propeller and chase camera.
  - `src/hud.js` — the cockpit: airspeed and altitude tapes, heading, pitch ladder, engine gauges,
    the six-dial panel drawn in 2D, canopy frame and glareshield.
  - `src/audio.js` — engine, wind and ring chimes, synthesised with WebAudio; no audio files.
  - `src/noise.js` — the seeded value noise the terrain and coast are built from.
  - `src/shots.js` — the camera set-ups used for the screenshots.
- `screenshots/` — four captures of the game at 1600×900.
- `tools/capture.mjs` — the headless-browser capture script used to take them (DevTools protocol, no
  dependencies); `--quality`, `--wait` and `--port` tune it, and `EDGE_PATH` names the browser.
- `tools/playtest.mjs` — flies the game headless as a player would (start, controls, camera, pause,
  restart) and fails if the clock stops, the page throws, or a gentle climb ends in a crash;
  `--shot out.jpg` saves the frame it ends on, `--url` and `--port` point it at a server.
- `main.ts` — the make.fun entry wrapper: `node main.ts --out out` (or `MAKEFUN_OUTPUT_DIR=out`) copies
  `game/` and `screenshots/` there and writes `dossier.json`, then prints what it shipped.
- `serve.ts` — the tiny static server above.

## Screenshots

| | |
| --- | --- |
| ![Coast run](screenshots/1-cover.jpg) | ![Cockpit](screenshots/2-cockpit.jpg) |
| ![Fjord](screenshots/3-fjord.jpg) | ![Short final](screenshots/4-approach.jpg) |

`shots.json` lists them with the query each was taken with (`?shot=1` … `?shot=4`, read by `game/src/shots.js`),
so they can be retaken: start `serve.ts` and run `node tools/capture.mjs http://127.0.0.1:8080/?shot=1 screenshots/1-cover.jpg`.

## Build notes

Everything is generated at load time from a seeded noise field: no textures, no models, no external assets.
Terrain is a 200-segment flat-shaded heightfield with a carved fjord and a graded airstrip plateau; the ocean
is a single shader plane with a fog-matched horizon; clouds are instanced low-poly puffs. The renderer uses
ACES tone mapping with a warm low sun, exponential fog and a gradient sky, and the HUD is drawn on a second
canvas over the scene so it stays crisp at any resolution.

`game/vendor/three.module.min.js` is three.js r160 (MIT). Everything else is original.

## Licence

MIT — see [LICENSE](LICENSE).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>