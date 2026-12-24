# Krooven

**A 3D tactical first-person shooter that runs in your browser.** Five against five, solo against bots, on desktop, tablet or phone. No install, no account, no dedicated graphics card.

### ▶ [Play now](https://aharon-bensadoun.github.io/Krooven/)

[![The harbour town of Port-Salin seen from the rooftops](docs/images/rooftops.jpg)](https://aharon-bensadoun.github.io/Krooven/)

The map is **Port-Salin**, a Mediterranean harbour just after a storm. The *Corsaires* attack, the *Vigie* holds the port. Everything is drawn in a hand-painted cartoon style, lit by a low golden sun.

The in-game interface is in French. A small [glossary](#menu-glossary) is below.

## Screenshots

| | |
| --- | --- |
| ![First-person view, rifle firing in a sunny street](docs/images/first-person.jpg) | ![Aiming down the sight at an opponent](docs/images/aiming.jpg) |
| First person, mid-fight | Aiming down the sight |
| ![Three Corsaires holding a street corner](docs/images/firefight.jpg) | ![A smoke grenade opening in a street](docs/images/smoke.jpg) |
| Bots holding a corner together | A smoke grenade opening |
| ![The quay with its lighthouse and containers](docs/images/quay.jpg) | ![The covered market with sunbeams](docs/images/market-hall.jpg) |
| The quay | The covered market |
| ![A street facing the setting sun](docs/images/sunset-street.jpg) | ![A narrow alley leading to the sea](docs/images/alley.jpg) |
| Facing the sun | An alley down to the sea |

## How to play

### Keyboard and mouse

| Action | Control |
| --- | --- |
| Move | W A S D (Z Q S D on a French keyboard) |
| Look, fire | Mouse, left button |
| Aim down the sight | Hold the right button, you can fire at the same time |
| Jump | Space |
| Crouch | C or Ctrl |
| Walk silently | Shift |
| Reload | R |
| Throw smoke | G (one per life) |
| Scoreboard | Tab |
| Pause and settings | Esc |

Prefer C over Ctrl: in a browser, Ctrl + W closes the tab.

### Touch

![Touch controls on a phone](docs/images/touch.jpg)

- **Left thumb:** the stick appears wherever you put your finger. Push gently to walk silently.
- **Right thumb:** look and aim anywhere on the right side, even while holding the fire button.
- **Auto-fire:** the rifle fires by itself when the crosshair stays on an opponent. You can turn it off in the settings. A light aim assist slows your finger near a target.
- The game is played in landscape. If screen rotation is locked, the picture turns by itself: just turn the phone.

## Rules

**Continuous mode (*En continu*).** When you go down, you are back after 2.5 seconds, away from enemy eyes. The first team to 50 eliminations wins, or the leading team after ten minutes.

**Round mode (*Par manches*).** One life per round. Eliminate the other team to win the round. If the clock runs out (1 min 40), the Vigie wins it. Teams swap sides after six rounds, and the first to seven rounds takes the match.

**Gunplay**

- Standing still is accurate, crouching more so. Running and jumping are not.
- The recoil always follows the same pattern, so you can learn it and pull against it.
- One bullet to the head is enough. The chest takes three or four, depending on distance.
- Aiming down the sight zooms 1.6× and tightens the spread, but slows you down.

**Smoke.** The grenade bounces, then opens a cloud for 13 seconds that wraps around walls. Nobody sees through it, bots included. A bullet punches a hole you can look through for a moment.

**Bots.** They see, hear and remember. They react to footsteps and shots, hold angles, control their recoil and lose you in smoke. They play by the same rules and through the same controls as you do. There are four levels, from *Mousse* (beginner) to *Légende* (merciless).

### Menu glossary

| French | English |
| --- | --- |
| Partie / En continu / Par manches | Game mode / Continuous / Rounds |
| Votre camp : Corsaires / Vigie | Your side: attackers / defenders |
| Mousse / Matelot / Capitaine / Légende | Easy / Normal / Hard / Merciless |
| Jouer / Reprendre / Quitter la partie | Play / Resume / Leave the game |
| Souris / Champ de vision / Qualité | Mouse speed / Field of view / Quality |
| Plein écran / Images par seconde | Full screen / Frame rate counter |

## Performance

The goal was a smooth game on an ordinary laptop. Measured on 24 December 2026 in Chrome, at 1080p, on an Intel Iris Xe integrated chip (Core i7-1165G7):

| Situation | Frames per second |
| --- | --- |
| High quality, no frame cap | 62 |
| High quality, three smoke clouds open around the player | 63 |
| Automatic quality, 60 Hz screen | 59 |
| Emulated phone, processor slowed down four times | 38 to 50 |

The whole game is about **17 MB**. In automatic mode, it lowers the rendering resolution by itself when the machine struggles.

## How it works

| Part | Tool |
| --- | --- |
| Language and build | TypeScript, Vite |
| Rendering | Three.js on WebGL 2 |
| Collisions | Rapier 3D (WebAssembly) |
| Bot navigation | Recast (WebAssembly) |
| Tests | Vitest, and Playwright driving a real Chrome |

- **Simulation and display are separate.** The rules run 64 times per second, with no display code at all, and give the same result for the same seed. The same code could later run on a server for multiplayer.
- **The light is computed ahead of time.** Bounced light is stored per vertex in a 560 KB file. On top of it come a sun shadow map, contact darkening at the foot of walls, projected character shadows and sunbeams placed where light meets shade.
- **There is no audio file.** All 107 sounds are synthesised when the game loads: shots, ricochets, shell casings, near misses, footsteps on five kinds of ground, the sea, the gulls. Streets, quay and market hall each have their own echo.
- **The art was made locally.** Concept images were generated with open models in ComfyUI, turned into 3D with TRELLIS.2, then cleaned up, rigged and reduced in Blender with the scripts in `outils`. The buildings are generated by code.

The game was built with Claude Code, from requests written in plain French.

## Run it locally

You need [Node.js](https://nodejs.org) 24 and [pnpm](https://pnpm.io).

```sh
git clone https://github.com/Aharon-Bensadoun/Krooven.git
cd Krooven
pnpm install
pnpm dev
```

Then open http://localhost:5199. On Windows, you can also double-click `Jouer.cmd`.

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Runs the game with live reload |
| `pnpm build` | Checks the types and builds the final version into `dist` |
| `pnpm test` | Tests movement, shooting, rules, smoke, sounds, light and whole bot matches |
| `pnpm bake` | Recomputes the light. Needed whenever the map changes |
| `node scripts/enligne.mjs` | Builds the game and puts it online on GitHub Pages |

The scripts below need Google Chrome, and `pnpm dev` running unless noted otherwise.

| Script | What it does |
| --- | --- |
| `node scripts/play.mjs 45 vigie matelot` | Plays with simulated mouse and keyboard input, and takes screenshots |
| `node scripts/visee.mjs corsaires` | Checks aiming, zoom and respawn |
| `node scripts/tactile.mjs couche` | Plays with two fingers on an emulated phone (`couche`, `debout`, `petit`, `tablette`) |
| `node scripts/fumee.mjs` | Photographs the smoke, from throw to fade |
| `node scripts/bench.mjs` | Measures the frame rate on each graphics chip |
| `node scripts/cout.mjs` | Compares the cost of each part of the scenery |
| `sh scripts/vues.sh after` | Photographs nine fixed viewpoints, to compare before and after |
| `node scripts/sons.mjs`, then `python scripts/sons.py` | Writes every sound as a WAV file, then measures it and draws its spectrum (no server needed) |
| `node scripts/film.mjs` | Films the demo video frame by frame with the real engine |

### Project layout

| Folder | Content |
| --- | --- |
| `src/sim` | Game rules, movement, weapon, smoke and bots, with no display code |
| `src/world` | Scenery construction and light computation |
| `src/client` | Picture, sound, controls and interface |
| `public` | 3D models, painted textures and precomputed light |
| `outils` | Blender and ComfyUI scripts that produce the art |
| `scripts` | Automatic play, measurements, photos and filming |
| `tests` | Automated tests |

Code comments and the full plan, [PLAN.md](PLAN.md), are in French.

## Current limits

- One map and one weapon.
- No multiplayer yet. It is the next big step.
- Tested in Chrome. Firefox, Safari and iPhone have not been checked systematically.

## Credits

Krooven uses [Three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) (Apache 2.0), [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) (MIT) and the [Saira](https://fonts.google.com/specimen/Saira+Condensed) typefaces (SIL Open Font License). Their licences ship with the online version in [`licences.txt`](https://aharon-bensadoun.github.io/Krooven/licences.txt).

Krooven itself has no open-source licence yet.
