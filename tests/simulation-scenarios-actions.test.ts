// @vitest-environment node
//
// Integration test for the saved-scenario Server Actions and data access
// (spec 0025) against a real Postgres database, same conventions as
// tests/discussion-actions.test.ts. The session is mocked.
import { randomUUID } from "node:crypto";
import { PrismaClient, Role, type Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mockSession = vi.hoisted(() => ({
  current: null as null | { user: { id: string; role: string } },
}));

vi.mock("@/lib/auth", () => ({
  auth: async () => mockSession.current,
}));

import {
  deleteScenario,
  duplicateScenario,
  loadScenario,
  saveScenario,
  setScenarioSharing,
  updateScenario,
} from "@/app/[locale]/simulation/actions";
import {
  MAX_SCENARIOS_PER_USER,
  SCENARIO_NAME_MAX_LENGTH,
} from "@/lib/simulation-scenario-limits";
import {
  decodeJson,
  encodeJson,
  getSharedScenario,
  listMyScenarios,
} from "@/lib/simulation-scenarios";
import { runSimulation } from "@/lib/simulation/engine";
import { defaultInput } from "@/lib/simulation/registry";
import {
  DATASET_VERSION,
  MODEL_VERSION,
  REGISTRY_VERSION,
} from "@/lib/simulation/version";

const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
const createdEmails: string[] = [];

async function createUser(name: string, role: Role = Role.MEMBER) {
  const email = `${name}-${runId}@test.winwinapproach.invalid`;
  createdEmails.push(email);
  return prisma.user.create({
    data: { email, displayName: `User ${name} ${runId}`, role },
  });
}

function signInAs(user: { id: string; role: Role }) {
  mockSession.current = { user: { id: user.id, role: user.role } };
}

const json = (value: unknown) => JSON.parse(JSON.stringify(value));
// The stored columns hold the exact JSON text (see lib/simulation-scenarios.ts).
const stored = (value: Prisma.JsonValue) => decodeJson<unknown>(value);
const count = () => prisma.simulationScenario.count();

async function saveAs(
  user: { id: string; role: Role },
  name = "Scenario",
  values: Record<string, unknown> = {},
) {
  signInAs(user);
  const result = await saveScenario({ name, values });
  if (!result.ok) throw new Error(`save failed: ${result.error}`);
  return result.scenario;
}

beforeEach(() => {
  mockSession.current = null;
});

afterAll(async () => {
  // Scenarios go with their owners (ON DELETE CASCADE).
  await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
  await prisma.$disconnect();
});

describe("visitor", () => {
  it("gets unauthorized from every action and nothing is written", async () => {
    const owner = await createUser("owner-visitor");
    const existing = await saveAs(owner, "Keep me");
    mockSession.current = null;
    const before = await count();

    const results = [
      await saveScenario({ name: "x", values: {} }),
      await updateScenario({ id: existing.id, name: "x", values: {} }),
      await loadScenario({ id: existing.id }),
      await duplicateScenario({ id: existing.id }),
      await deleteScenario({ id: existing.id }),
      await setScenarioSharing({ id: existing.id, shared: true }),
    ];

    for (const result of results) {
      expect(result).toEqual({ ok: false, error: "unauthorized" });
    }
    expect(await count()).toBe(before);
    const row = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: existing.id },
    });
    expect(row.name).toBe("Keep me");
    expect(row.isShared).toBe(false);
  });

  it("is unauthorized for a session without a known role", async () => {
    mockSession.current = { user: { id: "someone", role: "NOPE" } };
    expect(await saveScenario({ name: "x", values: {} })).toEqual({
      ok: false,
      error: "forbidden",
    });
  });
});

