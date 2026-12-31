// Data access for saved Simulation scenarios (spec 0025). Lives outside
// lib/simulation/, which stays pure and database-free.
//
// Every function that touches one scenario takes the owner id and filters by
// it, so a foreign or unknown id is indistinguishable: both return null/false.
// `input` and `result` are Json columns, only ever written from a validated
// input and the engine result computed on the server.
//
// Each holds the value as a JSON *string* (see `encodeJson`), not as a nested
// object: Prisma's query engine parses JSON numbers without round-trip
// precision, so a nested object comes back with doubles that differ from the
// engine's in the last digit (12.088235294117649 -> 12.08823529411765). The
// string keeps every double exact, which a reproducible scenario needs.
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { SimulationResult } from "@/lib/simulation/engine";
import type { SimulationInput } from "@/lib/simulation/registry";
import { upgradeInput } from "@/lib/simulation/upgrade";
import type { InputValue } from "@/lib/simulation/types";

export type ScenarioSummary = {
  id: string;
  name: string;
  /** ISO timestamp. */
  updatedAt: string;
  isShared: boolean;
  /** Non-null exactly while the scenario is shared. */
  shareToken: string | null;
};

export type StoredScenario = ScenarioSummary & {
  input: SimulationInput;
  result: SimulationResult;
  modelVersion: string;
  registryVersion: string;
  datasetVersion: string;
  /** ISO timestamp of the calculation that produced `result`. */
  computedAt: string;
};

/** What a share link may reveal: no email, no user id, no owner id. */
export type SharedScenario = {
  name: string;
  authorName: string;
  /** ISO timestamp. */
  savedAt: string;
  modelVersion: string;
  registryVersion: string;
  datasetVersion: string;
  input: SimulationInput;
  result: SimulationResult;
};

export type ScenarioData = {
  name: string;
  input: SimulationInput;
  result: SimulationResult;
  datasetVersion: string;
  computedAt: Date;
};

const SUMMARY_SELECT = {
  id: true,
  name: true,
  updatedAt: true,
  isShared: true,
  shareToken: true,
} as const;

type SummaryRow = {
  id: string;
  name: string;
  updatedAt: Date;
  isShared: boolean;
  shareToken: string | null;
};

type FullRow = SummaryRow & {
  input: Prisma.JsonValue;
  result: Prisma.JsonValue;
  modelVersion: string;
  registryVersion: string;
  datasetVersion: string;
  computedAt: Date;
};

/** The value Prisma stores for a JSON column; exact for every double. */
export function encodeJson(value: unknown): Prisma.InputJsonValue {
  return JSON.stringify(value);
}

/** Reads a column written by `encodeJson` (an object is passed through). */
export function decodeJson<T>(value: Prisma.JsonValue): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

function toSummary(row: SummaryRow): ScenarioSummary {
  return {
    id: row.id,
    name: row.name,
    updatedAt: row.updatedAt.toISOString(),
    isShared: row.isShared,
    shareToken: row.shareToken,
  };
}

/**
 * A stored input as form values (spec 0031): a scenario saved with model 0.1.x
 * opens in `manual` mode with the new parameters at their defaults. Only the
 * input is upgraded; the stored result is never recalculated.
 */
function readInput(value: Prisma.JsonValue, modelVersion: string) {
  return upgradeInput(
    decodeJson<Record<string, InputValue>>(value),
    modelVersion,
  );
}

function toStored(row: FullRow): StoredScenario {
  return {
    ...toSummary(row),
    input: readInput(row.input, row.modelVersion),
    result: decodeJson<SimulationResult>(row.result),
    modelVersion: row.modelVersion,
    registryVersion: row.registryVersion,
    datasetVersion: row.datasetVersion,
    computedAt: row.computedAt.toISOString(),
  };
}

function writeData(data: ScenarioData) {
  return {
    name: data.name,
    input: encodeJson(data.input),
    result: encodeJson(data.result),
    modelVersion: data.result.modelVersion,
    registryVersion: data.result.registryVersion,
    datasetVersion: data.datasetVersion,
    computedAt: data.computedAt,
  };
}

