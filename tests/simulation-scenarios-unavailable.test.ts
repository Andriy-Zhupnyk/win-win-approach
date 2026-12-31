// @vitest-environment node
//
// Spec 0028: every scenario Server Action answers `unavailable` when the data
// layer fails with a database error, and still throws for other errors. The
// data layer and the session are mocked (no database needed).
import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: async () => ({ user: { id: "u1", role: "MEMBER" } }),
}));

const data = vi.hoisted(() => ({
  changeScenarioSharing: vi.fn(),
  copyScenario: vi.fn(),
  countScenarios: vi.fn(),
  createScenario: vi.fn(),
  getScenario: vi.fn(),
  overwriteScenario: vi.fn(),
  removeScenario: vi.fn(),
}));
vi.mock("@/lib/simulation-scenarios", () => data);

import {
  deleteScenario,
  duplicateScenario,
  loadScenario,
  saveScenario,
  setScenarioSharing,
  updateScenario,
} from "@/app/[locale]/simulation/actions";

const dbError = () =>
  new Prisma.PrismaClientKnownRequestError("table is missing", {
    code: "P2021",
    clientVersion: "test",
  });

const calls = {
  save: () => saveScenario({ name: "x", values: {} }),
  update: () => updateScenario({ id: "s1", name: "x", values: {} }),
  load: () => loadScenario({ id: "s1" }),
  duplicate: () => duplicateScenario({ id: "s1" }),
  delete: () => deleteScenario({ id: "s1" }),
  share: () => setScenarioSharing({ id: "s1", shared: true }),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  data.countScenarios.mockResolvedValue(0);
  data.getScenario.mockResolvedValue({ id: "s1", name: "n" });
});
afterEach(() => vi.restoreAllMocks());

describe("database failure", () => {
  it.each(Object.keys(calls) as (keyof typeof calls)[])(
    "%s returns unavailable and logs the code only",
    async (name) => {
      for (const fn of Object.values(data)) fn.mockRejectedValue(dbError());
      expect(await calls[name]()).toEqual({ ok: false, error: "unavailable" });
      const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
      expect(logged).toContain("P2021");
      expect(logged).not.toContain("table is missing");
    },
  );

  it("keeps the other codes when the database is healthy", async () => {
    data.removeScenario.mockResolvedValue(false);
    expect(await calls.delete()).toEqual({ ok: false, error: "not_found" });
    expect(await saveScenario({ name: " ", values: {} })).toEqual({
      ok: false,
      error: "name_required",
    });
  });

  it("does not swallow an error that is not a database error", async () => {
    data.removeScenario.mockRejectedValue(new TypeError("bug"));
    await expect(calls.delete()).rejects.toThrow("bug");
  });
});
