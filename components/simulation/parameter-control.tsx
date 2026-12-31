"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, type ChangeEvent } from "react";
import {
  paramDescriptionKey,
  paramNameKey,
  unitKey,
} from "@/lib/simulation/registry";
import {
  positionToValue,
  SLIDER_STEPS,
  valueToPosition,
} from "@/lib/simulation/scale";
import type { ParameterDef } from "@/lib/simulation/types";

// One generic control for any registry parameter (spec 0024). Everything it
// shows (name, description, unit, range, assumption marker, research details)
// comes from the registry definition and the messages, so a parameter added to
// the registry appears without UI changes.
//
// `value` is NaN while the number input is empty or not a number; validation
// reports it on Run (values are never silently clamped).

export type ParameterControlProps = {
  def: ParameterDef;
  value: number;
  /** Already translated messages for this control, from the last failed run. */
  errors: string[];
  /** Research mode: also show id, source type, calibration, modules. */
  research: boolean;
  onChange: (id: string, value: number) => void;
};

const INPUT =
  "min-h-10 rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";

export function ParameterControl({
  def,
  value,
  errors,
  research,
  onChange,
}: ParameterControlProps) {
  const t = useTranslations();
  const format = useFormatter();
  const base = useId();

  if (def.control !== "slider" && def.control !== "number") {
    // Fail loudly: no registry parameter uses the other kinds yet (spec 0024).
    throw new Error(
      `Control kind "${def.control}" of "${def.id}" is not supported yet`,
    );
  }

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
        {def.sourceType === "assumption" ? (
          <span className="rounded border border-amber-300 px-1.5 py-0.5 text-xs text-amber-800 dark:border-amber-700 dark:text-amber-300">
            {t("simulation.page.control.assumption")}
          </span>
        ) : null}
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

      {errors.length > 0 ? (
        <div id={ids.errors} className="mt-1">
          {errors.map((message) => (
            <p
              key={message}
              className="text-sm font-medium text-red-700 dark:text-red-400"
            >
              {message}
            </p>
          ))}
        </div>
      ) : null}

      {research ? (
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
      ) : null}
    </div>
  );
}
