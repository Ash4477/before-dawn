/**
 * Global story state for Before Dawn.
 *
 * Doubt (0–100) drives the visor breakdown. Trust tracks how Lena and Theo
 * feel about Aren and gates help in Act 4 and the endings. See the design doc,
 * "Core mechanic" and "Choices, consequences and endings".
 */

export type TrustLevel = "low" | "medium" | "high";
export type Companion = "lena" | "theo";
export type VisorStage = "clean" | "flicker" | "fracture" | "broken";

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface StateSnapshot {
  doubt: number;
  trust: Record<Companion, TrustLevel>;
  /** Id of the last checkpoint reached, or null at a fresh start. */
  checkpoint: string | null;
  /** Where the player stands when they respawn at that checkpoint. */
  respawn: Vec3Like | null;
  respawnYaw: number;
  /** One-off story facts, e.g. "act2.lenaHidden". */
  flags: Record<string, boolean>;
}

export type StateEvent =
  | { type: "doubt"; value: number; stage: VisorStage; previousStage: VisorStage }
  | { type: "trust"; who: Companion; value: TrustLevel }
  | { type: "checkpoint"; id: string }
  | { type: "flag"; name: string; value: boolean }
  | { type: "reset" };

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
    checkpoint: null,
    respawn: null,
    respawnYaw: 0,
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

  get checkpoint(): string | null {
    return this.data.checkpoint;
  }

  get respawn(): Vec3Like | null {
    return this.data.respawn;
  }

  get respawnYaw(): number {
    return this.data.respawnYaw;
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

  reachCheckpoint(id: string, respawn: Vec3Like, yaw: number): void {
    if (this.data.checkpoint === id) return;
    this.data.checkpoint = id;
    this.data.respawn = { x: respawn.x, y: respawn.y, z: respawn.z };
    this.data.respawnYaw = yaw;
    this.emit({ type: "checkpoint", id });
  }

  reset(): void {
    this.data = defaultSnapshot();
    this.emit({ type: "reset" });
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
