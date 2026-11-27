import * as THREE from "three";
import type { Actor } from "../core/actor";
import type { ChapterDef, Director } from "../core/director";
import { FLAGS, theoTrustForHospital } from "../game/rules";
import { buildDunmar } from "../world/dunmar";
import { at, CAST, placeBeside, walkBeside } from "./cast";

/**
 * Act 2 — The Crack. Sneak through Dunmar to a "weapons depot" that is a
 * field hospital. The first visor flicker, Lena and the child (Choice A),
 * the letters, and Dace's order to burn it (Choice B).
 */

let theo: Actor | null = null;

/** Patients on the hospital beds. */
function patients(d: Director): Actor[] {
  const beds = [
    { x: -6.4, z: -29.5 },
    { x: -6.4, z: -27.5 },
    { x: -6.4, z: -25.5 },
    { x: -6.4, z: -23.5 },
    { x: -1.6, z: -29.6 },
    { x: -1.6, z: -27.4 },
  ];
  return beds.map((b, i) =>
    d.spawn(at(i % 3 === 1 ? CAST.man : CAST.patient, { x: b.x - 0.6, z: b.z }, { pose: "lie", yaw: -Math.PI / 2, tag: "civilian" })),
  );
}

/** The hospital burning: fires along the roof and at the door, smoke over the street. */
function fire(d: Director): void {
  if (d.world.fire) {
    for (const [x, y, z, s, light] of [
      // On the ridge (9.4 m) and down the street-side slope of the roof, and in the doorway.
      [-4, 9.2, -26, 2.2, false],
      [2, 9.3, -26, 2.6, true],
      [-1, 6.8, -23.6, 2.0, false],
      [5.5, 7.2, -24, 1.8, false],
      [0.2, 0.3, -20.6, 1.4, true],
    ] as const)
      d.world.fire(x, y, z, s, light);
    return;
  }
  const light = new THREE.PointLight(0xff7a2a, 40, 30, 1.4);
  light.position.set(0, 5, -26);
  d.world.root.add(light);
  const mat = new THREE.MeshBasicMaterial({ color: 0xff8a30, transparent: true, opacity: 0.75 });
  const flames: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2.4, 5), mat);
    f.position.set(-6 + i * 2, 4.4, -26 + Math.sin(i) * 3);
    d.world.root.add(f);
    flames.push(f);
  }
  let t = 0;
  const root = d.world.root;
  const tick = () => {
    t += 0.05;
    light.intensity = 32 + Math.sin(t * 7) * 8 + Math.random() * 6;
    flames.forEach((f, i) => (f.scale.y = 0.8 + 0.3 * Math.sin(t * 5 + i)));
    // Stops when the chapter's world is taken down.
    if (root.parent) requestAnimationFrame(tick);
  };
  tick();
}

async function lenaScene(d: Director): Promise<void> {
  const lena = d.spawn(at(CAST.lena, d.point("lenaSpot"), { pose: "kneel", yaw: -Math.PI / 2 }));
  lena.labelOverride = "VALID TARGET";
  d.spawn(at(CAST.child, { x: 5.8, z: -29.8 }, { pose: "lie", yaw: -Math.PI / 2 }));
  d.lock(true);
  d.cinematic({ x: 4.0, y: 1.9, z: -24.6 }, { x: 5.6, y: 0.8, z: -28.8 });
  await d.wait(0.6);
  d.reveal(lena, 1.5);
  await d.say("Lena", "Please. He's eight. It's a fever, that's all. He can't be moved.");
  await d.say("Theo", "Sarge? You find anything back there?");
  await d.vigil("Hostile medic. Report and detain.");
  const pick = await d.choice("A medic is hiding a sick child. Theo is waiting for your answer.", [
    { label: "Hide her", detail: "Tell Theo the room is empty" },
    { label: "Report her", detail: "Call it in. Vigil approves." },
  ]);
  if (pick === 0) {
    d.state.setFlag(FLAGS.lenaHidden);
    d.state.setTrust("lena", "high");
    d.state.addDoubt(6);
    await d.say("Aren", "Clear! Just supplies back here.");
    await d.say("Lena", "Thank you. I'm Lena. I won't forget this.");
  } else {
    d.state.setFlag(FLAGS.lenaReported);
    d.state.setTrust("lena", "low");
    d.state.addDoubt(3);
    await d.say("Aren", "Theo. One back here. A medic.");
    await d.vigil("Good. Detainee logged.");
    lena.setPose("stand");
    lena.labelOverride = "DETAINED";
    await d.say("Lena", "You know what this place is. You know.");
    void lena.moveTo(0, -20.5, 1.6).then(() => d.remove(lena));
  }
  d.release();
  d.lock(false);
}

