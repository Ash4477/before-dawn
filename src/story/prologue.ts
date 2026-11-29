import type { ChapterDef, Director } from "../core/director";
import type { Actor } from "../core/actor";
import { BootScreen } from "../ui/boot";
import { buildRailYard } from "../world/railYard";
import { at, CAST } from "./cast";

/**
 * Prologue — Boot. The helmet seals and Vigil switches on for the first time.
 * It reads Aren's file, plays him "motivational context" (his brother's
 * funeral, Ostra burning, what the Vessans are, the poster he enlisted
 * under), then shows him the enemy the way it will show them from now on:
 * as monsters. About a minute and a half; hold to skip.
 */

const SKIP = Symbol("skip");

/** The start-up log, as it types onto the glass. */
const SYSTEMS: [string, string][] = [
  ["VIGIL 4.2 · CONCORD DEFENCE NETWORK", ""],
  ["HELMET SEAL ............", "OK"],
  ["OPTICS .................", "OK"],
  ["AUDIO FILTER ...........", "OK"],
  ["UPLINK .................", "100%"],
];

export const prologue: ChapterDef = {
  id: "prologue",
  build: (scene, opts) => buildRailYard(scene, opts, "night"),
  ambience: "rain",
  steps: [
    {
      id: "boot",
      spawn: "start",
      async run(d) {
        d.lock(true);
        d.armed(true);
        d.hud.setGameplayVisible(false);
        const boot = new BootScreen(d.hud.root, () => d.sfx.tick(), d.hud.touch);
        try {
          await bootUp(d, boot);
        } catch (e) {
          if (e !== SKIP) throw e;
        } finally {
          boot.dispose();
        }
        d.hud.setGameplayVisible(true);
        d.release();
        d.lock(false);
      },
    },
  ],
  next: () => "act1",
};

async function bootUp(d: Director, boot: BootScreen): Promise<void> {
  /** Waits, unless the player holds to skip (then the whole sequence ends). */
  const wait = async (seconds: number) => {
    await Promise.race([d.wait(seconds), boot.skipped]);
    if (boot.isSkipped) throw SKIP;
  };
  /** Vigil says it on the glass and out loud; the wait covers whichever runs longer. */
  const say = (text: string) => Math.max(boot.say(text), d.voice(text) + 0.6);
  const heartbeat = async (beats: number, bpm: number) => {
    for (let i = 0; i < beats; i++) {
      d.sfx.heartbeat();
      await wait(60 / bpm);
    }
  };

  // Dark. Breathing inside the helmet, then the seal.
  await wait(1.2);
  d.sfx.breath();
  await wait(2.9);
  d.sfx.breath();
  await wait(2.7);
  d.sfx.seal();
  d.shake(0.35);
  boot.glitch();
  await wait(1.3);

  // Power, the start-up log, the reticle calibrating.
  d.sfx.powerUp();
  await wait(1.1);
  for (const [text, ok] of SYSTEMS) await wait(boot.line(text, { ok }) + 0.2);
  boot.setReticle("calibrating");
  await wait(boot.line("CALIBRATING TARGET RECOGNITION ...") + 1.6);
  boot.setReticle("locked");
  d.sfx.checkpoint();
  await wait(boot.line("TARGET RECOGNITION .....", { ok: "ONLINE" }) + 0.6);

  // Biometrics: it reads him.
  boot.setHeartRate(96);
  void heartbeat(4, 96).catch(() => undefined);
  await wait(boot.line("IDENTITY: KOL, AREN · SERGEANT, 3RD RIFLES") + 0.4);
  await wait(boot.line("HEART RATE ............", { ok: "96 · ELEVATED" }) + 0.4);
  await wait(boot.line("NEXT OF KIN: KOL, DANIEL · DECEASED", { warn: true }) + 0.8);
  await wait(say("Hello, Aren. I've read your file."));
  await wait(say("Your heart rate is elevated. That's all right. Let me give you some context."));
  boot.hideVoice();
  boot.clearLog();
  boot.setReticle("off");
  boot.setHeartRate(0);

  // Motivational context: what it wants him to remember.
  const context: [Parameters<BootScreen["showContext"]>[0], string, string][] = [
    ["funeral", "MOTIVATIONAL CONTEXT 1/4 · PERSONNEL ARCHIVE", "Daniel Kol, 24. Buried in Ostra. You were nineteen."],
    ["ostra", "MOTIVATIONAL CONTEXT 2/4 · OSTRA BUS DEPOT", "Forty-one dead. The Vessan insurgency claimed it the same night."],
    ["crowd", "MOTIVATIONAL CONTEXT 3/4 · THREAT PROFILE", "They look like people. They are not. I will show you what they are."],
    ["poster", "MOTIVATIONAL CONTEXT 4/4 · ENLISTMENT RECORD", "You enlisted two weeks after the funeral. You wanted to protect people."],
  ];
  for (const [image, head, caption] of context) {
    d.sfx.glitch();
    await wait(boot.showContext(image, head, caption));
    boot.hideContext();
    await wait(0.6);
  }
  await wait(say("I'll show you who to protect."));
  boot.hideVoice();

  // The glass clears onto the rail yard, and Vigil shows him the enemy.
  const monsters: Actor[] = [
    d.spawn(at(CAST.railWorker, { x: -2.6, z: 22.8 }, { yaw: Math.PI + 0.2 })),
    d.spawn(at(CAST.woman, { x: 0.2, z: 21.6 }, { yaw: Math.PI, tag: "hostile" })),
    d.spawn(at(CAST.man, { x: 2.8, z: 23.2 }, { yaw: Math.PI - 0.25, tag: "hostile" })),
  ];
  for (const m of monsters) m.labelOverride = "INSURGENT · SIMULATED";
  boot.line("TRAINING OVERLAY ·", { ok: "SIMULATION" });
  d.hud.setGameplayVisible(true);
  boot.setClear(1, 2.6);
  await wait(3.4);
  await wait(say("Vessan insurgents. From now on, I mark every one of them for you."));
  await wait(say("You will never have to wonder who they are."));
  boot.hideVoice();
  boot.glitch();
  d.sfx.glitch();
  for (const m of monsters) d.remove(m);
  boot.line("TRAINING OVERLAY .......", { ok: "CLOSED" });
  await wait(1.4);
  await wait(say("Welcome to Vessa, Sergeant."));
}
