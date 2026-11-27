import type { Actor } from "../core/actor";
import type { ChapterDef, Director } from "../core/director";
import { act4Options, FLAGS, pellConvinced, resolveEnding, theoStandsWithAren } from "../game/rules";
import { buildKestrel } from "../world/kestrel";
import { buildRadioRoom, buildRoof } from "../world/tower";
import { at, CAST } from "./cast";
import { epilogueSlides } from "./epilogue";

/**
 * Act 4 — Atonement. Until dawn, which is only time for two of three:
 * free the prisoners, sabotage the guns, or leave for the radio tower.
 */

const LEFT_FOR_TOWER = "act4.leftForTower";
const GUN_FLAG = (i: number) => `act4.gun${i}`;

/** How far the sky has turned: a little more with each thing done. */
function dawnLevel(d: Director): number {
  const o = act4Options(d.state.flag(FLAGS.prisonersFreed), d.state.flag(FLAGS.gunsSabotaged));
  const gunsJammed = [0, 1, 2].filter((i) => d.state.flag(GUN_FLAG(i))).length;
  return 0.12 + o.done * 0.3 + (d.state.flag(FLAGS.gunsSabotaged) ? 0 : gunsJammed * 0.05);
}

function prisoners(d: Director): Actor[] {
  return ["prisonerA", "prisonerB", "prisonerC"].map((n) => d.spawn(at(CAST.prisoner, d.point(n), { yaw: -Math.PI / 2 })));
}

