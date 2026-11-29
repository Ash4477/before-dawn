import type * as THREE from "three";
import type { Ambience, Sfx } from "../engine/audio";
import type { Player } from "../engine/player";
import type { Preferences } from "../game/settings";
import type { ChapterId, GameState } from "../game/state";
import type { Ending } from "../game/rules";
import type { Hud, InspectCard, InspectResult, Slide } from "../ui/hud";
import type { Point, World, WorldOptions } from "../world/kit";
import type { Actor, ActorSpec, PatrolPoint } from "./actor";
import type { Visor, VisorMode } from "./visor";

/**
 * The story-scripting API. Chapters are written as async functions that
 * await these calls, so a scene reads top to bottom like a script:
 *
 *   await d.say("Theo", "Quiet tonight.");
 *   const i = await d.choice("Lena is hiding a child.", [{ label: "Hide her" }, { label: "Report her" }]);
 *
 * Every pending call belongs to the current step. If the player is spotted
 * or killed, the step is thrown away and restarted from its checkpoint.
 */

/** Thrown to restart the current step (spotted, killed, or chosen from the menu). */
export class Restart extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Thrown by `d.goto` to jump to another chapter mid-step (e.g. into the Act 3 memory). */
export class Goto extends Error {
  constructor(
    readonly chapter: ChapterId,
    readonly step: string | null,
  ) {
    super(`goto ${chapter}`);
  }
}

/** Where a chapter leads: another chapter (optionally at a step), or an ending. */
export type NextChapter = ChapterId | { chapter: ChapterId; step: string | null } | { ending: Ending };

/** Thrown to leave the chapter without finishing it (quit to title, jump). */
export class Quit extends Error {
  constructor() {
    super("quit");
  }
}

export interface StepDef {
  id: string;
  /** World point where the player starts this step. */
  spawn: string;
  run(d: Director): Promise<void>;
}

export interface ChapterDef {
  id: ChapterId;
  build(scene: THREE.Scene, opts: WorldOptions): World;
  ambience: Ambience;
  visor?: VisorMode;
  /** Runs once each time the chapter is entered (fresh or resumed), before its first step. */
  setup?(d: Director): void | Promise<void>;
  /** Runs at the start of every step attempt, e.g. to put Theo back beside the player. */
  beforeStep?(d: Director, stepId: string): void;
  steps: StepDef[];
  /** Which chapter comes next, or an ending. */
  next(d: Director): NextChapter;
}

export interface InteractOptions {
  x: number;
  z: number;
  radius?: number;
  prompt: string;
}

/** What the engine exposes to scripts. Implemented by the engine. */
export interface Director {
  readonly state: GameState;
  readonly prefs: Preferences;
  readonly world: World;
  readonly player: Player;
  readonly hud: Hud;
  readonly sfx: Sfx;
  readonly visor: Visor;
  readonly chapter: ChapterId;

  point(name: string): Point;

  // People
  spawn(spec: ActorSpec): Actor;
  /** Like spawn, but lives for the whole chapter instead of one step. */
  spawnKeep(spec: ActorSpec): Actor;
  remove(actor: Actor): void;
  patrol(actor: Actor, points: PatrolPoint[], vision?: { range: number; fovDeg: number }): void;

  // Talking
  say(speaker: string, text: string, opts?: { radio?: boolean; seconds?: number }): Promise<void>;
  /** Vigil speaks; its lines glitch as it breaks down. */
  vigil(text: string): Promise<void>;
  /** Plays Vigil's recorded voice for a line without a subtitle; returns its length in seconds (0 if none). */
  voice(text: string): number;
  /**
   * A Vessan speaks. Through a working visor, Vigil "translates" it into
   * `threat`; as the uplink fails the translation breaks up; without the
   * filter you read what they really said.
   */
  vessan(speaker: string, threat: string, real: string, opts?: { seconds?: number }): Promise<void>;
  choice(prompt: string, options: { label: string; detail?: string }[]): Promise<number>;

  // Challenges
  qte(opts: { label: string; mode?: "press" | "hold" | "mash"; seconds?: number; count?: number }): Promise<boolean>;
  timing(opts: { label: string; hits?: number; speed?: number; zone?: number; seconds?: number }): Promise<boolean>;
  keypad(code: string, hint: string): Promise<boolean>;
  /** Shows evidence. Raises Doubt by `doubt`, plus `resistDoubt` if the player resists Vigil's redaction. */
  inspect(card: InspectCard, effect?: { doubt?: number; resistDoubt?: number }): Promise<InspectResult>;

  // Flow
  objective(text: string | null, marker?: Point | null): void;
  wait(seconds: number): Promise<void>;
  until(predicate: () => boolean): Promise<void>;
  /** Resolves when the player is within `radius` of a point. */
  reach(p: Point, radius?: number): Promise<void>;
  /** Shows a prompt near a point; resolves when the player uses it. */
  interact(opts: InteractOptions): Promise<void>;
  /** Several interactions at once; resolves with the index used. */
  interactAny(options: InteractOptions[]): Promise<number>;
  /** Restarts the step with a message. */
  fail(reason: string): never;
  /** Saves progress mid-step: a restart now resumes with the current story state. */
  checkpoint(): void;
  /** Leaves this chapter for another one right now. */
  goto(chapter: ChapterId, step?: string | null): never;

  /** Jolts the first-person view (a blast, a blow). */
  shake(amount: number): void;
  /** Sets the visor's network uplink (0..1), easing there over `seconds`. */
  uplink(level: number, seconds?: number): void;

  // Player and camera
  lock(locked: boolean): void;
  armed(armed: boolean): void;
  stealth(on: boolean): void;
  combat(on: boolean): void;
  teleport(p: Point): void;
  cinematic(from: { x: number; y: number; z: number }, lookAt: { x: number; y: number; z: number }, snap?: boolean): void;
  release(): void;

  // Presentation
  fade(to: 0 | 1, seconds?: number): Promise<void>;
  titleCard(title: string, subtitle: string): Promise<void>;
  slides(list: Slide[]): Promise<void>;
  reveal(actor: Actor, seconds: number): void;
  setDawn(t: number): void;
  alarm(on: boolean): void;
  ambience(kind: Ambience): void;
  toast(text: string, seconds?: number): void;
}
