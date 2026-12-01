// @vitest-environment node
//
// Integration tests for spec 0022 (unique labels, editing PUBLISHED/DRAFT
// versions, "create a draft from this version") against a real Postgres
// database, same conventions as tests/admin-actions.test.ts. The session is
// mocked: `auth()` returns whichever user the test selects.
import { randomUUID } from "node:crypto";
import {
  BodyFormat,
  InformationStatus,
  PrismaClient,
  Role,
} from "@prisma/client";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { takePublishedSlot } from "./helpers/published-slot";

const revalidate = vi.hoisted(() => vi.fn());
const mockSession = vi.hoisted(() => ({
  current: null as null | { user: { id: string; role: string } },
}));

vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
vi.mock("@/lib/auth", () => ({
  auth: async () => mockSession.current,
}));

import {
  createDraftFromVersionAction,
  createVersionAction,
  publishVersionAction,
  updateVersionAction,
} from "@/app/[locale]/admin/actions";
import { getCurrentVersion } from "@/lib/information";
import { BODY_MAX_LENGTH } from "@/lib/information-limits";
import { plainTextToHtml } from "@/lib/rich-text";

const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
const label = (name: string) => `T22-${runId}-${name}`;

let adminId: string;
let otherAdminId: string;
let memberId: string;
let restorePublished: () => Promise<void>;

function formDataFor(fields: Record<string, string>) {
  const formData = new FormData();
  formData.set("locale", "en");
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return formData;
}

function editFields(id: string, name: string, extra: Record<string, string>) {
  return {
    id,
    versionLabel: label(name),
    title: `Title ${name}`,
    body: `<p>Body ${name}</p>`,
    ...extra,
  };
}

function signInAs(id: string, role: Role) {
  mockSession.current = { user: { id, role } };
}

function findByLabel(name: string) {
  return prisma.informationVersion.findFirst({
    where: { versionLabel: label(name) },
  });
}

function reload(id: string) {
  return prisma.informationVersion.findUniqueOrThrow({ where: { id } });
}

async function makeVersion(
  name: string,
  status: InformationStatus,
  extra: Partial<{
    versionLabel: string;
    bodyFormat: BodyFormat;
    body: string;
    bodyUk: string | null;
    titleUk: string | null;
  }> = {},
) {
  return prisma.informationVersion.create({
    data: {
      versionLabel: label(name),
      title: `Title ${name}`,
      body: `Body ${name}`,
      status,
      publishedAt: status === InformationStatus.DRAFT ? null : new Date(),
      authorId: adminId,
      ...extra,
    },
  });
}

async function redirectTarget(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    // Next's redirect() throws an error whose digest carries the target URL.
    return String((error as { digest?: string }).digest ?? "");
  }
  return "";
}

beforeAll(async () => {
  restorePublished = await takePublishedSlot(prisma);
  const make = (name: string, role: Role) =>
    prisma.user.create({
      data: {
        email: `${name}-${runId}@test.winwinapproach.invalid`,
        displayName: name,
        role,
      },
    });
  const [admin, otherAdmin, member] = await Promise.all([
    make("admin22", Role.ADMIN),
    make("admin22b", Role.ADMIN),
    make("member22", Role.MEMBER),
  ]);
  adminId = admin.id;
  otherAdminId = otherAdmin.id;
  memberId = member.id;
});

beforeEach(async () => {
  mockSession.current = null;
  revalidate.mockClear();
  await prisma.informationVersion.deleteMany({
    // Insensitive and "contains": some tests store upper-cased or padded labels.
    where: {
      versionLabel: { contains: `T22-${runId}`, mode: "insensitive" },
    },
  });
  await prisma.informationVersion.updateMany({
    where: { status: InformationStatus.PUBLISHED },
    data: { status: InformationStatus.ARCHIVED },
  });
});

afterAll(async () => {
  const ids = [adminId, otherAdminId, memberId];
  await prisma.informationVersion.deleteMany({
    where: { authorId: { in: ids } },
  });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await restorePublished();
  await prisma.$disconnect();
});