export const act4: ChapterDef = {
  id: "act4",
  build: buildKestrel,
  ambience: "wind",
  beforeStep(d) {
    d.armed(false);
  },
  steps: [
    {
      id: "hub",
      spawn: "start",
      async run(d) {
        void d.titleCard("ACT 4", "Atonement");
        d.setDawn(dawnLevel(d));
        if (!d.state.flag(FLAGS.prisonersFreed) && !d.state.flag(FLAGS.gunsSabotaged)) {
          await d.say(
            "Aren",
            "The dawn strike on Dunmar goes at first light. The prisoners from the yard and the village are in the cells.",
          );
          await d.say("Aren", "And the files... Old Pell's tower in Dunmar could broadcast them to everyone.");
          await d.say("Aren", "There isn't time for all of it.");
        }
        if (d.state.flag(FLAGS.lenaHidden)) d.toast("Lena has gone ahead to the radio tower.", 3);

        // Guards. If the hospital was evacuated, one of them is someone Aren saved.
        const evacuated = d.state.flag(FLAGS.hospitalEvacuated);
        const g1 = d.spawn(at(CAST.mp, { x: -12, z: 6 }));
        d.patrol(g1, [
          { x: -12, z: 6, wait: 2 },
          { x: -12, z: -8, wait: 2 },
        ]);
        const g2 = d.spawn(at(CAST.mp, { x: 18, z: 8 }));
        d.patrol(g2, [
          { x: 18, z: 8, wait: 2 },
          { x: 18, z: -14, wait: 2 },
        ]);
        const g3 = d.spawn(at(CAST.soldier, { x: -6, z: -30 }));
        d.patrol(g3, [
          { x: -6, z: -30, wait: 2.5 },
          { x: 6, z: -30, wait: 2.5 },
        ]);
        if (evacuated) {
          const orderly = d.spawn(at(CAST.man, d.point("orderly"), { yaw: -Math.PI / 2 }));
          d.reach(d.point("orderly"), 3)
            .then(() => d.say("Orderly", "You. You carried my sister out of the Dunmar hospital. The cell guard's on his break. Go."))
            .then(() => orderly.idle())
            // The step may end before the player ever walks past him.
            .catch(() => undefined);
        } else {
          const g4 = d.spawn(at(CAST.mp, { x: -20, z: 4 }));
          d.patrol(g4, [
            { x: -20, z: 4, wait: 3 },
            { x: -20, z: -4, wait: 3 },
          ]);
        }
        const inCells = d.state.flag(FLAGS.prisonersFreed) ? [] : prisoners(d);
        d.stealth(true);

        for (;;) {
          const o = act4Options(d.state.flag(FLAGS.prisonersFreed), d.state.flag(FLAGS.gunsSabotaged));
          d.setDawn(dawnLevel(d));
          if (o.dawn) break;
          const parts = [
            o.canFreePrisoners ? "free the prisoners (west)" : "",
            o.canSabotageGuns ? "jam the guns (east)" : "",
            o.canLeaveForTower ? "leave for the radio tower (north gate)" : "",
          ].filter(Boolean);
          d.objective(`Before dawn, time for two: ${parts.join(" · ")}`, null);

          const options: { kind: string; opt: { x: number; z: number; radius: number; prompt: string } }[] = [];
          if (o.canFreePrisoners)
            options.push({ kind: "cells", opt: { ...d.point("cellLock"), radius: 1.8, prompt: "Pick the cell lock" } });
          if (o.canSabotageGuns) {
            ["gunA", "gunB", "gunC"].forEach((g, i) => {
              if (!d.state.flag(GUN_FLAG(i)))
                options.push({ kind: `gun${i}`, opt: { ...d.point(g), radius: 2, prompt: "Jam the breech" } });
            });
          }
          if (o.canLeaveForTower)
            options.push({ kind: "gate", opt: { ...d.point("gate"), radius: 2.5, prompt: "Leave for the radio tower" } });

          const picked = options[await d.interactAny(options.map((x) => x.opt))]!;
          if (picked.kind === "cells") {
            const ok = await d.timing({ label: "Pick the lock: three pins", hits: 3, speed: 1.0 });
            if (!ok) {
              d.toast("The pick slips. Try again.");
              continue;
            }
            d.sfx.thud();
            d.state.setFlag(FLAGS.prisonersFreed);
            await d.say("Prisoner", "...You're Concord. Why?");
            await d.say("Aren", "Go. North field, then home. Don't stop.");
            for (const p of inCells) {
              p.setPose("stand");
              p.tag = "none";
              void p
                .moveTo(-22, 0, 2.2)
                .then(() => p.moveTo(-30, -36, 2.4))
                .then(() => d.remove(p));
            }
            d.toast("Prisoners freed");
            d.checkpoint();
          } else if (picked.kind.startsWith("gun")) {
            const i = Number(picked.kind.slice(3));
            const ok = await d.timing({ label: "Jam the breech mechanism", hits: 2, speed: 1.25 });
            if (!ok) {
              d.toast("Too slow. Try again.");
              continue;
            }
            d.sfx.thud();
            d.state.setFlag(GUN_FLAG(i));
            const jammed = [0, 1, 2].filter((n) => d.state.flag(GUN_FLAG(n))).length;
            if (jammed === 3) {
              d.state.setFlag(FLAGS.gunsSabotaged);
              d.toast("All three guns jammed");
              await d.say("Aren", "Let them try to fire now.");
            } else d.toast(`Gun jammed (${jammed} of 3)`);
            d.checkpoint();
          } else {
            const go = await d.choice("Leave for the radio tower? Once you're gone, you can't come back before dawn.", [
              { label: "Go to the tower", detail: "Broadcast the evidence" },
              { label: "Not yet", detail: "Stay at Kestrel" },
            ]);
            if (go === 0) {
              d.state.setFlag(LEFT_FOR_TOWER);
              d.stealth(false);
              await d.fade(1, 1);
              return;
            }
          }
        }
        // Both Kestrel objectives done: the sun is up.
        d.stealth(false);
        d.checkpoint();
      },
    },
    {
      id: "dawn",
      spawn: "start",
      async run(d) {
        if (d.state.flag(LEFT_FOR_TOWER)) return;
        d.setDawn(1);
        d.alarm(true);
        await d.say("Aren", "The sun's up. Too late for the tower.");
        await d.say("Aren", "Then I walk out of here, and I don't stop.");
        d.objective("Slip out through the north gate in the confusion", d.point("gate"));
        await d.reach(d.point("gate"), 3);
        d.alarm(false);
        await d.fade(1, 1.5);
        await d.slides(epilogueSlides(d, "deserter"));
      },
    },
  ],
  next: (d) => (d.state.flag(LEFT_FOR_TOWER) ? "tower" : { ending: "deserter" }),
};

