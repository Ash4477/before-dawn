import type { Actor } from "../core/actor";
import type { ChapterDef, Director } from "../core/director";
import { FLAGS } from "../game/rules";
import { buildRailYard } from "../world/railYard";
import { at, CAST, placeBeside, walkBeside } from "./cast";

/**
 * Act 1 — The Believer. A night raid on a rail yard "held by Vessan
 * insurgents". Teaches movement, cover, aiming and inspecting. Ends with the
 * shot at the shed that Act 3 replays without the visor.
 */

let theo: Actor | null = null;

/** What the people at the rail yard really shouted. Vigil translated it; Act 3's raw feed plays it back. */
export const RAW = {
  yard: "Soldiers! Get down! Get the boys out of the yard!",
  wagons: "Please! It's only grain! We have families—",
  boy: "Mama! Mama, they're shooting!",
};

function enemies(d: Director, names: string[]): Actor[] {
  return names.map((n) => {
    const a = d.spawn(at(CAST.railWorker, d.point(n), { hp: 2, yaw: 0 }));
    a.fight();
    return a;
  });
}

/**
 * A fight that ends when every hostile is down. The objective says how many
 * are left and its marker follows the nearest one, so a hostile off to the
 * side or behind cover is easy to find.
 */
async function clearHostiles(d: Director, foes: Actor[], hint = ""): Promise<void> {
  let shown = "";
  let target: Actor | null = null;
  let warned = false;
  await d.until(() => {
    const alive = foes.filter((f) => !f.down);
    if (!alive.length) return true;
    const p = d.player.position;
    const nearest = alive.reduce((a, b) => (a.position.distanceTo(p) <= b.position.distanceTo(p) ? a : b));
    const text = `Clear all hostiles · ${alive.length} left${hint ? `. ${hint}` : ""}`;
    if (text !== shown || nearest !== target) {
      shown = text;
      target = nearest;
      d.objective(text, nearest.position);
    }
    if (alive.length === 1 && !warned) {
      warned = true;
      void d.vigil("One hostile remaining. Marked.").catch(() => undefined);
    }
    return false;
  });
  d.combat(false);
}

export const act1: ChapterDef = {
  id: "act1",
  build: (scene, opts) => buildRailYard(scene, opts, "night"),
  ambience: "rain",
  setup(d) {
    theo = d.spawnKeep(at(CAST.theo, { x: -1.3, z: 31.4 }));
    walkBeside(d, theo);
  },
  beforeStep(d) {
    if (theo) placeBeside(d, theo);
    d.armed(true);
  },
  steps: [
    {
      id: "gate",
      spawn: "start",
      async run(d) {
        void d.titleCard("ACT 1", "The Believer");
        await d.say(
          "Captain Dace",
          "Kol, you're up. Vessan insurgents hold the rail yard. Clear it, secure the shed, and come home a hero.",
          { radio: true },
        );
        await d.vigil("Target recognition active. I'll mark them for you, Sergeant.");
        await d.say("Theo", "Rain, mud, and a medal at the end of it. After you, Sarge.");

        const touch = d.hud.touch;
        d.objective(touch ? "Move up to the crates and press CROUCH to take cover" : "Move up to the crates and crouch (C) to take cover", {
          x: -4,
          z: 18.5,
        });
        await d.until(() => d.player.inCover || Math.hypot(d.player.position.x + 4, d.player.position.z - 19.6) < 1.2);
        d.toast("In cover. Stay down and they can't hit you.", 3);
        d.checkpoint();

        const foes = enemies(d, ["e1a", "e1b", "e1c"]);
        d.combat(true);
        await d.vigil("Three hostiles ahead. Weapons free.");
        await d.vessan("Rail worker", "Concord! Kill them! Hang them from the cranes!", RAW.yard, { seconds: 2.6 });
        await clearHostiles(d, foes, touch ? "AIM, then FIRE when they stand up" : "Hold right-click to aim, left-click to fire");
        await d.vigil("Hostiles neutralized. Good work, Sergeant.");
        await d.say("Theo", "That's how it's done. Wagons next.");
      },
    },
    {
      id: "wagons",
      spawn: "wagons",
      async run(d) {
        await d.vigil("Weapons cache identified in the green wagon. Confirm it.");
        d.objective("Check the weapons cache in the green wagon", d.point("grain"));
        await d.interact({ ...d.point("grain"), radius: 2.2, prompt: "Inspect the cache" });
        await d.inspect(
          {
            kind: "Open freight wagon, Dunmar line",
            title: "Weapons cache",
            body: [
              "Sacks, stacked to the rim. Each one is stencilled:",
              "[[DUNMAR GRAIN COOPERATIVE — WINTER STORES]]",
              "You dig under the top layer: [[more grain. No crates. No rifles.]]",
            ],
            redaction: "CONCEALED MUNITIONS",
            line: "Aren: Grain? ...Vigil must be wrong.",
          },
          { doubt: 5, resistDoubt: 6 },
        );
        d.state.setFlag(FLAGS.act1InspectedGrain);
        await d.say("Theo", "Find anything?");
        await d.say("Aren", "Just sacks.");
        await d.vigil("Insurgents hide munitions in civilian goods. Proceed to the shed.");
        d.checkpoint();

        const foes = enemies(d, ["e2a", "e2b", "e2c"]);
        d.combat(true);
        d.objective("Clear all hostiles · 3 left", foes[0]!.position);
        await d.vigil("Contact. Three more.");
        await d.vessan("Farmer", "Burn their trucks! Leave none of them breathing!", RAW.wagons, { seconds: 2.6 });
        await clearHostiles(d, foes);
        await d.say("Theo", "Clear! That's the lot of them, I think.");
      },
    },
    {
      id: "shed",
      spawn: "shedApproach",
      async run(d) {
        d.objective("Secure the shed", d.point("shedDoor"));
        await d.reach(d.point("shedDoor"), 5.5);
        d.objective(null);
        d.lock(true);
        const p = d.player.position;
        d.cinematic({ x: p.x + 1.2, y: 2.1, z: p.z + 3 }, { x: -3, y: 1.2, z: -28.5 });

        const boy = d.spawn(at(CAST.boy, { x: 0, z: -30.6 }, { yaw: Math.PI / 2, speed: 4.6 }));
        // Out through the door, then west along the front of the shed.
        void boy.moveTo(0, -28.6, 4.6).then(() => boy.moveTo(-9, -27.5, 4.6));
        await d.vessan("Hostile", "Death to the Concord!", RAW.boy, { seconds: 1.3 });
        await d.vigil("Hostile fleeing. Fire.");
        const fired = await d.qte({ label: "FIRE", mode: "press", seconds: 2.2 });
        if (!fired) await d.vigil("Assisting.");
        d.sfx.shot();
        boy.setPose("down");
        d.sfx.thud();
        if (fired) d.state.setFlag(FLAGS.act1FiredYourself);
        await d.vigil("Confirmed hostile.");
        d.state.addDoubt(3);
        await d.wait(0.8);
        await d.say("Theo", fired ? "...Nice shot, Sarge." : "...Huh. The visor took that one.");
        d.release();
        d.lock(false);

        await d.say("Captain Dace", "Yard's clear? Outstanding. That's a commendation for you, Kol. The Concord remembers its own.", {
          radio: true,
        });
        await d.say("Theo", "A medal! Drinks are on you.");
        await d.say("Aren", "Yeah.");
        await d.fade(1, 1.2);
      },
    },
  ],
  next: () => "act2",
};
