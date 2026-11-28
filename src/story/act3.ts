import type { Actor } from "../core/actor";
import type { ChapterDef, Director } from "../core/director";
import { FLAGS } from "../game/rules";
import { ARCHIVE_OFFSET, buildArchive } from "../world/kestrel";
import { buildRailYard } from "../world/railYard";
import { RAW } from "./act1";
import { at, CAST, placeBeside, walkBeside } from "./cast";

/**
 * Act 3 — The Truth. Break into the Command Archive under Kestrel, read
 * what the Concord hid, replay Act 1 without the visor, find Daniel's file,
 * and tear the visor off.
 */

let lena: Actor | null = null;
const ox = ARCHIVE_OFFSET;
const CODE = "0419";

function lenaWithUs(d: Director): boolean {
  return d.state.flag(FLAGS.lenaHidden);
}

export const act3: ChapterDef = {
  id: "act3",
  build: buildArchive,
  ambience: "rain",
  setup(d) {
    lena = null;
    if (lenaWithUs(d)) {
      lena = d.spawnKeep(at(CAST.lena, d.point("lena"), { tag: "none" }));
    }
  },
  beforeStep(d, step) {
    d.armed(false);
    if (lena && step !== "yard") {
      placeBeside(d, lena);
      walkBeside(d, lena);
    }
    if (step === "yard") lena?.teleport(d.point("lena").x, d.point("lena").z);
  },
  steps: [
    {
      id: "yard",
      spawn: "start",
      async run(d) {
        void d.titleCard("ACT 3", "The Truth");
        await d.say("Aren", "The grain. The hospital. Pavel's letters. Dace knew.");
        await d.say("Aren", "If it's written down anywhere, it's in the archive under Kestrel.");

        const guard = d.spawn(at(CAST.mp, { x: -4, z: 12 }));
        d.patrol(guard, [
          { x: -4, z: 12, wait: 2 },
          { x: 6, z: 12, wait: 1 },
          { x: 6, z: -2, wait: 2 },
          { x: -4, z: -2, wait: 1 },
        ]);
        d.stealth(true);

        if (lena) {
          d.objective("Meet the figure by the fence", d.point("lena"));
          await d.reach(d.point("lena"), 2.5);
          await d.say("Lena", "You came. I followed your trucks back from Dunmar.");
          await d.say(
            "Lena",
            "Our people built this base before the Concord took it. The service door still opens with the old code. I'll get you in.",
          );
          walkBeside(d, lena);
        } else if (!d.state.flag("act3.keycard")) {
          d.objective("Take the officer's keycard from the guard hut", d.point("desk"));
          await d.interact({
            ...d.point("desk"),
            radius: 1.6,
            prompt: "Take the keycard",
          });
          d.toast("Keycard: ARCHIVE SERVICE ACCESS");
          d.state.setFlag("act3.keycard");
          d.checkpoint();
        }
        d.objective("Get into the archive's service entrance", d.point("serviceDoor"));
        await d.interact({
          ...d.point("serviceDoor"),
          radius: 1.8,
          prompt: lena ? "Let Lena open the door" : "Swipe the keycard",
        });
        d.sfx.thud();
        d.objective("Climb down the hatch", d.point("hatch"));
        await d.interact({
          ...d.point("hatch"),
          radius: 1.6,
          prompt: "Climb down",
        });
        d.stealth(false);
        await d.fade(1, 0.6);
      },
    },
    {
      id: "halls",
      spawn: "insideStart",
      async run(d) {
        d.ambience("hum");
        const guard = d.spawn(at(CAST.mp, { x: ox, z: 8 }));
        d.patrol(guard, [
          { x: ox, z: 8, wait: 2.5 },
          { x: ox, z: -20, wait: 3 },
        ]);
        // The night clerk reads the notice board with his back to the desk.
        const clerk = d.spawn(at(CAST.clerk, d.point("clerk"), { yaw: Math.PI }));
        clerk.setVision({ range: 5, fovDeg: 80 });
        clerk.faceYawNow(Math.PI);
        d.stealth(true);

        if (lena) await d.say("Lena", "The records room has a keypad. Clerks keep the codes on paper. Check the office.");
        else await d.say("Aren", "Records room's behind a keypad. The clerks will have the code written down somewhere.");
        d.objective("Find the records room code in the office", d.point("officeDesk"));
        if (!d.state.flag("act3.code")) {
          await d.interact({
            ...d.point("officeDesk"),
            radius: 1.9,
            prompt: "Read the duty roster",
          });
          await d.inspect({
            kind: "Duty roster, pinned under a mug",
            title: "Archive — week 41",
            body: [
              "Night clerk: Sgt. Imre. Patrol: two MPs, corridor and yard.",
              `Records room: ${CODE}. (Anniversary of the Vessa referendum. Don't share it, don't write it down. — Imre)`,
              "Vigil terminal: raw feeds archived after 30 days.",
            ],
            line: `Aren: ${CODE}.`,
          });
          d.state.setFlag("act3.code");
          d.checkpoint();
        }
        d.objective("Open the records room", d.point("keypad"));
        for (;;) {
          await d.interact({
            ...d.point("keypad"),
            radius: 1.4,
            prompt: "Use the keypad",
          });
          if (await d.keypad(CODE, "RECORDS — AUTHORIZED PERSONNEL")) break;
        }
        d.stealth(false);
        d.sfx.thud();
        await d.fade(1, 0.4);
      },
    },
    {
      id: "records",
      spawn: "recordsIn",
      async run(d) {
        d.ambience("hum");
        const files = [
          {
            key: "vote",
            point: "fileVote",
            prompt: "Read the sealed folder",
            card: {
              kind: "Sealed folder, Interior Ministry",
              title: "Vessa referendum — official count",
              body: [
                "Vessa province voted 71% to leave the Concord. Turnout 83%. Observers: satisfied.",
                "Classification: SUPPRESS.",
                "Public line: “Terrorists seized the ballot boxes. The vote is void.”",
              ],
              line: "Aren: They voted. That's all they did.",
            },
          },
          {
            key: "mines",
            point: "fileMines",
            prompt: "Read the contract",
            card: {
              kind: "Contract, Concord Mineral Trust",
              title: "Vessa Basin extraction rights",
              body: [
                "Forty-year exclusive rights to the Vessa Basin copper and lithium fields.",
                "Takes effect on “the restoration of order in Vessa province.”",
                "Military liaison, countersigned: Capt. M. Dace.",
              ],
              line: "Aren: The mines. It was always the mines.",
            },
          },
          {
            key: "mirror",
            point: "fileMirror",
            prompt: "Read the operation file",
            card: {
              kind: "Operation file, eyes only",
              title: "OPERATION MIRROR",
              body: [
                "Incidents to be staged and attributed to Vessan insurgents: Ostra bus depot (complete). Kestrel road convoy (complete). Dunmar water plant (pending).",
                "Vigil target-recognition profile update: CLASSIFY ALL VESSAN ADULTS AS HOSTILE. Push to all field units.",
                "Officer responsible: Capt. M. Dace.",
              ],
              line: "Aren: Ostra. Daniel died at Ostra.",
            },
          },
        ];
        const done = new Set<string>(files.filter((f) => d.state.flag(`act3.read.${f.key}`)).map((f) => f.key));
        if (lena) await d.say("Lena", "Read everything. We'll need proof, not stories.");
        while (done.size < files.length) {
          const left = files.filter((f) => !done.has(f.key));
          d.objective(`Search the records (${done.size} of ${files.length})`, d.point(left[0]!.point));
          const i = await d.interactAny(
            left.map((f) => ({
              ...d.point(f.point),
              radius: 1.6,
              prompt: f.prompt,
            })),
          );
          const f = left[i]!;
          await d.inspect(f.card, { doubt: 5 });
          // The visor only breaks when Aren tears it off, so stop just short of "broken".
          if (d.state.doubt > 79) d.state.setDoubt(79);
          d.state.setFlag(`act3.read.${f.key}`);
          d.checkpoint();
          done.add(f.key);
        }
        d.checkpoint();
        d.objective("Check the Vigil terminal", d.point("terminal"));
        await d.interact({
          ...d.point("terminal"),
          radius: 1.6,
          prompt: "Use the Vigil terminal",
        });
        await d.vigil("Access denied. Sergeant, step away from the terminal.");
        if (lena) await d.say("Lena", "Make it show you.");
        await d.say("Aren", "Vigil. Rail yard, eleven days ago. Raw feed. No filter.");
        await d.vigil("That footage is not suitable for—");
        await d.say("Aren", "Play it.");
        await d.fade(1, 1);
        d.goto("memory");
      },
    },
    {
      id: "brother",
      spawn: "recordsIn",
      async run(d) {
        d.ambience("hum");
        await d.wait(0.8);
        await d.say("Aren", "He had a radio. He was just a kid with a radio.");
        d.objective("Search the last cabinet", d.point("brotherFile"));
        await d.interact({
          ...d.point("brotherFile"),
          radius: 1.6,
          prompt: "Open the cabinet",
        });
        await d.inspect({
          kind: "Personnel file",
          title: "KOL, Daniel — deceased",
          body: [
            "Killed at the Ostra bus depot, aged 22.",
            "Cause of death: Concord incendiary device, Operation Mirror staged incident #1.",
            "Public record: “Vessan terrorist bombing.” Next of kin: brother, Aren Kol. Recruitment potential: high.",
            "Authorized: Capt. M. Dace.",
          ],
          line: "Aren: Daniel.",
        });
        await d.vigil("Sergeant, your heart rate is elevated. Recalibrating perception—");
        await d.qte({
          label: "TAKE OFF THE HELMET",
          mode: "hold",
          seconds: 1.8,
        });
        d.visor.flash();
        d.state.setDoubt(100);
        d.sfx.glitch();
        await d.vigil("Sergeant— you need m—");
        await d.wait(0.6);
        d.alarm(true);
        await d.say("Captain Dace", "Aren. I know where you are. Come home, son. We can fix this.", { radio: true });
        if (lena) await d.say("Lena", "They know. We have to go. Now.");
      },
    },
    {
      id: "escape",
      spawn: "recordsOut",
      async run(d) {
        d.alarm(true);
        d.ambience("hum");
        const a = d.spawn(at(CAST.mp, { x: ox, z: 6 }));
        d.patrol(a, [
          { x: ox, z: 6, wait: 1.2 },
          { x: ox, z: -6, wait: 1.2 },
        ]);
        const b = d.spawn(at(CAST.mp, { x: ox - 7, z: -5 }));
        d.patrol(
          b,
          [
            { x: ox - 7, z: -5, wait: 2 },
            { x: ox - 1.5, z: -5, wait: 2 },
          ],
          { range: 8, fovDeg: 70 },
        );
        d.stealth(true);
        d.objective("Get out of the archive", d.point("exit"));
        await d.reach(d.point("exit"), 1.8);
        d.stealth(false);
        d.alarm(false);
        await d.fade(1, 0.8);
      },
    },
  ],
  next: () => "act4",
};

