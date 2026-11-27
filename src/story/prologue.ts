import type { ChapterDef } from "../core/director";
import { buildRailYard } from "../world/railYard";

/** Prologue — Brother. A funeral, a poster, a visor. About a minute. */
export const prologue: ChapterDef = {
  id: "prologue",
  build: (scene, opts) => buildRailYard(scene, opts, "night"),
  ambience: "rain",
  steps: [
    {
      id: "slides",
      spawn: "start",
      async run(d) {
        d.lock(true);
        d.player.object.visible = false;
        d.hud.setGameplayVisible(false);
        d.cinematic({ x: 6, y: 3, z: 40 }, { x: 0, y: 1.5, z: 20 }, true);
        await d.slides([
          {
            art: "funeral",
            title: "Daniel Kol",
            text: "Beloved son. Beloved brother. Killed in the Ostra bus depot bombing.",
            caption: "The Concord blamed Vessan insurgents. Everyone did.",
          },
          {
            art: "poster",
            text: "Two weeks later, his little brother Aren signed up.",
            caption: "Vessa must be freed. Enlist. Protect. Believe.",
          },
          {
            art: "visor",
            title: "Three years later",
            text: "Sergeant Aren Kol puts on the new combat visor for the first time.",
          },
          {
            art: "none",
            title: "VIGIL",
            text: "“Welcome, Sergeant. I'll show you who to protect.”",
          },
        ]);
        d.hud.setGameplayVisible(true);
        d.player.object.visible = true;
        d.release();
        d.lock(false);
      },
    },
  ],
  next: () => "act1",
};
