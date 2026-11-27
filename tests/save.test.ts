import { describe, expect, it } from "vitest";
import { parseSave, SaveSystem, serializeSave, SAVE_VERSION, type KeyValueStore } from "../src/game/save";
import { defaultSnapshot, GameState } from "../src/game/state";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe("save files", () => {
  it("round-trips the game state", () => {
    const state = new GameState();
    state.setDoubt(42);
    state.setTrust("lena", "high");
    state.setFlag("act1.inspectedGrain");
    state.reachCheckpoint("act3", "records");

    const saves = new SaveSystem(memoryStore());
    expect(saves.save(state.snapshot())).toBe(true);
    expect(saves.load()).toEqual(state.snapshot());
  });

  it("falls back to defaults for bad fields", () => {
    const text = JSON.stringify({
      version: SAVE_VERSION,
      state: { doubt: "lots", trust: { lena: "best friends", theo: "low" }, chapter: "act9", step: 4, flags: { a: true, b: "yes" } },
    });
    const parsed = parseSave(text)!;
    expect(parsed.doubt).toBe(0);
    expect(parsed.trust).toEqual({ lena: "medium", theo: "low" });
    expect(parsed.chapter).toBe("prologue");
    expect(parsed.step).toBeNull();
    expect(parsed.flags).toEqual({ a: true });
  });

  it("migrates a Foundation (v1) save to the start of Act 1", () => {
    const v1 = JSON.stringify({
      version: 1,
      state: { doubt: 12, trust: { lena: "medium", theo: "high" }, checkpoint: "yard-wagons", respawn: { x: 0, y: 0, z: 1 }, flags: {} },
    });
    expect(parseSave(v1)).toEqual({ doubt: 12, trust: { lena: "medium", theo: "high" }, flags: {}, chapter: "act1", step: null });
  });

  it("clamps doubt read from a save", () => {
    const text = serializeSave({ ...defaultSnapshot(), doubt: 250 });
    expect(parseSave(text)!.doubt).toBe(100);
  });

  it("refuses junk and saves from a newer version", () => {
    expect(parseSave("not json")).toBeNull();
    expect(parseSave("42")).toBeNull();
    expect(parseSave(JSON.stringify({ version: SAVE_VERSION + 1, state: {} }))).toBeNull();
  });

  it("keeps working when storage throws or is missing", () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const saves = new SaveSystem(broken);
    expect(saves.save(defaultSnapshot())).toBe(false);
    expect(saves.load()).toBeNull();
    expect(() => saves.clear()).not.toThrow();

    const none = new SaveSystem(null);
    expect(none.available).toBe(false);
    expect(none.load()).toBeNull();
  });
});