describe("saveScenario", () => {
  it.each([Role.MEMBER, Role.EXPERT, Role.ADMIN])(
    "lets a %s save and computes the result on the server",
    async (role) => {
      const user = await createUser(`saver-${role.toLowerCase()}`, role);
      signInAs(user);
      const values = { ...defaultInput(), "demography.life_expectancy": 80 };

      const result = await saveScenario({ name: "  Longer lives  ", values });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const row = await prisma.simulationScenario.findUniqueOrThrow({
        where: { id: result.scenario.id },
      });
      expect(row.ownerId).toBe(user.id);
      expect(row.name).toBe("Longer lives");
      expect(row.isShared).toBe(false);
      expect(row.shareToken).toBeNull();
      expect(row.modelVersion).toBe(MODEL_VERSION);
      expect(row.registryVersion).toBe(REGISTRY_VERSION);
      expect(row.datasetVersion).toBe(DATASET_VERSION);
      // The stored result is the engine's result for the stored input...
      expect(stored(row.input)).toEqual(values);
      expect(stored(row.result)).toEqual(json(runSimulation(values as never)));
      // ...and recomputing it later reproduces it.
      expect(json(runSimulation(stored(row.input) as never))).toEqual(
        stored(row.result),
      );
    },
  );

  it("fills missing parameters with defaults so the stored input is complete", async () => {
    const user = await createUser("defaults");
    const scenario = await saveAs(user, "Partial", {
      "demography.life_expectancy": 75,
    });
    expect(scenario.input).toEqual({
      ...defaultInput(),
      "demography.life_expectancy": 75,
    });
  });

  it("ignores a client-supplied result, version, date, owner and extra fields", async () => {
    const user = await createUser("tamper");
    const other = await createUser("tamper-other");
    signInAs(user);
    const values = defaultInput();
    const fake = { ...runSimulation(values), rating: "beyond_target" };

    const tampered = {
      name: "Tampered",
      values,
      result: fake,
      modelVersion: "9.9.9",
      registryVersion: "9",
      datasetVersion: "evil",
      computedAt: "1999-01-01T00:00:00.000Z",
      ownerId: other.id,
      isShared: true,
      shareToken: "abc",
    } as unknown as Parameters<typeof saveScenario>[0];
    const before = Date.now();
    const result = await saveScenario(tampered);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const row = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: result.scenario.id },
    });
    expect(row.ownerId).toBe(user.id);
    expect(stored(row.result)).toEqual(json(runSimulation(values)));
    expect(row.modelVersion).toBe(MODEL_VERSION);
    expect(row.registryVersion).toBe(REGISTRY_VERSION);
    expect(row.datasetVersion).toBe(DATASET_VERSION);
    expect(row.computedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(row.isShared).toBe(false);
    expect(row.shareToken).toBeNull();
  });

  it("rejects invalid and unknown parameters with the validation codes and saves nothing", async () => {
    const user = await createUser("invalid");
    signInAs(user);
    const before = await count();

    const tooLow = await saveScenario({
      name: "Bad",
      values: { "demography.life_expectancy": 10 },
    });
    const unknown = await saveScenario({
      name: "Bad",
      values: { "demography.nope": 1 },
    });
    const notNumber = await saveScenario({
      name: "Bad",
      values: { "demography.life_expectancy": "70" },
    });

    expect(tooLow).toMatchObject({
      ok: false,
      error: "invalid_input",
      validation: expect.arrayContaining([
        { code: "below_min", ids: ["demography.life_expectancy"] },
      ]),
    });
    expect(unknown).toMatchObject({
      error: "invalid_input",
      validation: [{ code: "unknown_parameter", ids: ["demography.nope"] }],
    });
    expect(notNumber).toMatchObject({
      validation: [{ code: "not_a_number" }],
    });
    expect(await count()).toBe(before);
  });

  it("rejects a malformed payload without throwing", async () => {
    const user = await createUser("malformed");
    signInAs(user);
    const bad = (payload: unknown) =>
      saveScenario(payload as Parameters<typeof saveScenario>[0]);

    expect(await bad({ name: "x", values: null })).toMatchObject({
      error: "invalid_request",
    });
    expect(await bad({ name: "x", values: [1, 2] })).toMatchObject({
      error: "invalid_request",
    });
    expect(await bad({ name: 5, values: {} })).toMatchObject({
      error: "name_required",
    });
    expect(await bad(undefined)).toMatchObject({ error: "name_required" });
  });

  it("enforces the name rules", async () => {
    const user = await createUser("names");
    signInAs(user);
    const before = await count();

    expect(await saveScenario({ name: "", values: {} })).toEqual({
      ok: false,
      error: "name_required",
    });
    expect(await saveScenario({ name: "   \t ", values: {} })).toEqual({
      ok: false,
      error: "name_required",
    });
    expect(
      await saveScenario({
        name: "x".repeat(SCENARIO_NAME_MAX_LENGTH + 1),
        values: {},
      }),
    ).toEqual({ ok: false, error: "name_too_long" });
    expect(await count()).toBe(before);

    const longest = await saveScenario({
      name: "x".repeat(SCENARIO_NAME_MAX_LENGTH),
      values: {},
    });
    expect(longest.ok).toBe(true);
    // Duplicate names are allowed.
    const a = await saveScenario({ name: "Same", values: {} });
    const b = await saveScenario({ name: "Same", values: {} });
    expect(a.ok && b.ok).toBe(true);
  });

  it("allows at most 100 scenarios per user", async () => {
    const user = await createUser("limit");
    const other = await createUser("limit-other");
    const seed = await saveAs(user, "Seed");
    await prisma.simulationScenario.createMany({
      data: Array.from({ length: MAX_SCENARIOS_PER_USER - 1 }, (_, i) => ({
        ownerId: user.id,
        name: `Filler ${i}`,
        input: encodeJson(seed.input),
        result: encodeJson(seed.result),
        modelVersion: seed.modelVersion,
        registryVersion: seed.registryVersion,
        datasetVersion: seed.datasetVersion,
        computedAt: new Date(seed.computedAt),
      })),
    });
    expect(
      await prisma.simulationScenario.count({ where: { ownerId: user.id } }),
    ).toBe(MAX_SCENARIOS_PER_USER);

    signInAs(user);
    expect(await saveScenario({ name: "One too many", values: {} })).toEqual({
      ok: false,
      error: "limit_reached",
    });
    expect(await duplicateScenario({ id: seed.id })).toEqual({
      ok: false,
      error: "limit_reached",
    });
    expect(
      await prisma.simulationScenario.count({ where: { ownerId: user.id } }),
    ).toBe(MAX_SCENARIOS_PER_USER);

    // The limit is per user, and deleting frees a slot.
    await saveAs(other, "Elsewhere");
    signInAs(user);
    expect((await deleteScenario({ id: seed.id })).ok).toBe(true);
    expect((await saveScenario({ name: "Now fits", values: {} })).ok).toBe(
      true,
    );
  });
});

