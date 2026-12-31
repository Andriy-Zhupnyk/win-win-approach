"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { LifeCycleSegment } from "@/lib/simulation/types";

// Life-cycle bar (spec 0024): childhood / working / free segments in
// proportion to years, an age axis, and a marker at the end age. Plain CSS (no
// chart library); the summary in `aria-label` is its text alternative.

const KINDS = {
  childhood: { swatch: "bg-zinc-400 dark:bg-zinc-500" },
  working: { swatch: "bg-amber-500" },
  free: { swatch: "bg-emerald-500" },
} as const;

export function LifeCycleBar({
  segments,
  axisMax,
  compact = false,
}: {
  segments: readonly LifeCycleSegment[];
  /**
   * The age at the right edge of the bar. Defaults to the life expectancy;
   * the comparison (spec 0026) passes the longest one so bars line up.
   */
  axisMax?: number;
  /** Hides the segment list (the comparison shows one shared legend). */
  compact?: boolean;
}) {
  const t = useTranslations("simulation");
  const format = useFormatter();
  const num = (n: number) => format.number(n, { maximumFractionDigits: 1 });

  const find = (kind: LifeCycleSegment["kind"]) =>
    segments.find((s) => s.kind === kind);
  const childhood = find("childhood");
  const working = find("working");
  const free = find("free");
  if (!childhood || !working || !free) return null;

  const life = free.to;
  const scale = Math.max(axisMax ?? life, life);
  const pct = (age: number) => `${(age / scale) * 100}%`;
  const names: Record<LifeCycleSegment["kind"], string> = {
    childhood: t("page.result.childhood"),
    working: t("terms.workingPeriod"),
    free: t("terms.workFreePeriod"),
  };
  const summary = t("page.result.lifeCycleSummary", {
    start: num(working.from),
    end: num(working.to),
    life: num(life),
  });
  const ticks = [
    { age: 0, className: "" },
    { age: working.from, className: "" },
    { age: working.to, className: "font-semibold" },
    { age: life, className: "" },
  ];

  return (
    <div>
      <div role="img" aria-label={summary} className="px-4">
        <div className="relative">
          <div className="flex h-8 w-full overflow-hidden rounded border border-zinc-300 dark:border-zinc-700">
            {segments.map((segment) => (
              <div
                key={segment.kind}
                className={KINDS[segment.kind].swatch}
                style={{
                  width: `${((segment.to - segment.from) / scale) * 100}%`,
                }}
              />
            ))}
          </div>
          <div
            className="absolute -top-1 -bottom-1 w-0.5 bg-zinc-900 dark:bg-zinc-50"
            style={{ left: pct(working.to) }}
          />
        </div>
        <div className="relative mt-1 h-10 text-xs text-zinc-600 dark:text-zinc-400">
          {ticks.map(({ age, className }, index) => (
            <span
              key={index}
              className={`absolute -translate-x-1/2 whitespace-nowrap ${className} ${
                index === 2 ? "top-4" : "top-0"
              }`}
              style={{ left: pct(age) }}
            >
              {num(age)}
            </span>
          ))}
        </div>
        <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
          {t("page.result.ageAxis")}
        </p>
      </div>
      {compact ? null : (
        <ul className="mt-3 grid gap-1 text-sm">
          {segments.map((segment) => (
            <li key={segment.kind} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className={`mt-1 inline-block h-3 w-3 shrink-0 rounded-sm ${KINDS[segment.kind].swatch}`}
              />
              <span className="min-w-0">
                <span className="font-medium">{names[segment.kind]}</span>
                {": "}
                {num(segment.from)}–{num(segment.to)}
                {" ("}
                {t("page.values.years", {
                  value: num(segment.to - segment.from),
                })}
                {")"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-sm font-medium">
        {t("page.result.endMarker", { age: num(working.to) })}
      </p>
    </div>
  );
}

/** Colors and names of the three life-cycle segments, shown once. */
export function LifeCycleLegend() {
  const t = useTranslations("simulation");
  const items = [
    { kind: "childhood", name: t("page.result.childhood") },
    { kind: "working", name: t("terms.workingPeriod") },
    { kind: "free", name: t("terms.workFreePeriod") },
  ] as const;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {items.map(({ kind, name }) => (
        <li key={kind} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block h-3 w-3 shrink-0 rounded-sm ${KINDS[kind].swatch}`}
          />
          {name}
        </li>
      ))}
    </ul>
  );
}
