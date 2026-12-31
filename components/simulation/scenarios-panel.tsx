"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, useState, useSyncExternalStore } from "react";
import {
  deleteScenario,
  duplicateScenario,
  loadScenario,
  saveScenario,
  setScenarioSharing,
  updateScenario,
  type ScenarioFailure,
} from "@/app/[locale]/simulation/actions";
import {
  CompareCheckbox,
  CompareControls,
  useCompareSelection,
  type CurrentRun,
} from "@/components/simulation/compare-controls";
import {
  MAX_SCENARIOS_PER_USER,
  SCENARIO_NAME_MAX_LENGTH,
} from "@/lib/simulation-scenario-limits";
import type {
  ScenarioSummary,
  StoredScenario,
} from "@/lib/simulation-scenarios";
import type { CompareItem } from "@/lib/simulation/compare";
import type { InputValue, ValidationError } from "@/lib/simulation/types";

// "My scenarios" (spec 0025): save, update, load, duplicate, delete and share
// the logged-in user's scenarios. All persistence goes through the Server
// Actions; this component only keeps the list and the form state. The server
// recalculates on save and update, so what comes back is what was stored.

const BUTTON =
  "inline-flex min-h-10 items-center justify-center rounded px-3 py-1.5 text-sm font-medium sm:min-h-0";
const PRIMARY = `${BUTTON} bg-zinc-900 text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900`;
const SECONDARY = `${BUTTON} border border-zinc-300 text-zinc-900 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-50`;
const FIELD =
  "min-h-10 w-full rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";

type Status = { kind: "ok" | "error"; text: string };

const noopSubscribe = () => () => {};
const getOrigin = () => window.location.origin;
const getServerOrigin = () => "";

const summaryOf = (s: ScenarioSummary): ScenarioSummary => ({
  id: s.id,
  name: s.name,
  updatedAt: s.updatedAt,
  isShared: s.isShared,
  shareToken: s.shareToken,
});

