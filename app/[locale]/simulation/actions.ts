"use server";

import { createTranslator, hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { isDatabaseError, logDatabaseError } from "@/lib/database-error";
import {
  MAX_SCENARIOS_PER_USER,
  SCENARIO_NAME_MAX_LENGTH,
} from "@/lib/simulation-scenario-limits";
import {
  changeScenarioSharing,
  copyScenario,
  countScenarios,
  createScenario,
  getScenario,
  overwriteScenario,
  removeScenario,
  type ScenarioData,
  type ScenarioSummary,
  type StoredScenario,
} from "@/lib/simulation-scenarios";
import { requireRole, ROLES, UnauthorizedError } from "@/lib/rbac";
import { runSimulation } from "@/lib/simulation/engine";
import type { ValidationError } from "@/lib/simulation/types";
import { resolveInput } from "@/lib/simulation/validation";
import { datasetVersionOf } from "@/lib/simulation/dataset-version";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";

// Server Actions for saved scenarios (spec 0025). Each one takes the actor
// from the session, touches only that user's scenarios and returns a typed
// result with a stable error code instead of throwing on bad input. The
// client never supplies a result, version or date: they are computed here.

export type ScenarioErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "name_required"
  | "name_too_long"
  | "limit_reached"
  | "invalid_input"
  | "invalid_request"
  | "unavailable";

export type ScenarioFailure = {
  ok: false;
  error: ScenarioErrorCode;
  /** The 0023 validation errors, set only for `invalid_input`. */
  validation?: ValidationError[];
};

export type ScenarioResult =
  { ok: true; scenario: StoredScenario } | ScenarioFailure;

export type SharingResult =
  { ok: true; scenario: ScenarioSummary } | ScenarioFailure;

export type DeleteResult = { ok: true } | ScenarioFailure;

const MESSAGES = { en, uk } as const;

async function viewerId(): Promise<string | ScenarioFailure> {
  // Deferred import, same rationale as requirePageRole in lib/rbac.ts.
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  try {
    return requireRole(session, ROLES).id;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof UnauthorizedError ? "unauthorized" : "forbidden",
    };
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const notFound: ScenarioFailure = { ok: false, error: "not_found" };
const invalidRequest: ScenarioFailure = {
  ok: false,
  error: "invalid_request",
};

function checkName(raw: unknown): string | ScenarioFailure {
  if (typeof raw !== "string") return { ok: false, error: "name_required" };
  const name = raw.trim();
  if (name.length === 0) return { ok: false, error: "name_required" };
  if (name.length > SCENARIO_NAME_MAX_LENGTH) {
    return { ok: false, error: "name_too_long" };
  }
  return name;
}

/**
 * Validates the name and the values, then computes the result on the server.
 * Anything else in the payload (a result, versions, a date) is never read.
 */
function prepare(payload: {
  name?: unknown;
  values?: unknown;
}): ScenarioData | ScenarioFailure {
  const name = checkName(payload.name);
  if (typeof name !== "string") return name;
  if (!isRecord(payload.values)) return invalidRequest;
  const resolved = resolveInput(payload.values);
  if (!resolved.ok) {
    return { ok: false, error: "invalid_input", validation: resolved.errors };
  }
  const result = runSimulation(resolved.input);
  return {
    name,
    input: resolved.input,
    result,
    // Derived from the datasets the result used, never supplied by the client.
    datasetVersion: datasetVersionOf(result.datasets),
    computedAt: new Date(),
  };
}

const unavailable: ScenarioFailure = { ok: false, error: "unavailable" };

/**
 * Turns a database failure into the typed `unavailable` result (spec 0028).
 * Any other error is a bug and is rethrown.
 */
async function guarded<T>(
  operation: () => Promise<T>,
): Promise<T | ScenarioFailure> {
  try {
    return await operation();
  } catch (error) {
    if (!isDatabaseError(error)) throw error;
    logDatabaseError("simulation scenarios", error);
    return unavailable;
  }
}

const isFailure = (value: unknown): value is ScenarioFailure =>
  isRecord(value) && value.ok === false;

function idOf(payload: { id?: unknown }): string | null {
  return typeof payload.id === "string" && payload.id ? payload.id : null;
}

export async function saveScenario(payload: {
  name: string;
  values: Record<string, unknown>;
}): Promise<ScenarioResult> {
  return guarded<ScenarioResult>(async () => {
    const viewer = await viewerId();
    if (typeof viewer !== "string") return viewer;
    const data = prepare(payload ?? {});
    if (isFailure(data)) return data;
    if ((await countScenarios(viewer)) >= MAX_SCENARIOS_PER_USER) {
      return { ok: false, error: "limit_reached" };
    }
    return { ok: true, scenario: await createScenario(viewer, data) };
  });
}

export async function updateScenario(payload: {
  id: string;
  name: string;
  values: Record<string, unknown>;
}): Promise<ScenarioResult> {
  return guarded<ScenarioResult>(async () => {
    const viewer = await viewerId();
    if (typeof viewer !== "string") return viewer;
    const id = idOf(payload ?? {});
    if (id === null) return notFound;
    const data = prepare(payload);
    if (isFailure(data)) return data;
    const scenario = await overwriteScenario(id, viewer, data);
    return scenario ? { ok: true, scenario } : notFound;
  });
}

/** Returns the stored input and result as they are: never recomputes. */
export async function loadScenario(payload: {
  id: string;
}): Promise<ScenarioResult> {
  return guarded<ScenarioResult>(async () => {
    const viewer = await viewerId();
    if (typeof viewer !== "string") return viewer;
    const id = idOf(payload ?? {});
    if (id === null) return notFound;
    const scenario = await getScenario(id, viewer);
    return scenario ? { ok: true, scenario } : notFound;
  });
}

/** Appends a translated "copy" label, keeping the name within its limit. */
function copyName(name: string, localeRaw: unknown): string {
  const locale = hasLocale(routing.locales, localeRaw)
    ? localeRaw
    : routing.defaultLocale;
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "simulation.page.scenarios",
  });
  const suffix = ` (${t("copyLabel")})`;
  return `${name.slice(0, SCENARIO_NAME_MAX_LENGTH - suffix.length)}${suffix}`;
}

