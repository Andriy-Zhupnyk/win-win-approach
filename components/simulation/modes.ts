import type { ParamLevel } from "@/lib/simulation/types";

// Page modes (spec 0024). A mode shows the parameters of its own level and
// every lower one; hidden parameters keep their values and still feed the run.
export type SimulationMode = ParamLevel;

export const MODES: readonly SimulationMode[] = [
  "basic",
  "advanced",
  "research",
];

export function isVisibleIn(mode: SimulationMode, level: ParamLevel): boolean {
  return MODES.indexOf(level) <= MODES.indexOf(mode);
}

/** The lowest mode that shows every one of the given levels. */
export function modeShowing(levels: readonly ParamLevel[]): SimulationMode {
  const highest = Math.max(0, ...levels.map((level) => MODES.indexOf(level)));
  return MODES[highest];
}
