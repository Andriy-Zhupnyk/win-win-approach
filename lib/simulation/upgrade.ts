// Compatibility of stored inputs (spec 0031). A scenario saved with model 0.1.x
// has no `labor.fte_source`: its workforce came from the typed percentage, so
// it opens in `manual` mode with the new parameters at their defaults and
// means what it meant. Stored results are never recomputed; this only turns a
// stored input into form values.
import { defaultInput, type SimulationInput } from "./registry";
import type { InputValue } from "./types";

/** True for model versions `0.1` and `0.1.x`. */
function isV01(modelVersion: string): boolean {
  return modelVersion === "0.1" || modelVersion.startsWith("0.1.");
}

/**
 * A complete input for the current registry from a stored input of
 * `fromModelVersion`. Values the stored input has are kept as they are.
 */
export function upgradeInput(
  input: Readonly<Record<string, InputValue>>,
  fromModelVersion: string,
): SimulationInput {
  const upgraded = { ...defaultInput(), ...input } as SimulationInput;
  if (isV01(fromModelVersion)) upgraded["labor.fte_source"] = "manual";
  return upgraded;
}