describe("updateScenario", () => {
  it("recomputes and overwrites name, input, result, versions and dates", async () => {
    const user = await createUser("updater");
    const original = await saveAs(user, "Before");
    // Make the stored row look old so the overwrite is observable.
    await prisma.simulationScenario.update({
      where: { id: original.id },
      data: {
        modelVersion: "0.0.1",
        registryVersion: "0",
        datasetVersion: "old",
        computedAt: new Date("2020-01-01T00:00:00Z"),
        updatedAt: new Date("2020-01-01T00:00:00Z"),
      },
    });
    signInAs(user);
    const values = { ...defaultInput(), "demography.life_expectancy": 90 };

    const result = await updateScenario({
      id: original.id,
      name: " After ",
      values,
    });

    expect(result.ok).toBe(true);
    const row = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: original.id },
    });
    expect(row.name).toBe("After");
    expect(stored(row.input)).toEqual(values);
    expect(stored(row.result)).toEqual(json(runSimulation(values as never)));
    expect(row.modelVersion).toBe(MODEL_VERSION);
    expect(row.registryVersion).toBe(REGISTRY_VERSION);
    expect(row.datasetVersion).toBe(DATASET_VERSION);
    expect(row.computedAt.getFullYear()).toBeGreaterThan(2020);
    expect(row.updatedAt.getFullYear()).toBeGreaterThan(2020);
  });

  it("validates like save and changes nothing on failure", async () => {
    const user = await createUser("update-invalid");
    const original = await saveAs(user, "Stable");
    signInAs(user);

    const invalid = await updateScenario({
      id: original.id,
      name: "Changed",
      values: { "demography.life_expectancy": 1 },
    });
    const noName = await updateScenario({
      id: original.id,
      name: " ",
      values: {},
    });

    expect(invalid).toMatchObject({ error: "invalid_input" });
    expect(noName).toMatchObject({ error: "name_required" });
    const row = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: original.id },
    });
    expect(row.name).toBe("Stable");
    expect(stored(row.input)).toEqual(original.input);
  });
});