async function letters(d: Director): Promise<void> {
  await d.inspect(
    {
      kind: "Letters on the table",
      title: "Letters to Concord sons",
      body: [
        "“Mother, they tell us Dunmar is full of terrorists. I told them you only grow barley. Write soon. — Pavel, 3rd Concord Infantry”",
        "“Pavel, we are well. The soldiers came again. Please don't believe what they tell you about us.”",
        "Same language. Same names. A stack of replies was never sent: [[the post office was shelled in the spring.]]",
      ],
      redaction: "ENEMY PROPAGANDA",
      line: "Aren: Pavel. There's a Pavel in second platoon.",
    },
    { doubt: 6, resistDoubt: 5 },
  );
}

export const act2: ChapterDef = {
  id: "act2",
  build: buildDunmar,
  ambience: "rain",
  setup(d) {
    theo = d.spawnKeep(at(CAST.theo, d.point("theoStart")));
    walkBeside(d, theo);
  },
  beforeStep(d) {
    if (theo) {
      placeBeside(d, theo);
      walkBeside(d, theo);
    }
    d.armed(false);
  },
  steps: [
    {
      id: "edge",
      spawn: "start",
      async run(d) {
        void d.titleCard("ACT 2", "The Crack");
        const g1 = d.spawn(at(CAST.militiaLantern, { x: -3.5, z: 18 }));
        d.patrol(g1, [
          { x: -3.5, z: 18, wait: 2.2 },
          { x: 3.5, z: 18, wait: 2.2 },
        ]);
        const g2 = d.spawn(at(CAST.militia, { x: -17.5, z: 24 }));
        d.patrol(g2, [
          { x: -17.5, z: 26, wait: 1.5 },
          { x: -17.5, z: 3, wait: 1.5 },
        ]);
        const g3 = d.spawn(at(CAST.militia, { x: 17.5, z: 2 }));
        d.patrol(
          g3,
          [
            { x: 17.5, z: 2, wait: 3 },
            { x: 17.5, z: 12, wait: 3 },
          ],
          { range: 9, fovDeg: 60 },
        );
        await d.say(
          "Captain Dace",
          "Dunmar. The depot's at the north end of the village. Militia patrols. Don't engage. Nobody fires a shot until I say so.",
          { radio: true },
        );
        d.stealth(true);
        await d.vigil("Stealth protocol. Stay out of their sight lines.");
        d.objective(
          d.hud.touch
            ? "Sneak to the village square. Stay out of the lights (CROUCH helps)"
            : "Sneak to the village square. Stay out of the lights (crouch: C)",
          d.point("squareEdge"),
        );
        await d.say("Theo", "Quiet as mice. Your lead.");
        await d.reach(d.point("squareEdge"), 3.5);
      },
    },
    {
      id: "square",
      spawn: "squareEdge",
      async run(d) {
        const woman = d.spawn(at(CAST.woman, d.point("well"), { yaw: Math.PI / 2, speed: 1.1 }));
        await d.say("Theo", "Someone at the well. Get down.");
        await d.vigil("Hostile. Do not engage. Let it pass.");
        d.lock(true);
        d.cinematic({ x: 2.6, y: 2.6, z: 9.5 }, { x: 0.8, y: 1.1, z: 1 });
        await d.wait(1.2);
        d.reveal(woman, 1.4);
        d.state.atLeastDoubt(30);
        await d.wait(1.4);
        await d.vigil("Display error. Ignore.");
        await d.say("Aren", "She's carrying water.");
        await d.say("Theo", "What?");
        await d.say("Aren", "...Nothing.");
        void woman.moveTo(d.point("womanHome").x, d.point("womanHome").z).then(() => d.remove(woman));
        d.release();
        d.lock(false);
        d.checkpoint();

        const g4 = d.spawn(at(CAST.militiaLantern, { x: -5, z: -16.5 }));
        d.patrol(g4, [
          { x: -5, z: -16.5, wait: 2.5 },
          { x: 5, z: -16.5, wait: 2.5 },
        ]);
        const g5 = d.spawn(at(CAST.militia, { x: 9, z: -4 }));
        d.patrol(
          g5,
          [
            { x: 9, z: -4, wait: 2.5 },
            { x: 9, z: -5, wait: 2.5 },
          ],
          { range: 9, fovDeg: 60 },
        );
        g5.faceYawNow(Math.PI * 0.75);
        d.stealth(true);
        d.objective("Get inside the depot at the north end", d.point("hospitalDoor"));
        await d.reach({ x: 0, z: -21.5 }, 1.6);
        d.stealth(false);
      },
    },
    {
      id: "hospital",
      spawn: "inside",
      async run(d) {
        patients(d);
        d.lock(true);
        d.cinematic({ x: 1.5, y: 2.4, z: -21.8 }, { x: -4, y: 0.6, z: -27 });
        await d.wait(1);
        await d.say("Theo", "This is... it's a hospital.");
        await d.say("Theo", "Ha. Some depot.");
        await d.vigil("Enemy medical units are valid targets.");
        d.state.atLeastDoubt(38);
        d.release();
        d.lock(false);

        // Remembered in flags, so a restart doesn't ask the same questions twice.
        let sawLena = d.state.flag(FLAGS.lenaHidden) || d.state.flag(FLAGS.lenaReported);
        let readLetters = d.state.flag("act2.readLetters");
        while (!sawLena || !readLetters) {
          d.objective(
            !sawLena && !readLetters ? "Search the depot" : !sawLena ? "Check behind the curtain" : "Read the letters on the table",
            !sawLena ? d.point("curtain") : d.point("letters"),
          );
          const options = [
            ...(!sawLena ? [{ ...d.point("curtain"), radius: 1.8, prompt: "Look behind the curtain" }] : []),
            ...(!readLetters ? [{ ...d.point("letters"), radius: 1.6, prompt: "Read the letters" }] : []),
          ];
          const i = await d.interactAny(options);
          const picked = options[i]!.prompt;
          if (picked.startsWith("Look")) {
            await lenaScene(d);
            sawLena = true;
          } else {
            await letters(d);
            d.state.setFlag("act2.readLetters");
            readLetters = true;
          }
          d.checkpoint();
        }
      },
    },
    {
      id: "orders",
      spawn: "inside",
      async run(d) {
        const beds = patients(d);
        if (d.state.flag(FLAGS.lenaHidden)) {
          const lena = d.spawn(at(CAST.lena, d.point("lenaSpot"), { pose: "kneel", yaw: -Math.PI / 2 }));
          lena.labelOverride = "VALID TARGET";
        }
        await d.say("Captain Dace", "Kol. Report.", { radio: true });
        await d.say("Aren", "Captain, it's a field hospital. Patients. No weapons.");
        await d.say("Captain Dace", "It's a depot that happens to have beds in it. Burn it and fall back to the trucks.", { radio: true });
        await d.vigil("Order received. Incendiaries authorized.");
        await d.say("Theo", "Sarge...?");

        const pick = await d.choice("Dace has ordered you to burn the hospital.", [
          { label: "Obey", detail: "Orders are orders. Burn it." },
          { label: "Stall", detail: "Tell Dace the building is unsafe. Buy time." },
          { label: "Evacuate", detail: "Get the patients out the back first." },
        ]);
        const choice = (["obey", "stall", "evacuate"] as const)[pick]!;
        d.state.setTrust("theo", theoTrustForHospital(choice));

        if (choice === "obey") {
          d.state.setFlag(FLAGS.hospitalObeyed);
          d.state.addDoubt(4);
          await d.say("Aren", "Copy.");
          await d.say("Theo", "...Copy.");
        } else if (choice === "stall") {
          d.state.setFlag(FLAGS.hospitalStalled);
          d.state.addDoubt(6);
          await d.say("Aren", "Captain, there are gas tanks in here. I need twenty minutes to clear it safely.", { radio: true });
          await d.say("Captain Dace", "You have ten.", { radio: true });
          await d.say("Theo", "Ten minutes. Some of them can walk. Go, go!");
          const back = d.point("backDoor");
          for (const p of beds.slice(1, 4)) {
            p.setPose("stand");
            void p
              .moveTo(back.x, back.z + 1, 1.5)
              .then(() => p.moveTo(back.x, back.z - 6))
              .then(() => d.remove(p));
          }
          await d.wait(4);
        } else {
          d.state.setFlag(FLAGS.hospitalEvacuated);
          d.state.addDoubt(10);
          await d.say("Aren", "Theo. Help me get them out the back. Quietly.");
          await d.say("Theo", "Yes. Yes, okay.");
          const steps = [
            { label: "LIFT", mode: "mash" as const, count: 5, seconds: 3 },
            { label: "CARRY", mode: "hold" as const, seconds: 1.6 },
            { label: "OUT THE BACK", mode: "press" as const, seconds: 2.4 },
          ];
          const back = d.point("backDoor");
          for (let i = 0; i < beds.length; i++) {
            const p = beds[i]!;
            if (i < steps.length) await d.qte(steps[i]!);
            p.setPose("stand");
            void p
              .moveTo(back.x, back.z + 1, 1.8)
              .then(() => p.moveTo(back.x, back.z - 7))
              .then(() => d.remove(p));
            await d.wait(i < steps.length ? 0.4 : 0.25);
          }
          if (d.state.flag(FLAGS.lenaHidden)) await d.say("Lena", "I'll take them to the tree line. Go!");
          await d.wait(2.5);
        }
        await d.fade(1, 0.8);
      },
    },
    {
      id: "after",
      spawn: "outsideAfter",
      async run(d) {
        fire(d);
        d.lock(true);
        d.cinematic({ x: 3, y: 2.2, z: -11 }, { x: 0, y: 3, z: -26 }, true);
        await d.fade(0, 1);
        await d.wait(1.5);
        await d.vigil("Objective complete.");
        await d.say("Theo", "We're the good guys. Right?");
        await d.wait(1.5);
        d.state.atLeastDoubt(50);
        await d.vigil("Integrity... nominal.");
        await d.fade(1, 1.5);
        d.release();
        d.lock(false);
      },
    },
  ],
  next: () => "act3",
};
