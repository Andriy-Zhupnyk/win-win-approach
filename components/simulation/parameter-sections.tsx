"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import { ParameterControl } from "@/components/simulation/parameter-control";
import {
  isVisibleIn,
  type SimulationMode,
} from "@/components/simulation/modes";
import { optionLabel } from "@/components/simulation/param-display";
import {
  getParameter,
  isChoice,
  isParameterActive,
  paramNameKey,
  sectionKeyBase,
} from "@/lib/simulation/registry";
import type {
  InputValue,
  ParameterDef,
  SectionDef,
  SectionId,
} from "@/lib/simulation/types";

// The expandable panels of the settings column (spec 0024), built from the
// registry: sections in registry order, `planned` ones with a badge and their
// description only (no controls, no numbers). A parameter that depends on
// another one (spec 0031) is replaced by a one-line note while its condition
// is false: it is neither shown nor used.

export type ParameterSectionsProps = {
  sections: readonly SectionDef[];
  parameters: readonly ParameterDef[];
  mode: SimulationMode;
  values: Record<string, InputValue>;
  /** Translated error messages per parameter id. */
  errorsById: Record<string, string[]>;
  onChange: (id: string, value: InputValue) => void;
  /** Extra content shown inside an active section, below its parameters. */
  extras?: Partial<Record<SectionId, ReactNode>>;
};

export function ParameterSections({
  sections,
  parameters,
  mode,
  values,
  errorsById,
  onChange,
  extras,
}: ParameterSectionsProps) {
  return (
    <div className="divide-y divide-zinc-200 border-y border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {sections.map((section) => {
        const own = parameters.filter((p) => p.section === section.id);
        return (
          <SectionPanel
            key={section.id}
            section={section}
            parameters={own.filter((p) => isVisibleIn(mode, p.level))}
            hasErrors={own.some((p) => (errorsById[p.id] ?? []).length > 0)}
            mode={mode}
            values={values}
            errorsById={errorsById}
            onChange={onChange}
            extra={extras?.[section.id]}
          />
        );
      })}
    </div>
  );
}

type PanelProps = {
  section: SectionDef;
  /** Parameters already filtered by the mode. */
  parameters: ParameterDef[];
  hasErrors: boolean;
  mode: SimulationMode;
  values: Record<string, InputValue>;
  errorsById: Record<string, string[]>;
  onChange: (id: string, value: InputValue) => void;
  extra: ReactNode;
};

function SectionPanel({
  section,
  parameters,
  hasErrors,
  mode,
  values,
  errorsById,
  onChange,
  extra,
}: PanelProps) {
  const t = useTranslations();
  const panelId = useId();
  const planned = section.status === "planned";
  // Active sections start open, planned ones closed. A section holding an
  // invalid value stays open so the error is never hidden.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = hasErrors || (chosen ?? !planned);
  const base = sectionKeyBase(section.id);

  return (
    <section>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setChosen(!open)}
          className="flex min-h-10 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-left font-semibold text-zinc-900 sm:min-h-0 dark:text-zinc-50"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span>{t(`${base}.name`)}</span>
            {planned ? (
              <span className="rounded border border-zinc-300 px-1.5 py-0.5 text-xs font-normal text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
                {t("simulation.page.sections.planned")}
              </span>
            ) : null}
          </span>
          <span
            aria-hidden="true"
            className="text-sm font-normal text-zinc-500 dark:text-zinc-400"
          >
            {open
              ? t("simulation.page.sections.collapse")
              : t("simulation.page.sections.expand")}{" "}
            {open ? "▴" : "▾"}
          </span>
        </button>
      </h3>
      <div id={panelId} hidden={!open} className="pb-3">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {t(`${base}.description`)}
        </p>
        {planned ? null : (
          <>
            {parameters.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                {t("simulation.page.sections.noParams")}
              </p>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {parameters.map((def) =>
                  isParameterActive(def, values) ? (
                    <ParameterControl
                      key={def.id}
                      def={def}
                      value={values[def.id]}
                      errors={errorsById[def.id] ?? []}
                      research={mode === "research"}
                      onChange={onChange}
                    />
                  ) : (
                    <InactiveNote key={def.id} def={def} />
                  ),
                )}
              </div>
            )}
            {extra}
          </>
        )}
      </div>
    </section>
  );
}

/** "<name> is used only when <controller> is <option>." for a hidden parameter. */
function InactiveNote({ def }: { def: ParameterDef }) {
  const t = useTranslations();
  const locale = useLocale();
  const controller = def.dependsOn ? getParameter(def.dependsOn.id) : undefined;
  if (!def.dependsOn || !controller) return null;
  const option = isChoice(controller)
    ? optionLabel(controller, String(def.dependsOn.equals), t, locale)
    : String(def.dependsOn.equals);
  return (
    <p
      className="py-3 text-sm text-zinc-600 dark:text-zinc-400"
      data-parameter-inactive={def.id}
    >
      {t("simulation.page.control.inactive", {
        name: t(paramNameKey(def.id)),
        controller: t(paramNameKey(controller.id)),
        option,
      })}
    </p>
  );
}
