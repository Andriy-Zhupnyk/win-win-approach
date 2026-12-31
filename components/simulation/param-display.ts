import { countryName } from "@/lib/simulation/datasets/countries";
import { isChoice, optionKey, unitKey } from "@/lib/simulation/registry";
import type {
  ChoiceParameterDef,
  InputValue,
  ParameterDef,
} from "@/lib/simulation/types";

// Display text of parameter values (spec 0031), shared by the controls, the
// comparison and the shared-scenario page. A choice shows its option label; a
// number shows the value and the unit.

type Translate = (key: string) => string;

/** The label of one option: a translation key, or a localized country name. */
export function optionLabel(
  def: ChoiceParameterDef,
  optionId: string,
  t: Translate,
  locale: string,
): string {
  if (def.optionLabels === "country") {
    const fallback =
      def.options.find((o) => o.id === optionId)?.fallbackLabel ?? optionId;
    return countryName(optionId, locale, fallback);
  }
  return t(optionKey(def.id, optionId));
}

/** `10 %`, `UKR`-style ids shown as their option label. */
export function valueText(
  def: ParameterDef,
  value: InputValue,
  t: Translate,
  locale: string,
  formatNumber: (n: number) => string,
): string {
  if (isChoice(def)) return optionLabel(def, String(value), t, locale);
  const text = typeof value === "number" ? formatNumber(value) : String(value);
  return `${text} ${t(unitKey(def.unit))}`;
}