export function ScenariosPanel({
  values,
  initialScenarios,
  initialName,
  validate,
  showErrors,
  onStored,
  current,
  onCompare,
}: {
  /** The current, possibly invalid, form values. */
  values: Record<string, InputValue>;
  initialScenarios: ScenarioSummary[];
  initialName: string;
  /** Marks invalid controls like Run does; false means nothing may be saved. */
  validate: () => boolean;
  showErrors: (errors: ValidationError[]) => void;
  /** Called with a scenario that was saved, updated or loaded. */
  onStored: (scenario: StoredScenario) => void;
  /** The result on screen, offered as an extra item of a comparison. */
  current: CurrentRun | null;
  /** The items to compare (spec 0026); `null` closes the comparison. */
  onCompare: (items: CompareItem[] | null) => void;
}) {
  const t = useTranslations("simulation.page.scenarios");
  const locale = useLocale();
  const format = useFormatter();
  const origin = useSyncExternalStore(
    noopSubscribe,
    getOrigin,
    getServerOrigin,
  );
  const id = useId();

  const [scenarios, setScenarios] = useState(initialScenarios);
  const [name, setName] = useState(initialName);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const selection = useCompareSelection({ scenarios, current, onCompare });

  const ok = (key: string) => setStatus({ kind: "ok", text: t(key) });

  function fail(failure: ScenarioFailure) {
    if (failure.validation) showErrors(failure.validation);
    setStatus({
      kind: "error",
      text: t(`errors.${failure.error}`, {
        max:
          failure.error === "limit_reached"
            ? MAX_SCENARIOS_PER_USER
            : SCENARIO_NAME_MAX_LENGTH,
      }),
    });
  }

  async function perform(operation: () => Promise<void>) {
    setBusy(true);
    setStatus(null);
    try {
      await operation();
    } catch {
      setStatus({ kind: "error", text: t("errors.failed") });
    } finally {
      setBusy(false);
    }
  }

  const upsert = (scenario: ScenarioSummary) =>
    setScenarios((list) => [
      summaryOf(scenario),
      ...list.filter((item) => item.id !== scenario.id),
    ]);

  function stored(scenario: StoredScenario, messageKey: string) {
    upsert(scenario);
    setLoadedId(scenario.id);
    setName(scenario.name);
    onStored(scenario);
    ok(messageKey);
  }

  function save() {
    if (!validate()) return;
    void perform(async () => {
      const result = await saveScenario({ name, values });
      if (result.ok) stored(result.scenario, "saved");
      else fail(result);
    });
  }

  function update() {
    if (loadedId === null || !validate()) return;
    void perform(async () => {
      const result = await updateScenario({ id: loadedId, name, values });
      if (result.ok) stored(result.scenario, "updated");
      else fail(result);
    });
  }

  function load(scenarioId: string) {
    void perform(async () => {
      const result = await loadScenario({ id: scenarioId });
      if (result.ok) stored(result.scenario, "loaded");
      else fail(result);
    });
  }

  function duplicate(scenarioId: string) {
    void perform(async () => {
      const result = await duplicateScenario({ id: scenarioId, locale });
      if (result.ok) {
        upsert(result.scenario);
        ok("duplicated");
      } else fail(result);
    });
  }

  function remove(scenarioId: string) {
    setConfirmId(null);
    void perform(async () => {
      const result = await deleteScenario({ id: scenarioId });
      if (result.ok) {
        setScenarios((list) => list.filter((item) => item.id !== scenarioId));
        if (loadedId === scenarioId) setLoadedId(null);
        ok("deleted");
      } else fail(result);
    });
  }

  function share(scenarioId: string, shared: boolean) {
    void perform(async () => {
      const result = await setScenarioSharing({ id: scenarioId, shared });
      if (result.ok) {
        // Sharing does not reorder the list: keep the row where it is.
        setScenarios((list) =>
          list.map((item) =>
            item.id === scenarioId ? summaryOf(result.scenario) : item,
          ),
        );
        ok(shared ? "sharedOn" : "sharedOff");
      } else fail(result);
    });
  }

  return (
    <section
      className="mt-6 min-w-0 rounded border border-zinc-300 p-4 dark:border-zinc-700"
      aria-labelledby={`${id}-heading`}
      data-testid="scenarios-panel"
    >
      <h2 id={`${id}-heading`} className="text-xl font-semibold">
        {t("heading")}
      </h2>

      <div className="mt-3">
        <label htmlFor={`${id}-name`} className="text-sm font-medium">
          {t("nameLabel")}
        </label>
        <input
          id={`${id}-name`}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={`${FIELD} mt-1`}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className={PRIMARY}
        >
          {t("save")}
        </button>
        {loadedId !== null ? (
          <button
            type="button"
            onClick={update}
            disabled={busy}
            className={SECONDARY}
          >
            {t("update")}
          </button>
        ) : null}
      </div>

      <div
        role="status"
        className="mt-3 text-sm empty:hidden"
        data-testid="scenarios-status"
      >
        {status ? (
          <p
            className={
              status.kind === "error"
                ? "font-medium text-red-700 dark:text-red-300"
                : "text-zinc-700 dark:text-zinc-300"
            }
          >
            {status.text}
          </p>
        ) : null}
      </div>

      {scenarios.length > 0 ? <CompareControls selection={selection} /> : null}

      {scenarios.length === 0 ? (
        <p
          className="mt-3 text-sm text-zinc-600 dark:text-zinc-400"
          data-testid="scenarios-empty"
        >
          {t("empty")}
        </p>
      ) : (
        <ul
          aria-label={t("listLabel")}
          className="mt-3 max-h-[28rem] divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800"
        >
          {scenarios.map((scenario) => {
            const label = (action: string) =>
              t("rowLabel", { action, name: scenario.name });
            const link = scenario.shareToken
              ? `${origin}/${locale}/simulation/shared/${scenario.shareToken}`
              : null;
            return (
              <li
                key={scenario.id}
                className="min-w-0 py-3"
                data-testid="scenario-row"
              >
                <p className="break-words font-medium">{scenario.name}</p>
                <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                  {t("updatedAt", {
                    date: format.dateTime(new Date(scenario.updatedAt), {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "UTC",
                    }),
                  })}
                  {" · "}
                  {scenario.isShared ? t("stateShared") : t("statePrivate")}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={SECONDARY}
                    disabled={busy}
                    aria-label={label(t("load"))}
                    onClick={() => load(scenario.id)}
                  >
                    {t("load")}
                  </button>
                  <button
                    type="button"
                    className={SECONDARY}
                    disabled={busy}
                    aria-label={label(t("duplicate"))}
                    onClick={() => duplicate(scenario.id)}
                  >
                    {t("duplicate")}
                  </button>
                  <button
                    type="button"
                    className={SECONDARY}
                    disabled={busy}
                    aria-label={label(t("delete"))}
                    onClick={() => setConfirmId(scenario.id)}
                  >
                    {t("delete")}
                  </button>
                </div>
                {confirmId === scenario.id ? (
                  <div
                    role="alertdialog"
                    aria-label={t("confirmDelete", { name: scenario.name })}
                    className="mt-2 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100"
                  >
                    <p>{t("confirmDelete", { name: scenario.name })}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={PRIMARY}
                        disabled={busy}
                        autoFocus
                        onClick={() => remove(scenario.id)}
                      >
                        {t("confirmYes")}
                      </button>
                      <button
                        type="button"
                        className={SECONDARY}
                        onClick={() => setConfirmId(null)}
                      >
                        {t("cancel")}
                      </button>
                    </div>
                  </div>
                ) : null}
                <CompareCheckbox
                  selection={selection}
                  scenario={scenario}
                  disabled={busy}
                />
                <label className="mt-2 flex min-h-10 items-center gap-2 text-sm sm:min-h-0">
                  <input
                    type="checkbox"
                    className="size-5 sm:size-4"
                    checked={scenario.isShared}
                    disabled={busy}
                    aria-label={label(t("share"))}
                    onChange={(e) => share(scenario.id, e.target.checked)}
                  />
                  {t("share")}
                </label>
                {link ? (
                  <ShareLink
                    link={link}
                    inputId={`${id}-link-${scenario.id}`}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ShareLink({ link, inputId }: { link: string; inputId: string }) {
  const t = useTranslations("simulation.page.scenarios");
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  }

  return (
    <div className="mt-1" data-testid="share-link">
      <label htmlFor={inputId} className="text-xs font-medium">
        {t("shareLink")}
      </label>
      <div className="mt-1 flex flex-wrap gap-2">
        <input
          id={inputId}
          type="text"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className={`${FIELD} min-w-0 flex-1 text-sm`}
        />
        <button type="button" className={SECONDARY} onClick={copyLink}>
          {t("copyLink")}
        </button>
      </div>
      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
        {t("shareHint")}
      </p>
      <p role="status" className="text-xs empty:hidden">
        {copy === "copied" ? t("copied") : null}
        {copy === "failed" ? t("copyFailed") : null}
      </p>
    </div>
  );
}
