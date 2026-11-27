import { describe, expect, it } from "vitest";
import { GameState, visorStageFor, type StateEvent } from "../src/game/state";

describe("visorStageFor", () => {
  it("uses the design doc thresholds", () => {
    expect(visorStageFor(0)).toBe("clean");
    expect(visorStageFor(24)).toBe("clean");
    expect(visorStageFor(25)).toBe("flicker");
    expect(visorStageFor(49)).toBe("flicker");
    expect(visorStageFor(50)).toBe("fracture");
    expect(visorStageFor(79)).toBe("fracture");
    expect(visorStageFor(80)).toBe("broken");
    expect(visorStageFor(100)).toBe("broken");
  });
});

describe("GameState", () => {
  it("clamps doubt and reports stage changes", () => {
    const state = new GameState();
    const events: StateEvent[] = [];
    state.on((e) => events.push(e));

    state.addDoubt(30);
    state.addDoubt(500);
    state.setDoubt(-10);

    expect(state.doubt).toBe(0);
    expect(events).toEqual([
      { type: "doubt", value: 30, stage: "flicker", previousStage: "clean" },
      { type: "doubt", value: 100, stage: "broken", previousStage: "flicker" },
      { type: "doubt", value: 0, stage: "clean", previousStage: "broken" },
    ]);
  });

  it("does not emit when nothing changes", () => {
    const state = new GameState();
    let count = 0;
    state.on(() => count++);
    state.setDoubt(0);
    state.setTrust("lena", "medium");
    state.setFlag("x", false);
    expect(count).toBe(0);
  });

  it("shifts trust one step and stops at the ends", () => {
    const state = new GameState();
    state.shiftTrust("theo", 1);
    expect(state.trust("theo")).toBe("high");
    state.shiftTrust("theo", 3);
    expect(state.trust("theo")).toBe("high");
    state.shiftTrust("theo", -1);
    state.shiftTrust("theo", -1);
    state.shiftTrust("theo", -1);
    expect(state.trust("theo")).toBe("low");
  });

  it("returns snapshots that can't modify the state", () => {
    const state = new GameState();
    state.setFlag("a");
    const snap = state.snapshot();
    snap.flags.a = false;
    snap.trust.lena = "low";
    expect(state.flag("a")).toBe(true);
    expect(state.trust("lena")).toBe("medium");
  });

  it("resets to the defaults", () => {
    const state = new GameState();
    state.setDoubt(60);
    state.setFlag("act2.lenaHidden");
    state.reset();
    expect(state.doubt).toBe(0);
    expect(state.flag("act2.lenaHidden")).toBe(false);
    expect(state.chapter).toBe("prologue");
    expect(state.step).toBeNull();
  });

  it("raises doubt with atLeastDoubt but never lowers it", () => {
    const state = new GameState();
    state.atLeastDoubt(30);
    state.atLeastDoubt(10);
    expect(state.doubt).toBe(30);
  });

  it("records checkpoints and loads snapshots", () => {
    const state = new GameState();
    const events: StateEvent[] = [];
    state.on((e) => events.push(e));
    state.reachCheckpoint("act2", "square");
    state.reachCheckpoint("act2", "square");
    expect(events).toEqual([{ type: "checkpoint", chapter: "act2", step: "square" }]);
    const before = state.snapshot();
    state.setDoubt(90);
    state.load(before);
    expect(state.doubt).toBe(0);
    expect(state.step).toBe("square");
  });
});