/** 24 random bytes, base64url: unguessable and URL-safe. */
export function newShareToken(): string {
  return randomBytes(24).toString("base64url");
}

/** The owner's scenarios, newest `updatedAt` first. */
export async function listMyScenarios(
  ownerId: string,
): Promise<ScenarioSummary[]> {
  const rows = await prisma.simulationScenario.findMany({
    where: { ownerId },
    select: SUMMARY_SELECT,
    orderBy: { updatedAt: "desc" },
  });
  return rows.map(toSummary);
}

export function countScenarios(ownerId: string): Promise<number> {
  return prisma.simulationScenario.count({ where: { ownerId } });
}

export async function getScenario(
  id: string,
  ownerId: string,
): Promise<StoredScenario | null> {
  const row = await prisma.simulationScenario.findFirst({
    where: { id, ownerId },
  });
  return row ? toStored(row) : null;
}

export async function createScenario(
  ownerId: string,
  data: ScenarioData,
): Promise<StoredScenario> {
  const row = await prisma.simulationScenario.create({
    data: { ownerId, ...writeData(data) },
  });
  return toStored(row);
}

/** Overwrites the owner's scenario; null when it is not theirs or unknown. */
export async function overwriteScenario(
  id: string,
  ownerId: string,
  data: ScenarioData,
): Promise<StoredScenario | null> {
  const { count } = await prisma.simulationScenario.updateMany({
    where: { id, ownerId },
    data: writeData(data),
  });
  return count === 0 ? null : getScenario(id, ownerId);
}

/**
 * A new private copy owned by `ownerId` with the original's input, result,
 * versions and calculation time: copying never recalculates.
 */
export async function copyScenario(
  id: string,
  ownerId: string,
  name: string,
): Promise<StoredScenario | null> {
  const original = await prisma.simulationScenario.findFirst({
    where: { id, ownerId },
  });
  if (!original) return null;
  const row = await prisma.simulationScenario.create({
    data: {
      ownerId,
      name,
      // Copied as stored: the original calculation, not a new one.
      input: original.input as Prisma.InputJsonValue,
      result: original.result as Prisma.InputJsonValue,
      modelVersion: original.modelVersion,
      registryVersion: original.registryVersion,
      datasetVersion: original.datasetVersion,
      computedAt: original.computedAt,
    },
  });
  return toStored(row);
}

export async function removeScenario(
  id: string,
  ownerId: string,
): Promise<boolean> {
  const { count } = await prisma.simulationScenario.deleteMany({
    where: { id, ownerId },
  });
  return count > 0;
}

/**
 * Sharing on keeps an existing token or creates one; off clears the token, so
 * old links stop working and a later re-share gets a new one.
 */
export async function changeScenarioSharing(
  id: string,
  ownerId: string,
  shared: boolean,
): Promise<ScenarioSummary | null> {
  const current = await prisma.simulationScenario.findFirst({
    where: { id, ownerId },
    select: { shareToken: true },
  });
  if (!current) return null;
  const row = await prisma.simulationScenario.update({
    where: { id },
    data: shared
      ? { isShared: true, shareToken: current.shareToken ?? newShareToken() }
      : { isShared: false, shareToken: null },
    select: SUMMARY_SELECT,
  });
  return toSummary(row);
}

/** Looks a scenario up by share token; unshared or revoked tokens give null. */
export async function getSharedScenario(
  token: string,
): Promise<SharedScenario | null> {
  if (!token) return null;
  const row = await prisma.simulationScenario.findFirst({
    where: { shareToken: token, isShared: true },
    select: {
      name: true,
      updatedAt: true,
      modelVersion: true,
      registryVersion: true,
      datasetVersion: true,
      input: true,
      result: true,
      owner: { select: { displayName: true } },
    },
  });
  if (!row) return null;
  return {
    name: row.name,
    authorName: row.owner.displayName,
    savedAt: row.updatedAt.toISOString(),
    modelVersion: row.modelVersion,
    registryVersion: row.registryVersion,
    datasetVersion: row.datasetVersion,
    input: readInput(row.input, row.modelVersion),
    result: decodeJson<SimulationResult>(row.result),
  };
}
