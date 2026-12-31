// @vitest-environment node
import { Prisma } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isDatabaseError, logDatabaseError } from "@/lib/database-error";

const known = () =>
  new Prisma.PrismaClientKnownRequestError("secret message", {
    code: "P2021",
    clientVersion: "test",
  });

describe("isDatabaseError", () => {
  it("is true for Prisma request, initialization and validation errors", () => {
    expect(isDatabaseError(known())).toBe(true);
    expect(
      isDatabaseError(
        new Prisma.PrismaClientInitializationError("x", "test", "P1001"),
      ),
    ).toBe(true);
    expect(
      isDatabaseError(
        new Prisma.PrismaClientValidationError("x", {
          clientVersion: "test",
        }),
      ),
    ).toBe(true);
    expect(
      isDatabaseError(
        new Prisma.PrismaClientUnknownRequestError("x", {
          clientVersion: "test",
        }),
      ),
    ).toBe(true);
  });

  it("is true for a refused connection", () => {
    expect(
      isDatabaseError(Object.assign(new Error("x"), { code: "ECONNREFUSED" })),
    ).toBe(true);
  });

  it("is false for ordinary errors and non-errors", () => {
    expect(isDatabaseError(new Error("boom"))).toBe(false);
    expect(isDatabaseError(new TypeError("boom"))).toBe(false);
    expect(
      isDatabaseError(Object.assign(new Error("x"), { code: "EACCES" })),
    ).toBe(false);
    expect(isDatabaseError(null)).toBe(false);
    expect(isDatabaseError("P2021")).toBe(false);
  });
});

describe("logDatabaseError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs once with the name and code, never the message or stack", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logDatabaseError("ctx", known());
    expect(spy).toHaveBeenCalledTimes(1);
    const line = spy.mock.calls[0].join(" ");
    expect(line).toContain("PrismaClientKnownRequestError");
    expect(line).toContain("P2021");
    expect(line).not.toContain("secret message");
    expect(line).not.toContain("at ");
  });
});