/** The radio room at the base of the Dunmar tower: Old Pell, and maybe Lena. */
export const tower: ChapterDef = {
  id: "tower",
  build: buildRadioRoom,
  ambience: "rain",
  beforeStep(d) {
    d.armed(false);
  },
  steps: [
    {
      id: "radio",
      spawn: "start",
      async run(d) {
        const pell = d.spawn(at(CAST.pell, d.point("pell"), { yaw: Math.PI }));
        const lenaHere = d.state.flag(FLAGS.lenaHidden);
        if (lenaHere) d.spawn(at(CAST.lena, d.point("lena"), { tag: "none", yaw: Math.PI }));
        d.objective("Find Old Pell in the radio room", d.point("door"));
        await d.reach(d.point("inside"), 2);
        d.lock(true);
        d.cinematic({ x: 2.5, y: 2.2, z: 3 }, { x: -1.5, y: 1.2, z: -3 });

        let convinced: boolean;
        if (lenaHere) {
          await d.say("Lena", "Pell, this is him. He hid me in Dunmar. He brought the files.");
          await d.say("Pell", "Lena's word is good enough for me. Let's wake the country up.");
          convinced = true;
        } else {
          await d.say("Pell", "A Concord sergeant at my door at four in the morning. Give me one reason not to shoot you.");
          let right = 0;
          const rounds: { line: string; options: string[]; correct: number }[] = [
            {
              line: "Why should I trust you?",
              options: ["I'm under orders to help you.", "You shouldn't. But read these.", "Because I'm armed and you're not."],
              correct: 1,
            },
            {
              line: "Paper can be forged. Why would anyone believe it?",
              options: ["Vigil verified them.", "Then forget it.", "Dace signed them herself. Check the seals."],
              correct: 2,
            },
            {
              line: "And what do you get out of this?",
              options: ["Nothing. My brother's name back.", "A pardon.", "Revenge on Dace."],
              correct: 0,
            },
          ];
          for (const r of rounds) {
            const i = await d.choice(
              `Pell: “${r.line}”`,
              r.options.map((label) => ({ label })),
            );
            await d.say("Aren", r.options[i]!);
            if (i === r.correct) {
              right++;
              await d.say("Pell", "...Hm.");
            } else await d.say("Pell", "Wrong answer, soldier.");
          }
          convinced = pellConvinced(false, right);
          if (!convinced) {
            await d.say("Pell", "Get out of my tower. Take your papers with you.");
            d.state.setFlag(FLAGS.pellConvinced, false);
            await d.fade(1, 1.4);
            d.release();
            d.lock(false);
            await d.slides(epilogueSlides(d, "deserter"));
            return;
          }
          await d.say("Pell", "All right. All right. Let's see if it's true.");
        }
        d.state.setFlag(FLAGS.pellConvinced);
        d.release();
        d.lock(false);
        pell.faceYawNow(Math.PI);
        await d.say("Pell", "Transmitter's warm. Every radio in Vessa and half the Concord will hear it.");
        d.objective("Broadcast the evidence", d.point("transmitter"));
        await d.interact({ ...d.point("transmitter"), radius: 1.8, prompt: "Start the broadcast" });
        await d.qte({ label: "TRANSMIT", mode: "hold", seconds: 2.5 });
        d.state.setFlag(FLAGS.broadcastSent);
        d.sfx.radio();
        await d.say("Aren", "This is Sergeant Aren Kol, Concord Third Infantry. Everything you're about to hear is true.", { radio: true });
        await d.say("Captain Dace", "Kol. Get off this frequency. Now.", { radio: true });
        await d.say("Pell", "They're jamming us. The relay on the roof has a manual switch. Go! I'll keep reading.");
        d.objective("Get to the roof", d.point("stairs"));
        await d.reach(d.point("stairs"), 1.6);
        await d.fade(1, 0.8);
      },
    },
  ],
  next: (d) => (d.state.flag(FLAGS.broadcastSent) ? "finale" : { ending: "deserter" }),
};

