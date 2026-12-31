"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, type ChangeEvent, type ReactNode } from "react";
import { optionLabel } from "@/components/simulation/param-display";
import {
  isChoice,
  paramDescriptionKey,
  paramNameKey,
  unitKey,
} from "@/lib/simulation/registry";
import {
  positionToValue,
  SLIDER_STEPS,
  valueToPosition,
} from "@/lib/simulation/scale";
import type {
  ChoiceParameterDef,
  InputValue,
  NumericParameterDef,
  ParameterDef,
} from "@/lib/simulation/types";

// One generic control for any registry parameter (spec 0024). Everything it
// shows (name, description, unit, range, assumption marker, research details)
// comes from the registry definition and the messages, so a parameter added to
// the registry appears without UI changes.
//
// `value` is NaN while the number input is empty or not a number; validation
// reports it on Run (values are never silently clamped). A choice (spec 0031)
// has an option id (string) as its value.

export type ParameterControlProps = {
  def: ParameterDef;
  value: InputValue;
  /** Already translated messages for this control, from the last failed run. */
  errors: string[];
  /** Research mode: also show id, source type, calibration, modules. */
  research: boolean;
  onChange: (id: string, value: InputValue) => void;
};

const INPUT =
  "min-h-10 rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";

/** Renders the control the registry asks for: numeric or choice. */
export function ParameterControl(props: ParameterControlProps) {
  const { def, value } = props;
  return isChoice(def) ? (
    <ChoiceControl {...props} def={def} value={String(value)} />
  ) : (
    <NumericControl {...props} def={def} value={Number(value)} />
  );
}

