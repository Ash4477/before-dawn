import { isChapterId, type ChapterId } from "./state";
import type { KeyValueStore } from "./save";
import type { Ending } from "./rules";

export type Difficulty = "story" | "soldier";
export type Quality = "auto" | "low" | "high";

export interface Settings {
  /** Story: combat can't kill you and stealth is more forgiving. Soldier (default): the design's intended challenge. */
  difficulty: Difficulty;
  /** The player picked the difficulty themselves (an untouched old "story" default becomes Soldier). */
  difficultyChosen: boolean;
  /** Quick-time events complete themselves (accessibility). */
  qteAuto: boolean;
  subtitlesLarge: boolean;
  /** Look speed multiplier, 0.4–2. */
  sensitivity: number;
  invertY: boolean;
  quality: Quality;
  volume: number;
  /** Exposure multiplier, 0.6–1.8 (night scenes are dark; screens differ). */
  brightness: number;
}

/** Things that outlive a single playthrough. */
export interface Profile {
  unlocked: ChapterId[];
  endingsSeen: Ending[];
}

export const SETTINGS_KEY = "before-dawn.settings";
export const PROFILE_KEY = "before-dawn.profile";

export function defaultSettings(): Settings {
  return {
    difficulty: "soldier",
    difficultyChosen: false,
    qteAuto: false,
    subtitlesLarge: false,
    sensitivity: 1,
    invertY: false,
    quality: "auto",
    volume: 0.8,
    brightness: 1,
  };
}

export function parseSettings(text: string | null): Settings {
  const base = defaultSettings();
  if (!text) return base;
  try {
    const raw = JSON.parse(text) as Partial<Settings>;
    return {
      // Story only when the player chose it; earlier versions saved "story" as the default.
      difficulty: raw.difficulty === "story" && raw.difficultyChosen === true ? "story" : "soldier",
      difficultyChosen: raw.difficultyChosen === true,
      qteAuto: raw.qteAuto === true,
      subtitlesLarge: raw.subtitlesLarge === true,
      sensitivity: clampNumber(raw.sensitivity, 0.4, 2, base.sensitivity),
      invertY: raw.invertY === true,
      quality: raw.quality === "low" || raw.quality === "high" ? raw.quality : "auto",
      volume: clampNumber(raw.volume, 0, 1, base.volume),
      brightness: clampNumber(raw.brightness, 0.6, 1.8, base.brightness),
    };
  } catch {
    return base;
  }
}

export function parseProfile(text: string | null): Profile {
  const base: Profile = { unlocked: ["prologue"], endingsSeen: [] };
  if (!text) return base;
  try {
    const raw = JSON.parse(text) as Partial<Profile>;
    const unlocked = Array.isArray(raw.unlocked) ? raw.unlocked.filter(isChapterId) : [];
    const endings = Array.isArray(raw.endingsSeen)
      ? raw.endingsSeen.filter((e): e is Ending => e === "clear-dawn" || e === "last-signal" || e === "deserter")
      : [];
    return { unlocked: [...new Set<ChapterId>(["prologue", ...unlocked])], endingsSeen: [...new Set(endings)] };
  } catch {
    return base;
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** Reads and writes settings and profile. Never throws. */
export class Preferences {
  settings: Settings;
  profile: Profile;
  private listeners = new Set<() => void>();

  constructor(private store: KeyValueStore | null) {
    this.settings = parseSettings(this.read(SETTINGS_KEY));
    this.profile = parseProfile(this.read(PROFILE_KEY));
  }

  update(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    this.write(SETTINGS_KEY, this.settings);
    for (const l of this.listeners) l();
  }

  unlock(chapter: ChapterId): void {
    if (this.profile.unlocked.includes(chapter)) return;
    this.profile.unlocked.push(chapter);
    this.write(PROFILE_KEY, this.profile);
  }

  sawEnding(ending: Ending): void {
    if (this.profile.endingsSeen.includes(ending)) return;
    this.profile.endingsSeen.push(ending);
    this.write(PROFILE_KEY, this.profile);
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  private read(key: string): string | null {
    try {
      return this.store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    try {
      this.store?.setItem(key, JSON.stringify(value));
    } catch {
      // Storage full or blocked: settings still apply for this session.
    }
  }
}