describe("ownership (IDOR)", () => {
  it("gives the same not_found for a foreign and an unknown id and changes nothing", async () => {
    const owner = await createUser("idor-owner");
    const attacker = await createUser("idor-attacker");
    const mine = await saveAs(owner, "Private");
    await prisma.simulationScenario.update({
      where: { id: mine.id },
      data: { isShared: true, shareToken: `tok-${runId}` },
    });
    const snapshot = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: mine.id },
    });
    const total = await count();

    signInAs(attacker);
    for (const id of [mine.id, "unknown-id", ""]) {
      expect(await updateScenario({ id, name: "Hacked", values: {} })).toEqual({
        ok: false,
        error: "not_found",
      });
      expect(await deleteScenario({ id })).toEqual({
        ok: false,
        error: "not_found",
      });
      expect(await duplicateScenario({ id })).toEqual({
        ok: false,
        error: "not_found",
      });
      expect(await loadScenario({ id })).toEqual({
        ok: false,
        error: "not_found",
      });
      expect(await setScenarioSharing({ id, shared: false })).toEqual({
        ok: false,
        error: "not_found",
      });
    }

    expect(await count()).toBe(total);
    const after = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: mine.id },
    });
    expect(after).toEqual(snapshot);
    expect(await listMyScenarios(attacker.id)).toEqual([]);
  });
});

