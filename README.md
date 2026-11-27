# Before Dawn

A short 3D story game about a soldier whose combat visor tells him who the enemy is, until it starts to glitch. Built for the web first (desktop and phone browsers, landscape), then Android and iOS.

This repo holds **Milestone 1: Foundation** from the design doc: a playable greybox of the Act 1 Rail Yard with movement, camera, controls, checkpoints, saving and the story state the rest of the game builds on.

## Run it

Needs [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

Open the address it prints. To try it on your phone, connect to the same Wi-Fi and open the "Network" address it shows.

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server with hot reload |
| `npm test` | Unit tests for state, saving, collision and checkpoints |
| `npm run build` | Typecheck and build to `dist/` (upload this folder to itch.io) |
| `npm run preview` | Serve the built `dist/` locally |

Add `?touch=1` to the URL to force the phone controls on a desktop, or `?touch=0` to turn them off.

## Controls

| Action | Keyboard and mouse | Touch |
| --- | --- | --- |
| Move | WASD or arrows | Left thumb anywhere on the left side (joystick appears) |
| Run | Shift | Push the joystick all the way |
| Look | Mouse (click the game to capture it) | Drag on the right side |
| Aim | Hold right mouse | AIM button (toggles) |
| Fire | Left mouse | FIRE button |
| Crouch / cover | C | CROUCH button; crouch next to a crate to be "in cover" |
| Use | E | USE button (wired up, does nothing yet) |
| Pause | Esc or P | Top-right II button |
| Debug panel | ` (backquote) | DEV button |

## What's in the Foundation

- **Third-person controller** (`src/engine/player.ts`): walk, run, crouch, aim, smooth acceleration, turns to face movement or the aim direction. The soldier is a placeholder made of boxes, with Vigil's red visor lens.
- **Over-the-shoulder camera** (`src/engine/camera.ts`): zooms in to aim, pulls in when a wall is behind you, never clips under the ground.
- **Input** (`src/engine/input.ts`): one set of actions for keyboard/mouse and touch, including a floating joystick and buttons sized for thumbs.
- **Collision and cover** (`src/engine/collision.ts`): circle-vs-box collision that's cheap on phones, plus "in cover" detection.
- **Story state** (`src/game/state.ts`): Doubt 0–100 with the four visor stages from the design doc (clean, flicker, fracture, broken), Trust for Lena and Theo, story flags and the current checkpoint.
- **Saving** (`src/game/save.ts`): versioned saves in the browser's local storage. Bad or missing saves fall back to defaults, and the game keeps working if storage is blocked.
- **Checkpoints** (`src/game/checkpoints.ts`): three in the Rail Yard. Reaching one saves; reloading the page puts you back there.
- **Rail Yard greybox** (`src/world/railYard.ts`): night, fog and rain, tracks and wagons, the grain-sack "weapons cache" wagon, crates and barriers for cover, the shed, and five practice targets outlined in red the way Vigil draws enemies.
- **HUD and debug panel** (`src/ui/hud.ts`): crosshair, Vigil status, checkpoint toasts, start/pause screen, and a debug panel to change Doubt and Trust, respawn or reset the save. In the browser console, `beforeDawn.state.setDoubt(60)` works too.

Graphics scale down on touch devices: no shadows, less rain, lower resolution.

## Publish it

**GitHub Pages:** in the repo's Settings → Pages, set Source to **GitHub Actions**. Every push to `main` then runs the tests, builds, and publishes the game at `https://<your-user>.github.io/<repo>/`.

**itch.io:** run `npm run build`, zip the contents of `dist/`, and upload it as an HTML game.

## Next: Milestone 2, the visor

The Doubt value and the four stages already exist; the visor milestone makes them visible: red outlines on tagged characters, the flicker that shows the true image, crack overlays, and Vigil's voice lines. See the design doc's build plan.

## Working on it with ohmygame

ohmygame can import an existing folder. Open this repo as a project, add the design doc, and ask the agent for one feature at a time.