/** `locale` only picks the language of the "copy" label. */
export async function duplicateScenario(payload: {
  id: string;
  locale?: string;
}): Promise<ScenarioResult> {
  return guarded<ScenarioResult>(async () => {
    const viewer = await viewerId();
    if (typeof viewer !== "string") return viewer;
    const id = idOf(payload ?? {});
    if (id === null) return notFound;
    const original = await getScenario(id, viewer);
    if (!original) return notFound;
    if ((await countScenarios(viewer)) >= MAX_SCENARIOS_PER_USER) {
      return { ok: false, error: "limit_reached" };
    }
    const scenario = await copyScenario(
      id,
      viewer,
      copyName(original.name, payload.locale),
    );
    return scenario ? { ok: true, scenario } : notFound;
  });
}

export async function deleteScenario(payload: {
  id: string;
}): Promise<DeleteResult> {
  return guarded<DeleteResult>(async () => {
    const viewer = await viewerId();
    if (typeof viewer !== "string") return viewer;
    const id = idOf(payload ?? {});
    if (id === null) return notFound;
    return (await removeScenario(id, viewer)) ? { ok: true } : notFound;
  });
}

export async function setScenarioSharing(payload: {
  id: string;
  shared: boolean;
}): Promise<SharingResult> {
  return guarded<SharingResult>(async () => {
    const viewer = await viewerId();
    if (typeof viewer !== "string") return viewer;
    const id = idOf(payload ?? {});
    if (id === null) return notFound;
    if (typeof payload.shared !== "boolean") return invalidRequest;
    const scenario = await changeScenarioSharing(id, viewer, payload.shared);
    return scenario ? { ok: true, scenario } : notFound;
  });
}