describe("loadScenario", () => {
  it("returns the stored input, result and versions without recomputing", async () => {
    const user = await createUser("loader");
    const saved = await saveAs(user, "Stored");
    // Edit the stored row to a different model version and result: load must
    // return exactly this, not a fresh calculation.
    const old = {
      ...(saved.result as unknown as Record<string, unknown>),
      modelVersion: "0.0.9",
      rating: "critical",
    };
    await prisma.simulationScenario.update({
      where: { id: saved.id },
      data: { result: encodeJson(old), modelVersion: "0.0.9" },
    });
    signInAs(user);

    const result = await loadScenario({ id: saved.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scenario.name).toBe("Stored");
    expect(result.scenario.input).toEqual(saved.input);
    expect(result.scenario.result).toEqual(old);
    expect(result.scenario.modelVersion).toBe("0.0.9");
    expect(result.scenario.modelVersion).not.toBe(MODEL_VERSION);
    expect(result.scenario.datasetVersion).toBe(DATASET_VERSION);
  });
});

describe("duplicateScenario", () => {
  it("creates an independent, unshared copy with the original calculation", async () => {
    const user = await createUser("duplicator");
    const saved = await saveAs(user, "Original");
    const shared = await setScenarioSharing({ id: saved.id, shared: true });
    expect(shared.ok).toBe(true);

    const result = await duplicateScenario({ id: saved.id, locale: "uk" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copy = result.scenario;
    expect(copy.id).not.toBe(saved.id);
    expect(copy.name).toBe("Original (копія)");
    expect(copy.isShared).toBe(false);
    expect(copy.shareToken).toBeNull();
    expect(copy.input).toEqual(saved.input);
    expect(copy.result).toEqual(saved.result);
    expect(copy.computedAt).toBe(saved.computedAt);
    const row = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: copy.id },
    });
    expect(row.ownerId).toBe(user.id);

    // Deleting the original does not touch the copy.
    expect((await deleteScenario({ id: saved.id })).ok).toBe(true);
    expect(
      await prisma.simulationScenario.count({ where: { id: copy.id } }),
    ).toBe(1);
  });

  it("uses the English label for en and keeps the name within the limit", async () => {
    const user = await createUser("duplicator-en");
    const saved = await saveAs(user, "x".repeat(SCENARIO_NAME_MAX_LENGTH));

    const result = await duplicateScenario({ id: saved.id, locale: "en" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scenario.name).toHaveLength(SCENARIO_NAME_MAX_LENGTH);
    expect(result.scenario.name.endsWith(" (copy)")).toBe(true);
  });
});

describe("deleteScenario", () => {
  it("deletes the caller's scenario", async () => {
    const user = await createUser("deleter");
    const saved = await saveAs(user, "Doomed");
    signInAs(user);
    expect(await deleteScenario({ id: saved.id })).toEqual({ ok: true });
    expect(await listMyScenarios(user.id)).toEqual([]);
    expect(await deleteScenario({ id: saved.id })).toEqual({
      ok: false,
      error: "not_found",
    });
  });
});

describe("sharing", () => {
  it("creates a token, keeps it while shared, clears it on unshare and issues a new one on re-share", async () => {
    const user = await createUser("sharer");
    const saved = await saveAs(user, "Shareable");
    signInAs(user);

    const on = await setScenarioSharing({ id: saved.id, shared: true });
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    const token = on.scenario.shareToken!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/); // 24 bytes in base64url
    expect(on.scenario.isShared).toBe(true);
    expect((await getSharedScenario(token))?.name).toBe("Shareable");

    const again = await setScenarioSharing({ id: saved.id, shared: true });
    expect(again.ok && again.scenario.shareToken).toBe(token);

    const off = await setScenarioSharing({ id: saved.id, shared: false });
    expect(off.ok && off.scenario).toMatchObject({
      isShared: false,
      shareToken: null,
    });
    const row = await prisma.simulationScenario.findUniqueOrThrow({
      where: { id: saved.id },
    });
    expect(row.shareToken).toBeNull();
    expect(await getSharedScenario(token)).toBeNull();

    const back = await setScenarioSharing({ id: saved.id, shared: true });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.scenario.shareToken).not.toBe(token);
    expect(await getSharedScenario(token)).toBeNull();
  });

  it("rejects a non-boolean flag", async () => {
    const user = await createUser("sharer-bad");
    const saved = await saveAs(user);
    expect(
      await setScenarioSharing({
        id: saved.id,
        shared: "yes" as unknown as boolean,
      }),
    ).toMatchObject({ error: "invalid_request" });
  });

  it("exposes only public fields through a share token", async () => {
    const user = await createUser("public-fields");
    const saved = await saveAs(user, "Open");
    signInAs(user);
    const on = await setScenarioSharing({ id: saved.id, shared: true });
    if (!on.ok) throw new Error("share failed");

    const shared = await getSharedScenario(on.scenario.shareToken!);

    expect(shared).not.toBeNull();
    expect(Object.keys(shared!).sort()).toEqual([
      "authorName",
      "datasetVersion",
      "input",
      "modelVersion",
      "name",
      "registryVersion",
      "result",
      "savedAt",
    ]);
    expect(shared!.authorName).toBe(`User public-fields ${runId}`);
    const serialized = JSON.stringify(shared);
    expect(serialized).not.toContain(user.id);
    expect(serialized).not.toContain(user.email);
    expect(await getSharedScenario("")).toBeNull();
    expect(await getSharedScenario("no-such-token")).toBeNull();
  });

  it("does not resolve a token of a scenario that is not shared", async () => {
    const user = await createUser("hidden");
    const saved = await saveAs(user);
    await prisma.simulationScenario.update({
      where: { id: saved.id },
      data: { shareToken: `leftover-${runId}`, isShared: false },
    });
    expect(await getSharedScenario(`leftover-${runId}`)).toBeNull();
  });
});

describe("listMyScenarios", () => {
  it("lists only the caller's scenarios, newest update first", async () => {
    const user = await createUser("lister");
    const other = await createUser("lister-other");
    const first = await saveAs(user, "First");
    const second = await saveAs(user, "Second");
    await saveAs(other, "Not mine");

    expect((await listMyScenarios(user.id)).map((s) => s.name)).toEqual([
      "Second",
      "First",
    ]);

    signInAs(user);
    await updateScenario({ id: first.id, name: "First", values: {} });
    const names = (await listMyScenarios(user.id)).map((s) => s.id);
    expect(names).toEqual([first.id, second.id]);
  });
});
