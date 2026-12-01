// @vitest-environment node
//
// Guard for spec 0022: the partial unique index on the normalized label of
// PUBLISHED and DRAFT InformationVersion rows exists only in migration SQL
// (Prisma cannot express it), like the single-PUBLISHED index of spec 0011.
// If a later `prisma migrate dev` ever drops it, this fails after
// `migrate deploy`. It also proves the migration applies on data that
// already holds duplicate ARCHIVED labels (production has two "GS 0.3").
//
// Read-only catalog queries and a rolled-back scratch schema are the only raw
// SQL here; Prisma has no model for `pg_indexes` or for DDL.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

const INDEX_NAME = "InformationVersion_live_label_key";
const MIGRATION_SQL = readFileSync(
  path.join(
    process.cwd(),
    "prisma/migrations/20261201120000_unique_information_version_label/migration.sql",
  ),
  "utf8",
);

const prisma = new PrismaClient();

afterAll(async () => {
  await prisma.$disconnect();
});

describe("unique live-label InformationVersion index", () => {
  it("exists as a partial unique index on the normalized label", async () => {
    const rows = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef
      FROM pg_indexes
      WHERE schemaname = current_schema()
        AND tablename = 'InformationVersion'
        AND indexname = ${INDEX_NAME}
    `;

    expect(
      rows,
      `Partial unique index "${INDEX_NAME}" is missing. A migration probably dropped it; ` +
        `edit the new (unapplied) migration to remove the DROP INDEX; never edit an applied one.`,
    ).toHaveLength(1);
    expect(rows[0].indexdef).toMatch(/CREATE UNIQUE INDEX/);
    expect(rows[0].indexdef).toMatch(/lower\(btrim\("versionLabel"\)\)/);
    expect(rows[0].indexdef).toMatch(/WHERE.*status.*PUBLISHED.*DRAFT/);
    expect(rows[0].indexdef).not.toMatch(/ARCHIVED/);
  });

  it("the single-PUBLISHED index is still there next to it", async () => {
    const rows = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = current_schema()
        AND tablename = 'InformationVersion'
        AND indexname = 'InformationVersion_single_published_key'
    `;
    expect(rows).toHaveLength(1);
  });
});

// Runs `fn` inside a transaction on a throw-away copy of the table (columns
// only: no indexes, no foreign keys) and always rolls back.
async function inScratchTable<T>(
  fn: (
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  ) => Promise<T>,
): Promise<T> {
  const rollback = new Error("rollback");
  let result: T | undefined;
  await prisma
    .$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE SCHEMA mig_0022_scratch`);
      await tx.$executeRawUnsafe(
        `SET LOCAL search_path TO mig_0022_scratch, public`,
      );
      await tx.$executeRawUnsafe(
        `CREATE TABLE "InformationVersion" (LIKE public."InformationVersion" INCLUDING DEFAULTS)`,
      );
      result = await fn(tx);
      throw rollback;
    })
    .catch((error) => {
      if (error !== rollback) throw error;
    });
  return result as T;
}

function insertRow(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  id: string,
  label: string,
  status: string,
) {
  return tx.$executeRawUnsafe(
    `INSERT INTO "InformationVersion" (id, "versionLabel", title, body, status, "authorId", "updatedAt")
     VALUES ($1, $2, 't', 'b', $3::public."InformationStatus", 'a', now())`,
    id,
    label,
    status,
  );
}

describe("migration 20261201120000_unique_information_version_label", () => {
  it("applies on data with duplicate ARCHIVED labels, without losing rows", async () => {
    const count = await inScratchTable(async (tx) => {
      await insertRow(tx, "1", "GS 0.3", "ARCHIVED");
      await insertRow(tx, "2", "gs 0.3 ", "ARCHIVED");
      await insertRow(tx, "3", "GS 0.3", "PUBLISHED");
      await insertRow(tx, "4", "Other", "DRAFT");

      await tx.$executeRawUnsafe(MIGRATION_SQL);

      const rows = await tx.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM "InformationVersion"`,
      );
      return Number(rows[0].n);
    });

    expect(count).toBe(4);
  });

  it("then rejects a live duplicate (any case, any spacing) but not an archived one", async () => {
    const outcome = await inScratchTable(async (tx) => {
      await tx.$executeRawUnsafe(MIGRATION_SQL);
      await insertRow(tx, "1", "GS 0.3", "PUBLISHED");

      const attempt = async (id: string, label: string, status: string) => {
        await tx.$executeRawUnsafe(`SAVEPOINT s`);
        try {
          await insertRow(tx, id, label, status);
          await tx.$executeRawUnsafe(`RELEASE SAVEPOINT s`);
          return "ok";
        } catch {
          await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT s`);
          return "duplicate";
        }
      };
      return {
        sameDraft: await attempt("2", "  gs 0.3", "DRAFT"),
        archived: await attempt("3", "GS 0.3", "ARCHIVED"),
        other: await attempt("4", "GS 0.4", "DRAFT"),
      };
    });

    expect(outcome).toEqual({
      sameDraft: "duplicate",
      archived: "ok",
      other: "ok",
    });
  });

  it("fails loudly (and deletes nothing) when live rows already collide", async () => {
    const result = await inScratchTable(async (tx) => {
      await insertRow(tx, "1", "Same", "DRAFT");
      await insertRow(tx, "2", "SAME ", "DRAFT");
      await tx.$executeRawUnsafe(`SAVEPOINT s`);
      let failed = false;
      try {
        await tx.$executeRawUnsafe(MIGRATION_SQL);
      } catch {
        failed = true;
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT s`);
      }
      const rows = await tx.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM "InformationVersion"`,
      );
      return { failed, rows: Number(rows[0].n) };
    });

    expect(result).toEqual({ failed: true, rows: 2 });
  });
});
