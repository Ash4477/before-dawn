import { defaultSnapshot, isChapterId, type StateSnapshot, type TrustLevel } from "./state";

/**
 * Save format history:
 * - v1 (Foundation): doubt, trust, checkpoint, respawn, flags. Only the Rail Yard existed.
 * - v2: chapter + step replace checkpoint + respawn.
 * Bump when the format changes, and migrate in `parseSave`.
 */
export const SAVE_VERSION = 2;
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
  const s = (file.state ?? {}) as Partial<StateSnapshot> & { checkpoint?: unknown };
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

  // v1 saves were all in the Rail Yard, from before chapters existed: restart Act 1.
  if (file.version < 2) return { doubt, trust, flags, chapter: "act1", step: null };

  return {
    doubt,
    trust,
    flags,
    chapter: isChapterId(s.chapter) ? s.chapter : base.chapter,
    step: typeof s.step === "string" ? s.step : null,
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
  constructor(
    private store: KeyValueStore | null,
    private key = SAVE_KEY,
  ) {}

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