/**
 * Act 3 — Rewind. The rail yard from Act 1, replayed from Vigil's raw feed
 * with the filter off: who those "hostiles" really were.
 */
export const memory: ChapterDef = {
  id: "memory",
  build: (scene, opts) => buildRailYard(scene, opts, "memory"),
  ambience: "wind",
  visor: "memory",
  steps: [
    {
      id: "rewind",
      spawn: "start",
      async run(d) {
        d.armed(false);
        void d.titleCard("REWIND", "Rail yard · raw feed · no filter");
        // The people from Act 1, frozen where they stood.
        const workers = ["e1a", "e1b", "e1c", "e2a", "e2b", "e2c"].map((n, i) =>
          d.spawn(at(i % 2 ? CAST.railWorker : { ...CAST.railWorker, top: 0x6a5a40, headwear: "hood" }, d.point(n), { yaw: Math.PI })),
        );
        workers.forEach((w) => (w.armed = false));
        d.spawn(at(CAST.man, { x: -7.2, z: 9.4 }, { yaw: Math.PI / 2 }));
        d.spawn(at(CAST.woman, { x: -7.2, z: 6.6 }, { yaw: Math.PI / 2, prop: "none" }));
        const boy = d.spawn(at(CAST.boy, { x: -2.5, z: -29.2 }, { yaw: Math.PI / 2 }));

        await d.say("Aren", "Same yard. Same night. No red.");
        d.objective("Walk the yard and see it as it was", d.point("e1a"));
        await d.interact({ x: 5, z: 6.8, radius: 2.6, prompt: "Look closer" });
        await d.vessan("Rail worker · raw audio", "", RAW.yard);
        await d.say("Aren", "No uniform. A railway jacket. That's a hunting rifle older than me.");
        d.objective("Walk the yard and see it as it was", d.point("grain"));
        await d.interact({
          ...d.point("grain"),
          radius: 2.6,
          prompt: "Look closer",
        });
        await d.vessan("Farmer · raw audio", "", RAW.wagons);
        await d.say("Aren", "Farmers. Loading the winter grain. They were guarding food.");
        d.state.atLeastDoubt(70);
        if (d.state.doubt > 79) d.state.setDoubt(79);
        d.objective("Go to the shed", d.point("shedDoor"));
        await d.interact({
          x: boy.position.x,
          z: boy.position.z,
          radius: 2.4,
          prompt: "Look at him",
        });
        d.lock(true);
        d.player.object.visible = false;
        d.cinematic({ x: -5.6, y: 1.6, z: -27.9 }, { x: -2.5, y: 1.15, z: -29.2 });
        await d.wait(1);
        await d.vessan("Boy · raw audio", "", RAW.boy);
        await d.say("Aren", "He's fifteen. Maybe. That's not a weapon. It's a radio.");
        if (d.state.flag(FLAGS.act1FiredYourself)) await d.say("Aren", "Vigil said hostile, and I pulled the trigger. I didn't even look.");
        else await d.say("Aren", "Vigil fired, and I let it. I didn't even look.");
        await d.wait(1.5);
        await d.fade(1, 1.4);
        d.player.object.visible = true;
        d.release();
        d.lock(false);
      },
    },
  ],
  next: () => ({ chapter: "act3", step: "brother" }),
};