describe("unique version label", () => {
  it("refuses a duplicate on create, ignoring case and surrounding spaces", async () => {
    await makeVersion("dup", InformationStatus.DRAFT);
    signInAs(adminId, Role.ADMIN);

    for (const variant of [
      label("dup"),
      label("dup").toUpperCase(),
      `  ${label("dup")}  `,
    ]) {
      for (const intent of ["draft", "publish"]) {
        const result = await createVersionAction(
          {},
          formDataFor({
            versionLabel: variant,
            title: "T",
            body: "B",
            intent,
          }),
        );
        expect(result.error).toMatch(/already has this label/i);
        // Echoes the input back so the form keeps it.
        expect(result.values?.title).toBe("T");
      }
    }
    expect(
      await prisma.informationVersion.count({
        where: { versionLabel: { startsWith: `T22-${runId}-dup` } },
      }),
    ).toBe(1);
  });

  it("a refused publish does not archive the current version", async () => {
    const live = await makeVersion("live", InformationStatus.PUBLISHED);
    await makeVersion("dup", InformationStatus.DRAFT);
    signInAs(adminId, Role.ADMIN);

    const result = await createVersionAction(
      {},
      formDataFor({
        versionLabel: label("dup"),
        title: "T",
        body: "B",
        intent: "publish",
      }),
    );

    expect(result.error).toMatch(/already has this label/i);
    expect((await reload(live.id)).status).toBe(InformationStatus.PUBLISHED);
  });

  it("refuses a label equal to an ARCHIVED version too", async () => {
    await makeVersion("old", InformationStatus.ARCHIVED);
    signInAs(adminId, Role.ADMIN);

    const result = await createVersionAction(
      {},
      formDataFor({
        versionLabel: label("old").toLowerCase(),
        title: "T",
        body: "B",
        intent: "draft",
      }),
    );

    expect(result.error).toMatch(/already has this label/i);
  });

  it("translates the duplicate error", async () => {
    await makeVersion("ukdup", InformationStatus.DRAFT);
    signInAs(adminId, Role.ADMIN);

    const result = await createVersionAction(
      {},
      formDataFor({
        locale: "uk",
        versionLabel: label("ukdup"),
        title: "T",
        body: "B",
        intent: "draft",
      }),
    );

    expect(result.error).toMatch(/вже має таку назву/);
  });

  it("two simultaneous creates with the same label: exactly one wins (database index)", async () => {
    signInAs(adminId, Role.ADMIN);
    const attempt = (title: string) =>
      createVersionAction(
        {},
        formDataFor({
          versionLabel: label("race"),
          title,
          body: "B",
          intent: "draft",
        }),
      );

    const results = await Promise.all([attempt("A"), attempt("B")]);

    expect(results.filter((r) => r.success === "draft")).toHaveLength(1);
    const loser = results.find((r) => r.success !== "draft");
    expect(loser?.error).toMatch(/already has this label/i);
    expect(
      await prisma.informationVersion.count({
        where: { versionLabel: label("race") },
      }),
    ).toBe(1);
  });

  it("publishing a draft keeps its own label, but is refused if it equals another version's", async () => {
    const draft = await makeVersion("pub", InformationStatus.DRAFT);
    signInAs(adminId, Role.ADMIN);
    const ok = await publishVersionAction({}, formDataFor({ id: draft.id }));
    expect(ok).toEqual({ success: true });

    // A row written around the server checks with a clashing label (an
    // ARCHIVED row is outside the database index).
    await prisma.informationVersion.create({
      data: {
        versionLabel: ` ${label("clash").toUpperCase()}`,
        title: "t",
        body: "b",
        status: InformationStatus.ARCHIVED,
        authorId: adminId,
      },
    });
    const clashing = await makeVersion("clash", InformationStatus.DRAFT);
    const refused = await publishVersionAction(
      {},
      formDataFor({ id: clashing.id }),
    );
    expect(refused.error).toMatch(/already has this label/i);
    expect((await reload(clashing.id)).status).toBe(InformationStatus.DRAFT);
    // The previously published version was not archived by the refused publish.
    expect((await reload(draft.id)).status).toBe(InformationStatus.PUBLISHED);
  });
});

