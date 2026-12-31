// Mapping between a parameter value and a slider position (spec 0024). Pure:
// the UI keeps the slider and the number input in sync through these two
// functions. A position is a fraction in [0, 1]; the UI scales it to whatever
// integer range its range input uses.
//
//   linear: position = (value - min) / (max - min)
//   log:    position = ln(value / min) / ln(max / min)   (needs min > 0;
//           otherwise the parameter falls back to linear)
//
// Values coming back from a position are snapped to `step` (counted from
// `min`) and clamped to [min, max]. Typed values are NOT clamped here: the
// number input keeps them and validation reports them.
import type { NumericParameterDef } from "./types";

export type ScaleSpec = Pick<
  NumericParameterDef,
  "scale" | "min" | "max" | "step"
>;

/** Resolution of a log slider: positions are multiples of 1 / SLIDER_STEPS. */
export const SLIDER_STEPS = 1000;

function decimalsOf(n: number): number {
  const text = String(n);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

function isLog(spec: ScaleSpec): boolean {
  return spec.scale === "log" && spec.min > 0 && spec.max > spec.min;
}

/** Nearest allowed value (min + k * step) inside [min, max]. */
export function snapToStep(spec: ScaleSpec, value: number): number {
  const { min, max, step } = spec;
  const lastIndex = Math.floor((max - min) / step + 1e-9);
  const index = Math.min(
    lastIndex,
    Math.max(0, Math.round((value - min) / step)),
  );
  const digits = Math.max(decimalsOf(step), decimalsOf(min));
  return Number((min + index * step).toFixed(digits));
}

/** Slider position in [0, 1] for a value; out-of-range or invalid values clamp. */
export function valueToPosition(spec: ScaleSpec, value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  const fraction = isLog(spec)
    ? Math.log(clamped / spec.min) / Math.log(spec.max / spec.min)
    : (clamped - spec.min) / (spec.max - spec.min);
  return Math.min(1, Math.max(0, fraction));
}

/** Value (snapped to step, inside the range) for a slider position in [0, 1]. */
export function positionToValue(spec: ScaleSpec, position: number): number {
  const p = Number.isFinite(position) ? Math.min(1, Math.max(0, position)) : 0;
  const raw = isLog(spec)
    ? spec.min * Math.exp(p * Math.log(spec.max / spec.min))
    : spec.min + p * (spec.max - spec.min);
  return snapToStep(spec, raw);
}
