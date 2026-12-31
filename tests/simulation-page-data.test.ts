// @vitest-environment node
import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({
  listMyScenarios: vi.fn(),
  getSharedScenario: vi.fn(),
}));
vi.mock("@/lib/simulation-scenarios", () => data);

import { loadSimulationPageData } from "@/lib/simulation-page-data";

const dbError = () =>
  new Prisma.PrismaClientKnownRequestError(
    "postgresql://user:password@host/db is down",
    { code: "P2021", clientVersion: "test" },
  );
const summary = { id: "s1", name: "A" };
const shared = { name: "Shared" };

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("loadSimulationPageData", () => {
  it("returns both results and no flags on success", async () => {
    data.listMyScenarios.mockResolvedValue([summary]);
    data.getSharedScenario.mockResolvedValue(shared);
    expect(
      await loadSimulationPageData({ userId: "u1", sharedToken: "tok" }),
    ).toEqual({
      scenarios: [summary],
      sharedScenario: shared,
      scenariosUnavailable: false,
      sharedUnavailable: false,
    });
    expect(log).not.toHaveBeenCalled();
  });

  it("does not query for a visitor without a token", async () => {
    const result = await loadSimulationPageData({
      userId: null,
      sharedToken: "",
    });
    expect(result).toEqual({
      scenarios: [],
      sharedScenario: null,
      scenariosUnavailable: false,
      sharedUnavailable: false,
    });
    expect(data.listMyScenarios).not.toHaveBeenCalled();
    expect(data.getSharedScenario).not.toHaveBeenCalled();
  });

  it("flags the scenario list on a database error and logs it safely", async () => {
    data.listMyScenarios.mockRejectedValue(dbError());
    data.getSharedScenario.mockResolvedValue(shared);
    const result = await loadSimulationPageData({
      userId: "u1",
      sharedToken: "tok",
    });
    expect(result).toEqual({
      scenarios: [],
      sharedScenario: shared,
      scenariosUnavailable: true,
      sharedUnavailable: false,
    });
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0].join(" ");
    expect(line).toContain("P2021");
    expect(line).toContain("PrismaClientKnownRequestError");
    expect(line).not.toContain("password");
    expect(line).not.toContain("postgresql");
  });

  it("flags the shared scenario on a database error", async () => {
    data.listMyScenarios.mockResolvedValue([summary]);
    data.getSharedScenario.mockRejectedValue(dbError());
    expect(
      await loadSimulationPageData({ userId: "u1", sharedToken: "tok" }),
    ).toEqual({
      scenarios: [summary],
      sharedScenario: null,
      scenariosUnavailable: false,
      sharedUnavailable: true,
    });
  });

  it("treats an unknown token as no outage", async () => {
    data.getSharedScenario.mockResolvedValue(null);
    const result = await loadSimulationPageData({
      userId: null,
      sharedToken: "nope",
    });
    expect(result.sharedScenario).toBeNull();
    expect(result.sharedUnavailable).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it("lets a non-database error propagate from either query", async () => {
    data.listMyScenarios.mockRejectedValue(new TypeError("bug"));
    data.getSharedScenario.mockResolvedValue(null);
    await expect(
      loadSimulationPageData({ userId: "u1", sharedToken: "" }),
    ).rejects.toThrow("bug");

    data.listMyScenarios.mockResolvedValue([]);
    data.getSharedScenario.mockRejectedValue(new RangeError("bug2"));
    await expect(
      loadSimulationPageData({ userId: "u1", sharedToken: "t" }),
    ).rejects.toThrow("bug2");
  });
});