describe("updateVersionAction", () => {
  it("edits the PUBLISHED version in place and the public page shows it at once", async () => {
    const live = await makeVersion("live", InformationStatus.PUBLISHED, {
      titleUk: "Старий",
      bodyUk: "<p>Старий текст</p>",
      bodyFormat: BodyFormat.HTML,
    });
    signInAs(adminId, Role.ADMIN);

    const result = await updateVersionAction(
      {},
      formDataFor(
        editFields(live.id, "live2", {
          title: " Fixed title ",
          body: '<p>Fixed <script>x()</script><strong>body</strong></p><p onclick="a()">two</p>',
          titleUk: "Виправлено",
          bodyUk: "<p>Новий текст</p>",
        }),
      ),
    );

    expect(result.success).toBe("saved");
    expect(revalidate).toHaveBeenCalledWith("/", "layout");
    const after = await reload(live.id);
    expect(after).toMatchObject({
      versionLabel: label("live2"),
      title: "Fixed title",
      body: "<p>Fixed <strong>body</strong></p><p>two</p>",
      titleUk: "Виправлено",
      bodyUk: "<p>Новий текст</p>",
      bodyFormat: BodyFormat.HTML,
      status: InformationStatus.PUBLISHED,
      authorId: adminId,
    });
    expect(after.publishedAt).toEqual(live.publishedAt);
    expect(after.updatedAt.getTime()).toBeGreaterThan(live.updatedAt.getTime());
    expect((await getCurrentVersion("en"))?.title).toBe("Fixed title");
    expect((await getCurrentVersion("uk"))?.title).toBe("Виправлено");
  });

  it("edits a DRAFT (status stays DRAFT, no publishedAt) and may keep its own label", async () => {
    const draft = await makeVersion("draft", InformationStatus.DRAFT);
    signInAs(adminId, Role.ADMIN);

    const sameLabel = await updateVersionAction(
      {},
      formDataFor(
        editFields(draft.id, "draft", {
          // Same label in another case and with spaces: it is the same row.
          versionLabel: `  ${label("draft").toUpperCase()} `,
          title: "New",
          bodyUk: "<p></p>",
        }),
      ),
    );

    expect(sameLabel.success).toBe("saved");
    expect(await reload(draft.id)).toMatchObject({
      title: "New",
      status: InformationStatus.DRAFT,
      publishedAt: null,
      bodyUk: null,
      titleUk: null,
    });
  });

  it("refuses renaming to another version's label (any status, case, spaces) and changes nothing", async () => {
    const live = await makeVersion("live", InformationStatus.PUBLISHED);
    const draft = await makeVersion("draft", InformationStatus.DRAFT);
    await makeVersion("arch", InformationStatus.ARCHIVED);
    signInAs(adminId, Role.ADMIN);

    for (const [target, victim] of [
      [draft, "live"],
      [live, "draft"],
      [live, "arch"],
    ] as const) {
      const result = await updateVersionAction(
        {},
        formDataFor(
          editFields(target.id, victim, {
            versionLabel: ` ${label(victim).toUpperCase()}`,
            title: "Changed",
          }),
        ),
      );
      expect(result.error).toMatch(/already has this label/i);
    }
    expect(await reload(live.id)).toMatchObject({
      versionLabel: label("live"),
      title: "Title live",
    });
    expect(await reload(draft.id)).toMatchObject({
      versionLabel: label("draft"),
      title: "Title draft",
    });
  });

  it("refuses an ARCHIVED version, also by forged id, and changes nothing", async () => {
    const archived = await makeVersion("arch", InformationStatus.ARCHIVED);
    signInAs(adminId, Role.ADMIN);

    for (const id of [archived.id, "does-not-exist", ""]) {
      const result = await updateVersionAction(
        {},
        formDataFor(editFields(id, "arch2", { title: "Hacked" })),
      );
      expect(result.error).toMatch(/cannot be edited/i);
    }
    expect(await reload(archived.id)).toEqual(archived);
    expect(await findByLabel("arch2")).toBeNull();
  });

  it("rejects a member, a visitor and a stale admin token without writing anything", async () => {
    const live = await makeVersion("live", InformationStatus.PUBLISHED);

    signInAs(memberId, Role.MEMBER);
    const asMember = await updateVersionAction(
      {},
      formDataFor(editFields(live.id, "live", { title: "Hacked" })),
    );
    expect(asMember.error).toMatch(/permission/i);

    mockSession.current = null;
    const anonymous = await updateVersionAction(
      {},
      formDataFor(editFields(live.id, "live", { title: "Hacked" })),
    );
    expect(anonymous.error).toMatch(/logged in/i);

    // A JWT that still says ADMIN for a user who is a MEMBER in the database.
    signInAs(memberId, Role.ADMIN);
    const stale = await updateVersionAction(
      {},
      formDataFor(editFields(live.id, "live", { title: "Hacked" })),
    );
    expect(stale.error).toMatch(/permission/i);

    expect(await reload(live.id)).toEqual(live);
  });

  it("takes the actor from the session, never from the form", async () => {
    const draft = await makeVersion("draft", InformationStatus.DRAFT);
    signInAs(otherAdminId, Role.ADMIN);

    const result = await updateVersionAction(
      {},
      formDataFor(
        editFields(draft.id, "draft", {
          authorId: memberId,
          actorId: memberId,
          status: "PUBLISHED",
          publishedAt: new Date().toISOString(),
        }),
      ),
    );

    expect(result.success).toBe("saved");
    // The form's author/status fields are ignored; the row keeps its author.
    expect(await reload(draft.id)).toMatchObject({
      authorId: adminId,
      status: InformationStatus.DRAFT,
      publishedAt: null,
    });
  });

  it("applies the same validation as creation (sanitizer, limits, images)", async () => {
    const draft = await makeVersion("draft", InformationStatus.DRAFT);
    signInAs(adminId, Role.ADMIN);
    const img =
      '<p>t</p><img src="/api/dev-images/image-aaaaaaaaaaaaaaaaaaaaaaaa.png" alt="a">';

    const cases: [Record<string, string>, RegExp][] = [
      [{ versionLabel: "  " }, /label is required/i],
      [{ title: "" }, /title and body/i],
      [{ body: "<p></p>" }, /title and body/i],
      [{ body: "x".repeat(BODY_MAX_LENGTH + 1) }, /at most/i],
      [{ title: "x".repeat(201) }, /at most 200/i],
      [{ body: img.repeat(21) }, /at most 20 images/i],
      [{ bodyUk: img.repeat(21) }, /at most 20 images/i],
    ];
    for (const [extra, message] of cases) {
      const result = await updateVersionAction(
        {},
        formDataFor(editFields(draft.id, "draft", extra)),
      );
      expect(result.error).toMatch(message);
    }
    expect((await reload(draft.id)).title).toBe("Title draft");

    const foreign = await updateVersionAction(
      {},
      formDataFor(
        editFields(draft.id, "draft", {
          body: '<p>x</p><img src="https://evil.example/a.png" alt="e">',
        }),
      ),
    );
    expect(foreign.success).toBe("saved");
    expect((await reload(draft.id)).body).toBe("<p>x</p>");
  });

  it("saves a PLAIN version as HTML (bodyFormat HTML)", async () => {
    const plain = await makeVersion("plain", InformationStatus.PUBLISHED, {
      body: "First paragraph\n\nSecond <b>one</b>",
      bodyFormat: BodyFormat.PLAIN,
    });
    expect(plain.bodyFormat).toBe(BodyFormat.PLAIN);
    signInAs(adminId, Role.ADMIN);

    // What the editor is given for a PLAIN body, then saved back unchanged.
    const asHtml = plainTextToHtml(plain.body);
    expect(asHtml).toBe(
      "<p>First paragraph</p><p>Second &lt;b&gt;one&lt;/b&gt;</p>",
    );
    const result = await updateVersionAction(
      {},
      formDataFor(editFields(plain.id, "plain", { body: asHtml })),
    );

    expect(result.success).toBe("saved");
    expect(await reload(plain.id)).toMatchObject({
      bodyFormat: BodyFormat.HTML,
      body: asHtml,
    });
  });

  it("two simultaneous renames to the same label: exactly one wins", async () => {
    const a = await makeVersion("a", InformationStatus.DRAFT);
    const b = await makeVersion("b", InformationStatus.DRAFT);
    signInAs(adminId, Role.ADMIN);

    const results = await Promise.all(
      [a, b].map((v) =>
        updateVersionAction(
          {},
          formDataFor(editFields(v.id, "same", { title: "X" })),
        ),
      ),
    );

    expect(results.filter((r) => r.success === "saved")).toHaveLength(1);
    expect(results.find((r) => r.success !== "saved")?.error).toMatch(
      /already has this label/i,
    );
    expect(
      await prisma.informationVersion.count({
        where: { versionLabel: label("same") },
      }),
    ).toBe(1);
  });
});

