import { describe, expect, it } from "vitest";
import { act4Options, pellConvinced, resolveEnding, theoStandsWithAren, theoTrustForHospital } from "../src/game/rules";
import { parseProfile, parseSettings } from "../src/game/settings";

describe("ending rules from the design doc", () => {
  it("maps the hospital choice to Theo's trust", () => {
    expect(theoTrustForHospital("obey")).toBe("low");
    expect(theoTrustForHospital("stall")).toBe("medium");
    expect(theoTrustForHospital("evacuate")).toBe("high");
  });

  it("puts Theo beside Aren on high trust, or medium trust with the prisoners freed", () => {
    expect(theoStandsWithAren("high", false)).toBe(true);
    expect(theoStandsWithAren("medium", true)).toBe(true);
    expect(theoStandsWithAren("medium", false)).toBe(false);
    expect(theoStandsWithAren("low", true)).toBe(false);
  });

  it("resolves the three endings", () => {
    expect(resolveEnding(false, true)).toBe("deserter");
    expect(resolveEnding(false, false)).toBe("deserter");
    expect(resolveEnding(true, true)).toBe("clear-dawn");
    expect(resolveEnding(true, false)).toBe("last-signal");
  });

  it("allows only two of the three Act 4 objectives", () => {
    expect(act4Options(false, false)).toMatchObject({ done: 0, dawn: false, canLeaveForTower: true });
    expect(act4Options(true, false)).toMatchObject({ canFreePrisoners: false, canSabotageGuns: true, canLeaveForTower: true });
    expect(act4Options(true, true)).toMatchObject({ dawn: true, canSabotageGuns: false, canLeaveForTower: false });
  });

  it("convinces Pell with Lena's word or 2 of 3 right answers", () => {
    expect(pellConvinced(true, 0)).toBe(true);
    expect(pellConvinced(false, 2)).toBe(true);
    expect(pellConvinced(false, 1)).toBe(false);
  });
});

describe("settings and profile", () => {
  it("falls back to defaults on bad input", () => {
    expect(parseSettings("{nope").difficulty).toBe("soldier");
    // An old saved default of "story" becomes Soldier; a chosen Story stays.
    expect(parseSettings(JSON.stringify({ difficulty: "story" })).difficulty).toBe("soldier");
    expect(parseSettings(JSON.stringify({ difficulty: "story", difficultyChosen: true })).difficulty).toBe("story");
    const s = parseSettings(JSON.stringify({ difficulty: "soldier", sensitivity: 99, volume: -1, quality: "ultra", brightness: 5 }));
    expect(s).toMatchObject({ difficulty: "soldier", sensitivity: 2, volume: 0, quality: "auto", brightness: 1.8 });
    expect(parseSettings(null).brightness).toBe(1);
  });

  it("keeps only known chapters and endings", () => {
    const p = parseProfile(JSON.stringify({ unlocked: ["act2", "act99", "act2"], endingsSeen: ["deserter", "bad"] }));
    expect(p.unlocked).toEqual(["prologue", "act2"]);
    expect(p.endingsSeen).toEqual(["deserter"]);
  });
});