/** The roof at dawn. Dace comes up the stairs; Theo decides how it ends. */
export const finale: ChapterDef = {
  id: "finale",
  build: buildRoof,
  ambience: "wind",
  beforeStep(d) {
    d.armed(false);
  },
  steps: [
    {
      id: "roof",
      spawn: "start",
      async run(d) {
        d.objective("Throw the manual relay on the antenna mast", { x: 3, z: -2 });
        await d.interact({ x: 3, z: -2, radius: 1.8, prompt: "Throw the relay" });
        await d.qte({ label: "THROW THE RELAY", mode: "mash", count: 6, seconds: 3.5 });
        d.sfx.radio();
        d.toast("Signal restored", 2);
        d.objective(null);
        d.lock(true);

        const door = d.point("stairDoor");
        const dace = d.spawn(at(CAST.dace, door, { yaw: -Math.PI / 2 }));
        const s1 = d.spawn(at(CAST.soldier, { x: door.x, z: door.z }, { yaw: -Math.PI / 2 }));
        const s2 = d.spawn(at(CAST.soldier, { x: door.x, z: door.z }, { yaw: -Math.PI / 2 }));
        d.cinematic({ x: 4.5, y: 2.2, z: 3.5 }, { x: -1.5, y: 1.4, z: -3 });
        void dace.moveTo(d.point("dace").x, d.point("dace").z, 1.4);
        await d.wait(0.6);
        void s1.moveTo(d.point("soldierA").x, d.point("soldierA").z, 1.8);
        await d.wait(0.6);
        void s2.moveTo(d.point("soldierB").x, d.point("soldierB").z, 1.8);
        d.player.yaw = Math.atan2(-(d.point("dace").x - d.player.position.x), -(d.point("dace").z - d.player.position.z));
        d.player.object.rotation.y = d.player.yaw;
        await d.wait(1.6);
        dace.face(d.player.position.x, d.player.position.z);
        s1.face(d.player.position.x, d.player.position.z);
        s2.face(d.player.position.x, d.player.position.z);

        d.setDawn(0.6);
        await d.say("Captain Dace", "You were the best of them, Aren. I picked you myself.");
        await d.say("Aren", "You picked me because of Daniel.");
        await d.say("Captain Dace", "Daniel was a necessary story. You were a necessary soldier. Someone has to decide what people see.");
        await d.say("Aren", "Not anymore. They can hear it right now. All of it.");

        const theo = d.spawn(at(CAST.theo, door, { yaw: -Math.PI / 2 }));
        await d.wait(0.4);
        await d.say("Theo", "Captain! Sarge!");
        const beside = theoStandsWithAren(d.state.trust("theo"), d.state.flag(FLAGS.prisonersFreed));
        const ending = resolveEnding(true, beside);
        if (beside) {
          await theo.moveTo(d.player.position.x - 1, d.player.position.z - 0.6, 2.6);
          theo.face(dace.position.x, dace.position.z);
          await d.say("Theo", "I heard it. On every radio in the barracks. All of it.");
          await d.say("Theo", "Lower your rifles. Please. It's over.");
          s1.armed = false;
          s2.armed = false;
          await d.wait(1);
          await d.say("Theo", "We're the good guys now, Sarge. Right?");
          await d.say("Aren", "We can try to be.");
        } else {
          await theo.moveTo(d.point("dace").x + 1, d.point("dace").z + 0.8, 2.6);
          theo.face(d.player.position.x, d.player.position.z);
          await d.say("Theo", "I'm sorry, Sarge. Orders.");
          await d.say("Aren", "Then I'll hold the door as long as I can. Pell, keep reading.");
        }
        await d.fade(1, 2);
        d.release();
        d.lock(false);
        await d.slides(epilogueSlides(d, ending));
        d.state.setFlag(`ending.${ending}`);
      },
    },
  ],
  next: (d) => ({ ending: resolveEnding(true, theoStandsWithAren(d.state.trust("theo"), d.state.flag(FLAGS.prisonersFreed))) }),
};
