import { defaultSnapshot, type StateSnapshot, type TrustLevel } from "./state";

/** Bump when the save format changes, and add a migration in `parseSave`. */
export const SAVE_VERSION = 1;
export const SAVE_KEY = "before-dawn.save";

export interface SaveFile {
  version: number;
  savedAt: string;
  state: StateSnapshot;
}

/** The subset of the Web Storage API we use, so tests can pass a fake. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const TRUST: TrustLevel[] = ["low", "medium", "high"];

function isVec(v: unknown): v is { x: number; y: number; z: number } {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return [o.x, o.y, o.z].every((n) => typeof n === "number" && Number.isFinite(n));
}

/**
 * Reads a save file defensively. Anything missing or malformed falls back to
 * the default, so a bad save never crashes the game. Returns null when the text
 * is not a save at all or comes from a newer version we cannot read.
 */
export function parseSave(text: string): StateSnapshot | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const file = raw as Partial<SaveFile>;
  if (typeof file.version !== "number" || file.version > SAVE_VERSION) return null;
  const s = (file.state ?? {}) as Partial<StateSnapshot>;
  const base = defaultSnapshot();

  const doubt = typeof s.doubt === "number" && Number.isFinite(s.doubt) ? Math.min(100, Math.max(0, Math.round(s.doubt))) : base.doubt;
  const trust = { ...base.trust };
  for (const who of ["lena", "theo"] as const) {
    const value = s.trust?.[who];
    if (value && TRUST.includes(value)) trust[who] = value;
  }
  const flags: Record<string, boolean> = {};
  if (s.flags && typeof s.flags === "object") {
    for (const [name, value] of Object.entries(s.flags)) if (typeof value === "boolean") flags[name] = value;
  }

  return {
    doubt,
    trust,
    checkpoint: typeof s.checkpoint === "string" ? s.checkpoint : null,
    respawn: isVec(s.respawn) ? { x: s.respawn.x, y: s.respawn.y, z: s.respawn.z } : null,
    respawnYaw: typeof s.respawnYaw === "number" && Number.isFinite(s.respawnYaw) ? s.respawnYaw : 0,
    flags,
  };
}

export function serializeSave(state: StateSnapshot, now = new Date()): string {
  const file: SaveFile = { version: SAVE_VERSION, savedAt: now.toISOString(), state };
  return JSON.stringify(file);
}

/** Browser storage that never throws (private mode, blocked storage, full quota). */
export function browserStore(): KeyValueStore | null {
  try {
    const store = window.localStorage;
    const probe = "__before-dawn-probe__";
    store.setItem(probe, "1");
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

export class SaveSystem {
  constructor(private store: KeyValueStore | null, private key = SAVE_KEY) {}

  get available(): boolean {
    return this.store !== null;
  }

  load(): StateSnapshot | null {
    if (!this.store) return null;
    try {
      const text = this.store.getItem(this.key);
      return text === null ? null : parseSave(text);
    } catch {
      return null;
    }
  }

  save(state: StateSnapshot): boolean {
    if (!this.store) return false;
    try {
      this.store.setItem(this.key, serializeSave(state));
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    try {
      this.store?.removeItem(this.key);
    } catch {
      // Nothing to do: storage is unavailable.
    }
  }
}
