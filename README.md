# Before Dawn

A short first-person story game about a soldier whose combat visor tells him who the enemy is. Through Vigil, the AI in his helmet, the people of Vessa are monsters and their words are threats, until he is cut off inside their post, the uplink fails, and the monsters turn out to be the people keeping him alive. About 40 minutes, three endings. Built for the web first (desktop and phone browsers, landscape), then Android and iOS.

Where it's going: [docs/DIRECTION.md](docs/DIRECTION.md).

The whole story from the design doc is playable: the prologue, Acts 1–4, the Act 3 memory replay, the radio tower, the rooftop finale and all three endings. Art and sound are placeholders made in code, ready to be swapped for real models and recordings.

## Run it

Needs [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

Open the address it prints. To try it on your phone, connect to the same Wi-Fi and open the "Network" address.

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server with hot reload (the DEV debug panel is on) |
| `npm test` | Unit tests: story state, saves, ending rules, collision, settings |
| `npm run build` | Typecheck and build to `dist/` (upload this folder to itch.io) |
| `npm run preview` | Serve the built `dist/` locally |

URL options: `?debug=1` shows the DEV panel in a built game (jump to any chapter, change Doubt and Trust, restart a step). `?touch=1` / `?touch=0` forces phone controls on or off.

## Controls

| Action | Keyboard and mouse | Touch |
| --- | --- | --- |
| Move | WASD or arrows | Left thumb anywhere on the left side |
| Run | Shift | Push the joystick all the way |
| Look | Mouse (click the game to capture it) | Drag on the right side |
| Aim down the sights / fire (Act 1) | Hold right mouse / left mouse | AIM (toggle) / FIRE |
| Crouch, take cover | C | CROUCH |
| Use, inspect | E | USE |
| Resist Vigil | Hold E on a redacted document | Hold the red bar |
| Quick-time events | Space | Tap or hold the big button |
| Choices | 1, 2, 3 or click | Tap a card |
| Pause | Esc or P | Top-right II button |

Settings: Story or Soldier difficulty, auto-complete quick-time events, large subtitles, look sensitivity, invert look, graphics quality and volume.

## The story, chapter by chapter (spoilers)

| Chapter | Where | What happens |
| --- | --- | --- |
| Prologue — Boot | Inside the helmet | The helmet seals and Vigil switches on for the first time: its start-up log, Aren's biometrics and file, "motivational context" played on the glass (Daniel's funeral, Ostra burning, what the Vessans "are", the poster he enlisted under), then the glass clears and it shows him three Vessans as monsters. Hold Space (or the Skip button) to skip |
| Act 1 — The Believer | Rail Yard | Cover combat against Vigil's monsters, their "translated" threats, the grain "weapons cache", the shot at the shed |
| Act 2 — Cut Off | Dunmar village | Stealth past monster patrols, the woman at the well, a Concord shell lands early: Aren wakes inside the "insurgent post" with no uplink, and the monster who comes for him is Lena, a medic. The filter fails; the patients, the boy, the letters. Theo's relay brings the monsters back. **Choice A** (Lena) and **Choice B** (obey / stall / evacuate) |
| Act 3 — The Truth | Kestrel archive | Get in (Lena's code or a stolen keycard), the referendum, mines and Operation Mirror files, the rewind |
| Rewind | Rail Yard, no filter | The same yard as it really was, with the real words. The boy had a radio |
| Act 3, continued | Archive | Daniel's file, taking off the helmet, escaping the alarm |
| Act 4 — Atonement | Kestrel base | Time for two of three: free the prisoners, jam the guns, or leave for the tower |
| The Tower | Dunmar radio tower | Old Pell: Lena vouches, or Aren must convince him (2 of 3 right answers) |
| Finale | The roof at dawn | Dace arrives. Theo decides how it ends |

**Endings** (rules in `src/game/rules.ts`, tested in `tests/rules.test.ts`):

- **Clear Dawn**: the broadcast goes out and Theo stands with Aren (Trust high, or medium and the prisoners freed).
- **Last Signal**: the broadcast goes out but Theo sides with Dace.
- **Deserter**: no broadcast (both Kestrel objectives done before dawn, or Pell refuses).

The epilogue also reflects the guns (Dunmar shelled or spared), the prisoners, Lena and the evacuation.

## How it's built

```
src/
  core/       engine (loop, chapters, saving), director (story-scripting API), actors, visor
  engine/     input, player, camera, collision and line of sight, synthesized audio
  game/       story state, save files, settings, ending rules
  world/      the five locations; a shared kit (walls, lamps, beds), modular houses, set pieces
              (wagons, lorry, field guns, sandbags, masts) and the environment-model library
  story/      the script: one file per act, the cast, and the epilogue
  render/     post-processing (bloom, colour grade, FXAA), sky, procedural surface textures
  ui/         HUD, subtitles, choices, quick-time events, evidence cards, keypad, menus
public/models/  characters, animations, gear and environment models (generated, see below)
public/textures/ photo-scanned surfaces and sky panoramas (generated, see below)
scripts/        build scripts that turn the downloaded asset packs into those files
propsheet.html  dev page (npm run dev, then /propsheet.html): every environment model in a grid
```

**Writing story.** Each chapter is a list of steps (checkpoints). A step is an async function that reads top to bottom like a script:

```ts
await d.say("Theo", "Someone at the well. Get down.");
const pick = await d.choice("A medic is hiding a sick child.", [{ label: "Hide her" }, { label: "Report her" }]);
await d.interact({ ...d.point("letters"), prompt: "Read the letters" });
await d.inspect({ title: "Letters", body: ["…"] }, { doubt: 6 });
```

If the player is spotted or killed, the step restarts from its checkpoint with the story state rewound. `d.checkpoint()` saves progress part-way through a step.

**First person.** The camera sits at Aren's eyes (`src/engine/fpcamera.ts`): head bob, a jolt when hit, and scripted moments turn the view toward what matters instead of cutting away. What you see of yourself is a second copy of Aren's body held in the rifle-aim pose with the head hidden, fixed to the camera (`src/engine/viewmodel.ts`): it sways, bobs, kicks on each shot, tucks when you walk into a wall, and slides from the hip to the sights when you aim.

**The visor.** Doubt (0–100) sets the stage: clean, flicker (people show through for a split second), fracture (cracks, mismatched labels), broken (the helmet is off: full colour, no HUD frame). Through the visor, anyone Vigil tags hostile is drawn as a monster by a shader on their own materials (`monsterize` in `src/core/people.ts`): charred skin, crawling ember cracks, a burning rim, a ragged outline, a hunched and stretched body, red eyes, and twitches. Because it is a 0–1 amount, the real face can bleed through. **Uplink** (0–1, `d.uplink()`) is the network the filter runs on: as it drops, the monsters stutter, labels turn to static, and Vigil's translation of Vessan speech (`d.vessan(speaker, threat, real)`) breaks up into what was really said. Vigil redacts evidence until the player holds Use to resist, which raises Doubt further.

**Characters.** The cast is four Mixamo bodies (a gas-masked soldier, a man and two women) in `public/models/people.glb`, animated by Mixamo clips from `moves.glb` (`src/core/people.ts`). Each role picks a body, its clothes are re-dyed in a shader (folds and seams kept from the texture), and the rifle, radio, lantern, bucket and clipboard from `gear.glb` are attached to the hands, slung on the back while walking unarmed. The rifle is lined up from where both hands sit in the "Rifle Idle" pose, so it stays in the grip. Clips recorded on one Mixamo skeleton are re-expressed for the others' rest pose when first used. Without `people.glb` the game uses the Quaternius cast (`characters.glb`, `animations.glb`, `src/core/models.ts`), and without either, box figures.

To rebuild the model files, download *Universal Base Characters* and *Universal Animation Library* (Standard) from [quaternius.com](https://quaternius.com), unzip them, and run:

```
node scripts/build-models.mjs "<path>/Universal Base Characters[Standard]" "<path>/UAL1_Standard.glb"
```

It merges the bodies and hairs, keeps the 15 animations the game uses, shrinks textures to 512px WebP and compresses the meshes (about 3.5 MB in total).

**Environments.** Houses are assembled in code from the Medieval Village MegaKit's 2 m wall pieces, windows, doors, gables and tiled roofs (`src/world/houses.ts`): `kit.house(x, z, w, d, ...)` snaps to the grid and picks storeys, windows, shutters and ivy from the position, so a house always looks the same. Trees, rocks, grass, carts, barrels, tents and furniture come from the nature, survival, village and interior packs (`kit.place`, `kit.scatter`, `kit.forest`). Every copy of a model is drawn as one instanced mesh, scenery past the map edge uses simplified trees with no shadows, and the flat-coloured models carry their colours in the vertices so each one draws in a single call. Wagons, the lorry, field guns, sandbag walls, perimeter walls and lattice masts are built from simple shapes (`src/world/structures.ts`). Without `environment.glb` the worlds fall back to plain boxes.

To rebuild `environment.glb` (about 2.5 MB), get the glTF Medieval Village MegaKit (for example from [J-Ponzo/gltf-medieval-village-megakit](https://github.com/J-Ponzo/gltf-medieval-village-megakit)) and the other packs as GLB (laid out as in [trebeljahr/quaternius-showcase](https://github.com/trebeljahr/quaternius-showcase), `public/glb`), then run:

```
node scripts/build-env.mjs "<MegaKit>/glTF" "<showcase>/public/glb"
```

The list of models and their sizes in metres is at the top of the script.

**Lighting and effects.** After the scene renders, an atmosphere pass (`src/render/atmosphere.ts`) reads the depth buffer and adds three things: ground mist (height fog integrated along each view ray, broken up by drifting noise), lamp halos (the light each nearby lamp scatters along the visible part of the ray, which has an exact formula, so halos stop at walls) and sun shafts at dawn. Each world sets its mist in `environment()` (kit.ts), and every `kit.lamp`, ceiling light, alarm and fire adds a halo. Reflections and ambient light come from the world's own sky, rendered into the reflection map, so wet ground reflects the night. Smoke, flames, embers and rain splashes are GPU particles (`src/render/particles.ts`): positions are worked out in the shader from time and a seed, so they cost no CPU time; use `kit.smoke()`, `kit.fire()` or `world.fire()` from the story. Settings → Brightness scales the exposure for dark screens.

**Quality.** Settings → Quality: "auto" uses the low tier (no shadows, no bloom, lighter scenery) on touch devices, and also switches to it if the frame rate stays under 24 fps for five seconds.

**Saving.** Progress saves automatically in the browser at every checkpoint. Settings, unlocked chapters and endings seen are kept separately.

## Publish it

**GitHub Pages:** in the repo's Settings → Pages, set Source to **GitHub Actions**. Every push to `main` then runs the tests, builds, and publishes the game at `https://<your-user>.github.io/<repo>/`.

**itch.io:** run `npm run build`, zip the contents of `dist/`, and upload it as an HTML game.

## Known limits and next steps

- **Synthesized sound.** Swap `Sfx` (src/engine/audio.ts) for recorded audio; ohmygame can generate it.
- **Some interiors are still plain rooms.** The hospital, bunker, cells and radio room have furniture but box walls; the guard hut and stair huts are simplest.
- **First-person pass in progress** (see docs/DIRECTION.md): the Concord carbine is a stylised stand-in until a realistic near-future rifle is sourced, and objectives still show after the helmet comes off.
- **Helmets and packs are basic shapes.** The rifle, radio, lantern and bucket are real models; the soldiers' helmets come with the Mixamo body. A CC0 or CC-BY helmet would let other roles wear one.
- **No voice acting.** All dialogue is subtitles.
- **Not yet tested on real phones.** It was tested in a phone-sized touch browser; check performance on a mid-range device before the mobile release.
- **Simple AI.** Guards walk fixed routes with vision cones; enemies fight from fixed cover. There is no pathfinding.

## Rebuilding the assets

The generated files are committed, so you only need this to change them. Each script takes the folder you downloaded into:

| Script | Input | Output |
| --- | --- | --- |
| `build-env.mjs` | Quaternius MegaKit + packs | `public/models/environment.glb` |
| `build-models.mjs` | Quaternius characters + animations | `characters.glb`, `animations.glb` (fallback cast) |
| `build-mixamo.mjs` | Mixamo GLBs (converted with `/fbx-convert.html` in `npm run dev`) | `people.glb`, `moves.glb` |
| `build-gear.mjs` | Sketchfab + Poly Haven folders (+ the Quaternius showcase `public/glb` for the carbine) | `gear.glb` (rifle, carbine, radio, lantern, bucket) |
| `build-photoprops.mjs` | Poly Haven glTF downloads | `photoprops.glb` (barrel, stumps, rocks, log, porch furniture) |
| `build-surfaces.mjs` | Poly Haven texture sets | `public/textures/*.webp` + `surfaces.json` |
| `build-skies.mjs` | Poly Haven 2K HDRIs | `public/textures/sky/*.webp` + `skies.json` |
| `build-voice.py` | Piper voice `en_US-amy-medium.onnx` (`pip install piper-tts`) | `public/audio/vigil/*.mp3` + `lines.json`: every `d.vigil(...)` and `boot.say(...)` line, spoken |

Mixamo downloads are FBX; open `/fbx-convert.html` in the dev server, drop the files in, and it saves GLBs with the `mixamorig:` bone prefixes removed. `/charview.html?files=a.glb` previews them. If any generated file is missing, the game falls back to the Quaternius cast, plain surfaces and the painted sky.

## Credits

- **Characters and animations:** [Mixamo](https://www.mixamo.com) (Adobe), used under Mixamo's royalty-free terms. Fallback cast: Quaternius *Universal Base Characters* and *Universal Animation Library* (CC0).
- **Houses, village props, trees and furniture:** [Quaternius](https://quaternius.com) (CC0): *Medieval Village MegaKit*, *Medieval Village Pack*, *Ultimate Nature Pack*, *Survival Pack*, *Ultimate House Interior Pack*. The Concord carbine is from *Modular Sci-Fi Guns* (CC0), repainted.
- **Surfaces, skies and scanned props:** [Poly Haven](https://polyhaven.com) (CC0): textures, the HDRIs *Kloppenheim 07*, *Bryanston Park Sunrise* and *Rogland Overcast*, and the barrel, stump, moss rocks, dead trunk, table, rocking chair, crate, bucket and lantern models.
- **"Lee Enfield Rifle (Game-Ready)"** by [Talamander](https://sketchfab.com/toxcrewproductions), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), simplified and re-textured at a smaller size.
- **Vigil's voice:** [Piper](https://github.com/rhasspy/piper) text-to-speech with the *Amy* voice (en_US, medium).
- **"radio"** by [photon (that one larry)](https://sketchfab.com/Professor_E12), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), resized.

## Working on it with ohmygame

ohmygame can import an existing folder. Open this repo as a project, add the design doc, and ask the agent for one change at a time.