describe("createDraftFromVersionAction", () => {
  it("copies an ARCHIVED version into a new DRAFT without touching the source or the published one", async () => {
    const live = await makeVersion("live", InformationStatus.PUBLISHED);
    const archived = await makeVersion("arch", InformationStatus.ARCHIVED, {
      body: "<p>Archived body</p>",
      bodyFormat: BodyFormat.HTML,
      titleUk: "Архів",
      bodyUk: "<p>Архівний</p>",
    });
    signInAs(otherAdminId, Role.ADMIN);

    const target = await redirectTarget(
      createDraftFromVersionAction(
        {},
        formDataFor({ id: archived.id, authorId: memberId }),
      ),
    );

    const copy = await findByLabel("arch (copy)");
    expect(copy).toMatchObject({
      status: InformationStatus.DRAFT,
      publishedAt: null,
      title: archived.title,
      body: archived.body,
      titleUk: "Архів",
      bodyUk: "<p>Архівний</p>",
      bodyFormat: BodyFormat.HTML,
      authorId: otherAdminId,
    });
    expect(copy?.id).not.toBe(archived.id);
    expect(target).toContain(`/en/admin/versions/${copy?.id}/edit`);
    expect(await reload(archived.id)).toEqual(archived);
    expect(await reload(live.id)).toEqual(live);
    expect((await getCurrentVersion("en"))?.id).toBe(live.id);
  });

  it("copies the published version and picks a free label when (copy) is taken", async () => {
    const live = await makeVersion("live", InformationStatus.PUBLISHED, {
      bodyFormat: BodyFormat.PLAIN,
    });
    await makeVersion("live (copy)", InformationStatus.ARCHIVED);
    signInAs(adminId, Role.ADMIN);

    await redirectTarget(
      createDraftFromVersionAction({}, formDataFor({ id: live.id })),
    );
    await redirectTarget(
      createDraftFromVersionAction({}, formDataFor({ id: live.id })),
    );

    const copy2 = await findByLabel("live (copy 2)");
    const copy3 = await findByLabel("live (copy 3)");
    expect(copy2).toMatchObject({
      status: InformationStatus.DRAFT,
      bodyFormat: BodyFormat.PLAIN,
      body: live.body,
    });
    expect(copy3?.status).toBe(InformationStatus.DRAFT);
    expect(await reload(live.id)).toEqual(live);
  });

  it("concurrent copies of the same version both succeed with distinct labels", async () => {
    const archived = await makeVersion("arch", InformationStatus.ARCHIVED);
    signInAs(adminId, Role.ADMIN);

    await Promise.all(
      [1, 2].map(() =>
        redirectTarget(
          createDraftFromVersionAction({}, formDataFor({ id: archived.id })),
        ),
      ),
    );

    expect(
      await prisma.informationVersion.count({
        where: {
          versionLabel: { startsWith: label("arch (copy") },
          status: InformationStatus.DRAFT,
        },
      }),
    ).toBe(2);
  });

  it("rejects non-admins and unknown ids without creating anything", async () => {
    const archived = await makeVersion("arch", InformationStatus.ARCHIVED);
    const copies = () =>
      prisma.informationVersion.count({
        where: { versionLabel: { startsWith: label("arch (copy") } },
      });

    signInAs(memberId, Role.MEMBER);
    expect(
      (await createDraftFromVersionAction({}, formDataFor({ id: archived.id })))
        .error,
    ).toMatch(/permission/i);

    mockSession.current = null;
    expect(
      (await createDraftFromVersionAction({}, formDataFor({ id: archived.id })))
        .error,
    ).toMatch(/logged in/i);

    signInAs(adminId, Role.ADMIN);
    expect(
      (await createDraftFromVersionAction({}, formDataFor({ id: "nope" })))
        .error,
    ).toMatch(/no longer exists/i);

    expect(await copies()).toBe(0);
  });
});
