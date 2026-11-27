import type { TrustLevel } from "./state";

/**
 * The rules from the design doc's "Choices, consequences and endings" section,
 * kept pure so they can be tested.
 */

export type Ending = "clear-dawn" | "last-signal" | "deserter";

export const ENDING_TITLES: Record<Ending, string> = {
  "clear-dawn": "Clear Dawn",
  "last-signal": "Last Signal",
  deserter: "Deserter",
};

/** Story flag names, in one place so scripts and rules agree. */
export const FLAGS = {
  act1FiredYourself: "act1.firedYourself",
  act1InspectedGrain: "act1.inspectedGrain",
  lenaHidden: "act2.lenaHidden",
  lenaReported: "act2.lenaReported",
  hospitalObeyed: "act2.obeyed",
  hospitalStalled: "act2.stalled",
  hospitalEvacuated: "act2.evacuated",
  prisonersFreed: "act4.prisonersFreed",
  gunsSabotaged: "act4.gunsSabotaged",
  broadcastSent: "act4.broadcastSent",
  pellConvinced: "act4.pellConvinced",
} as const;

/** Choice B sets Theo's Trust: obey → low, stall → medium, evacuate → high. */
export function theoTrustForHospital(choice: "obey" | "stall" | "evacuate"): TrustLevel {
  return choice === "evacuate" ? "high" : choice === "stall" ? "medium" : "low";
}

/** Theo stands beside Aren on the roof if Trust is high, or medium and the prisoners were freed. */
export function theoStandsWithAren(theoTrust: TrustLevel, prisonersFreed: boolean): boolean {
  return theoTrust === "high" || (theoTrust === "medium" && prisonersFreed);
}

/** Without the broadcast Aren can only run. With it, Theo decides whether Aren lives. */
export function resolveEnding(broadcastSent: boolean, theoBeside: boolean): Ending {
  if (!broadcastSent) return "deserter";
  return theoBeside ? "clear-dawn" : "last-signal";
}

/**
 * Act 4: there is only time before dawn for two of the three objectives.
 * Prisoners and guns are at Kestrel; the broadcast means leaving for the tower,
 * which ends the night. Returns what the player can still do.
 */
export function act4Options(
  prisonersFreed: boolean,
  gunsSabotaged: boolean,
): {
  done: number;
  dawn: boolean;
  canFreePrisoners: boolean;
  canSabotageGuns: boolean;
  canLeaveForTower: boolean;
} {
  const done = Number(prisonersFreed) + Number(gunsSabotaged);
  const dawn = done >= 2;
  return {
    done,
    dawn,
    canFreePrisoners: !prisonersFreed && !dawn,
    canSabotageGuns: !gunsSabotaged && !dawn,
    canLeaveForTower: !dawn,
  };
}

/** Pell trusts Aren straight away if Lena vouches; otherwise Aren must win 2 of 3 dialogue rounds. */
export function pellConvinced(lenaVouches: boolean, correctAnswers: number): boolean {
  return lenaVouches || correctAnswers >= 2;
}