function NumericControl({
  def,
  value,
  errors,
  research,
  onChange,
}: Omit<ParameterControlProps, "def" | "value"> & {
  def: NumericParameterDef;
  value: number;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const base = useId();

  const number = (n: number) => format.number(n, { maximumFractionDigits: 2 });
  const name = t(paramNameKey(def.id));
  const unit = t(unitKey(def.unit));
  const log = def.scale === "log";
  const hasSlider = def.control === "slider" || log;

  const ids = {
    label: `${base}-label`,
    number: `${base}-number`,
    description: `${base}-description`,
    range: `${base}-range`,
    errors: `${base}-errors`,
  };
  const describedBy = [
    ids.description,
    ids.range,
    errors.length > 0 ? ids.errors : null,
  ]
    .filter(Boolean)
    .join(" ");

  const sliderProps = log
    ? {
        min: 0,
        max: SLIDER_STEPS,
        step: 1,
        value: Math.round(valueToPosition(def, value) * SLIDER_STEPS),
        onChange: (e: ChangeEvent<HTMLInputElement>) =>
          onChange(
            def.id,
            positionToValue(def, Number(e.target.value) / SLIDER_STEPS),
          ),
      }
    : {
        min: def.min,
        max: def.max,
        step: def.step,
        value: Number.isFinite(value)
          ? Math.min(def.max, Math.max(def.min, value))
          : def.min,
        onChange: (e: ChangeEvent<HTMLInputElement>) =>
          onChange(def.id, Number(e.target.value)),
      };

  return (
    <div className="py-3" data-parameter={def.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <label
          id={ids.label}
          htmlFor={ids.number}
          className="font-medium text-zinc-900 dark:text-zinc-50"
        >
          {name}
        </label>
        <AssumptionBadge def={def} />
      </div>
      <p
        id={ids.description}
        className="mt-1 text-sm text-zinc-600 dark:text-zinc-400"
      >
        {t(paramDescriptionKey(def.id))}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {hasSlider ? (
          <input
            type="range"
            {...sliderProps}
            aria-label={t("simulation.page.control.slider", { name })}
            aria-describedby={ids.description}
            aria-valuetext={`${number(Number.isFinite(value) ? value : def.min)} ${unit}`}
            className="h-10 min-w-0 flex-1 basis-40 accent-zinc-900 sm:h-6 dark:accent-zinc-100"
          />
        ) : null}
        <div className="flex items-center gap-2">
          <input
            id={ids.number}
            type="number"
            inputMode="decimal"
            min={def.min}
            max={def.max}
            step={def.step}
            value={Number.isNaN(value) ? "" : value}
            onChange={(e) =>
              onChange(
                def.id,
                e.target.value === "" ? NaN : Number(e.target.value),
              )
            }
            aria-describedby={describedBy}
            aria-invalid={errors.length > 0 || undefined}
            className={`${INPUT} w-36`}
          />
          <span className="text-sm text-zinc-600 dark:text-zinc-400">
            {unit}
          </span>
        </div>
      </div>

      <p
        id={ids.range}
        className="mt-1 text-xs text-zinc-500 dark:text-zinc-400"
      >
        {t("simulation.page.control.range", {
          min: number(def.min),
          max: number(def.max),
          unit,
        })}
      </p>

      <Errors id={ids.errors} errors={errors} />

      {research ? <ResearchDetails def={def} /> : null}
    </div>
  );
}

function ResearchDetails({ def }: { def: ParameterDef }) {
  const t = useTranslations();
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
      <dt>{t("simulation.page.research.id")}</dt>
      <dd className="[overflow-wrap:anywhere]">
        <code>{def.id}</code>
      </dd>
      <dt>{t("simulation.page.research.sourceType")}</dt>
      <dd>{t(`simulation.page.research.sourceTypes.${def.sourceType}`)}</dd>
      <dt>{t("simulation.page.research.calibration")}</dt>
      <dd>
        {t(
          `simulation.page.research.calibrationStatuses.${def.calibrationStatus}`,
        )}
      </dd>
      <dt>{t("simulation.page.research.affects")}</dt>
      <dd>
        {def.affects.length === 0
          ? t("simulation.page.research.informationalOnly")
          : def.affects
              .map((m) => t(`simulation.page.research.modules.${m}`))
              .join(", ")}
      </dd>
    </dl>
  );
}

function AssumptionBadge({ def }: { def: ParameterDef }) {
  const t = useTranslations();
  return def.sourceType === "assumption" ? (
    <span className="rounded border border-amber-300 px-1.5 py-0.5 text-xs text-amber-800 dark:border-amber-700 dark:text-amber-300">
      {t("simulation.page.control.assumption")}
    </span>
  ) : null;
}

function Errors({ id, errors }: { id: string; errors: string[] }) {
  return errors.length > 0 ? (
    <div id={id} className="mt-1">
      {errors.map((message) => (
        <p
          key={message}
          className="text-sm font-medium text-red-700 dark:text-red-400"
        >
          {message}
        </p>
      ))}
    </div>
  ) : null;
}

// A choice: a segmented radio group (few options) or a native select (many).
function ChoiceControl({
  def,
  value,
  errors,
  research,
  onChange,
}: Omit<ParameterControlProps, "def" | "value"> & {
  def: ChoiceParameterDef;
  value: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const base = useId();
  const ids = {
    label: `${base}-label`,
    description: `${base}-description`,
    errors: `${base}-errors`,
  };
  const describedBy = [ids.description, errors.length > 0 ? ids.errors : null]
    .filter(Boolean)
    .join(" ");
  const name = t(paramNameKey(def.id));
  const options = def.options
    .map((o) => ({ id: o.id, label: optionLabel(def, o.id, t, locale) }))
    .sort((a, b) =>
      def.optionLabels === "country"
        ? a.label.localeCompare(b.label, locale)
        : 0,
    );

  const description = (
    <p
      id={ids.description}
      className="mt-1 text-sm text-zinc-600 dark:text-zinc-400"
    >
      {t(paramDescriptionKey(def.id))}
    </p>
  );
  const header = (label: ReactNode) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      {label}
      <AssumptionBadge def={def} />
    </div>
  );

  return (
    <div className="py-3" data-parameter={def.id}>
      {def.control === "segmented" ? (
        <fieldset
          className="min-w-0"
          aria-describedby={describedBy}
          aria-invalid={errors.length > 0 || undefined}
        >
          <legend className="sr-only">{name}</legend>
          {header(
            <span
              id={ids.label}
              aria-hidden="true"
              className="font-medium text-zinc-900 dark:text-zinc-50"
            >
              {name}
            </span>,
          )}
          {description}
          <div className="mt-2 flex w-full overflow-hidden rounded border border-zinc-300 dark:border-zinc-700">
            {options.map((option) => (
              <label key={option.id} className="relative min-w-0 flex-1">
                <input
                  type="radio"
                  name={base}
                  value={option.id}
                  checked={value === option.id}
                  onChange={() => onChange(def.id, option.id)}
                  className="peer sr-only"
                />
                <span className="flex min-h-10 cursor-pointer items-center justify-center px-2 text-center text-sm peer-checked:bg-zinc-900 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-blue-600 sm:min-h-0 sm:py-1.5 dark:peer-checked:bg-zinc-100 dark:peer-checked:text-zinc-900">
                  {option.label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <>
          {header(
            <label
              id={ids.label}
              htmlFor={`${base}-select`}
              className="font-medium text-zinc-900 dark:text-zinc-50"
            >
              {name}
            </label>,
          )}
          {description}
          <select
            id={`${base}-select`}
            value={value}
            onChange={(e) => onChange(def.id, e.target.value)}
            aria-describedby={describedBy}
            aria-invalid={errors.length > 0 || undefined}
            className={`${INPUT} mt-2 w-full`}
          >
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </>
      )}
      <Errors id={ids.errors} errors={errors} />
      {research ? <ResearchDetails def={def} /> : null}
    </div>
  );
}
