/**
 * Global story state for Before Dawn.
 *
 * Doubt (0–100) drives the visor breakdown. Trust tracks how Lena and Theo
 * feel about Aren and gates help in Act 4 and the endings. Flags record
 * choices. Chapter + step say where the player resumes. See the design doc,
 * "Core mechanic" and "Choices, consequences and endings".
 */

export type TrustLevel = "low" | "medium" | "high";
export type Companion = "lena" | "theo";
export type VisorStage = "clean" | "flicker" | "fracture" | "broken";

export const CHAPTERS = ["prologue", "act1", "act2", "act3", "memory", "act4", "tower", "finale"] as const;
export type ChapterId = (typeof CHAPTERS)[number];

export function isChapterId(value: unknown): value is ChapterId {
  return typeof value === "string" && (CHAPTERS as readonly string[]).includes(value);
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface StateSnapshot {
  doubt: number;
  trust: Record<Companion, TrustLevel>;
  /** The chapter being played. */
  chapter: ChapterId;
  /** The step (checkpoint) inside the chapter to resume from, or null for its start. */
  step: string | null;
  /** One-off story facts, e.g. "act2.lenaHidden". */
  flags: Record<string, boolean>;
}

export type StateEvent =
  | { type: "doubt"; value: number; stage: VisorStage; previousStage: VisorStage }
  | { type: "trust"; who: Companion; value: TrustLevel }
  | { type: "checkpoint"; chapter: ChapterId; step: string | null }
  | { type: "flag"; name: string; value: boolean }
  | { type: "reset" }
  | { type: "load" };

type Listener = (event: StateEvent) => void;

const TRUST_ORDER: TrustLevel[] = ["low", "medium", "high"];

/** Visor stage thresholds from the design doc. */
export function visorStageFor(doubt: number): VisorStage {
  if (doubt >= 80) return "broken";
  if (doubt >= 50) return "fracture";
  if (doubt >= 25) return "flicker";
  return "clean";
}

export function defaultSnapshot(): StateSnapshot {
  return {
    doubt: 0,
    trust: { lena: "medium", theo: "medium" },
    chapter: "prologue",
    step: null,
    flags: {},
  };
}

export class GameState {
  private data: StateSnapshot;
  private listeners = new Set<Listener>();

  constructor(initial: StateSnapshot = defaultSnapshot()) {
    this.data = structuredClone(initial);
  }

  get doubt(): number {
    return this.data.doubt;
  }

  get visorStage(): VisorStage {
    return visorStageFor(this.data.doubt);
  }

  get chapter(): ChapterId {
    return this.data.chapter;
  }

  get step(): string | null {
    return this.data.step;
  }

  trust(who: Companion): TrustLevel {
    return this.data.trust[who];
  }

  flag(name: string): boolean {
    return this.data.flags[name] === true;
  }

  /** Sets Doubt, clamped to 0–100 and rounded to whole numbers. */
  setDoubt(value: number): void {
    const next = Math.round(Math.min(100, Math.max(0, value)));
    if (next === this.data.doubt) return;
    const previousStage = this.visorStage;
    this.data.doubt = next;
    this.emit({ type: "doubt", value: next, stage: this.visorStage, previousStage });
  }

  addDoubt(amount: number): void {
    this.setDoubt(this.data.doubt + amount);
  }

  /** Raises Doubt to at least `value`. Story beats use this so they never lower it. */
  atLeastDoubt(value: number): void {
    if (this.data.doubt < value) this.setDoubt(value);
  }

  setTrust(who: Companion, value: TrustLevel): void {
    if (this.data.trust[who] === value) return;
    this.data.trust[who] = value;
    this.emit({ type: "trust", who, value });
  }

  /** Moves Trust one step up (+1) or down (-1), stopping at low and high. */
  shiftTrust(who: Companion, steps: number): void {
    const index = TRUST_ORDER.indexOf(this.data.trust[who]);
    const next = Math.min(TRUST_ORDER.length - 1, Math.max(0, index + Math.sign(steps)));
    this.setTrust(who, TRUST_ORDER[next]!);
  }

  setFlag(name: string, value = true): void {
    if (this.flag(name) === value) return;
    this.data.flags[name] = value;
    this.emit({ type: "flag", name, value });
  }

  /** Records where the player resumes. Saving listens for this. */
  reachCheckpoint(chapter: ChapterId, step: string | null): void {
    if (this.data.chapter === chapter && this.data.step === step) return;
    this.data.chapter = chapter;
    this.data.step = step;
    this.emit({ type: "checkpoint", chapter, step });
  }

  reset(): void {
    this.data = defaultSnapshot();
    this.emit({ type: "reset" });
  }

  /** Replaces everything, e.g. to rewind a failed step to how it began. */
  load(snapshot: StateSnapshot): void {
    this.data = structuredClone(snapshot);
    this.emit({ type: "load" });
  }

  snapshot(): StateSnapshot {
    return structuredClone(this.data);
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: StateEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
