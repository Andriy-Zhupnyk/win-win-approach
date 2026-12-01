import { randomUUID } from "node:crypto";
import { InformationStatus, PrismaClient, Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import uk from "../messages/uk.json";
import { takePublishedSlot } from "../tests/helpers/published-slot";

// Spec 0022 test plan: an administrator edits the published version and sees
// the change on / in both locales; a duplicate label is refused; a draft is
// created from an archived version (which itself stays unchanged). Edits the
// single PUBLISHED version, so it runs in its own `chromium-edit-version`
// project after all the others (see playwright.config.ts). Every label
// carries the per-run id.
const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
const password = "a-strong-enough-password";
const adminEmail = `edit-admin-e2e-${runId}@test.winwinapproach.invalid`;
const m = en.admin;

let adminId: string;
let restorePublished: () => Promise<void>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  restorePublished = await takePublishedSlot(prisma);
  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      displayName: `Edit Admin ${runId}`,
      role: Role.ADMIN,
      passwordHash: await hash(password, 4),
    },
  });
  adminId = admin.id;
});

test.beforeEach(async () => {
  await prisma.informationVersion.deleteMany({ where: { authorId: adminId } });
  await prisma.informationVersion.create({
    data: {
      versionLabel: `ED LIVE ${runId}`,
      title: `Live title ${runId}`,
      body: "Live body",
      titleUk: `Живий заголовок ${runId}`,
      bodyUk: "Живий текст",
      status: InformationStatus.PUBLISHED,
      publishedAt: new Date("2030-01-01T00:00:00Z"),
      authorId: adminId,
    },
  });
});

test.afterAll(async () => {
  await prisma.informationVersion.deleteMany({ where: { authorId: adminId } });
  await prisma.user.deleteMany({ where: { email: adminEmail } });
  await restorePublished();
  await prisma.$disconnect();
});

async function login(page: Page) {
  await page.goto("/en/login");
  await page.getByLabel(en.auth.login.emailLabel).fill(adminEmail);
  await page.getByLabel(en.auth.login.passwordLabel).fill(password);
  await page.getByRole("button", { name: en.auth.login.submit }).click();
  await expect(page).toHaveURL("/en");
}

test("admin edits the published version and visitors see it in both locales", async ({
  page,
}) => {
  const live = await prisma.informationVersion.findFirstOrThrow({
    where: { versionLabel: `ED LIVE ${runId}` },
  });
  await login(page);
  await page.goto("/en/admin");

  const row = page.getByTestId(`admin-version-ED LIVE ${runId}`);
  await expect(row).toContainText(m.status.PUBLISHED);
  await row.getByRole("link", { name: m.list.edit }).click();
  await expect(page).toHaveURL(`/en/admin/versions/${live.id}/edit`);

  // The form is pre-filled, including the rich-text editors.
  await expect(page.getByLabel(m.form.versionLabel)).toHaveValue(
    `ED LIVE ${runId}`,
  );
  await expect(page.getByLabel(m.form.title, { exact: true })).toHaveValue(
    `Live title ${runId}`,
  );
  await expect(page.getByTestId("editor-body")).toContainText("Live body");

  await page
    .getByLabel(m.form.title, { exact: true })
    .fill(`Fixed title ${runId}`);
  await page
    .getByLabel(m.form.titleUk, { exact: true })
    .fill(`Виправлений заголовок ${runId}`);
  await page.getByTestId("editor-body").fill("Fixed body");
  await page.getByRole("button", { name: m.form.save }).click();
  await expect(page.getByText(m.form.saved)).toBeVisible();

  await page.goto("/en");
  await expect(
    page.getByRole("heading", { name: `Fixed title ${runId}` }),
  ).toBeVisible();
  await expect(page.getByText("Fixed body")).toBeVisible();
  await page.goto("/uk");
  await expect(
    page.getByRole("heading", { name: `Виправлений заголовок ${runId}` }),
  ).toBeVisible();

  const after = await prisma.informationVersion.findUniqueOrThrow({
    where: { id: live.id },
  });
  expect(after.status).toBe(InformationStatus.PUBLISHED);
  expect(after.publishedAt).toEqual(live.publishedAt);
  expect(after.bodyFormat).toBe("HTML");
});

test("a duplicate label is refused, in both locales", async ({ page }) => {
  await prisma.informationVersion.create({
    data: {
      versionLabel: `ED OLD ${runId}`,
      title: "Old",
      body: "Old body",
      status: InformationStatus.ARCHIVED,
      publishedAt: new Date("2029-01-01T00:00:00Z"),
      authorId: adminId,
    },
  });
  await login(page);

  const live = await prisma.informationVersion.findFirstOrThrow({
    where: { versionLabel: `ED LIVE ${runId}` },
  });
  for (const [code, messages] of [
    ["en", en],
    ["uk", uk],
  ] as const) {
    // Renaming the published version to the archived one's label, in another
    // letter case and with spaces around it.
    await page.goto(`/${code}/admin/versions/${live.id}/edit`);
    await page
      .getByLabel(messages.admin.form.versionLabel)
      .fill(` ed old ${runId} `);
    await page.getByRole("button", { name: messages.admin.form.save }).click();
    await expect(page.locator("form p[role=alert]")).toHaveText(
      messages.admin.errors.duplicateLabel,
    );
  }

  // Creating a new version with an existing label is refused too.
  await page.goto("/en/admin");
  await page.getByLabel(m.form.versionLabel).fill(`ed live ${runId}`);
  await page.getByLabel(m.form.title, { exact: true }).fill("Dup");
  await page.getByTestId("editor-body").fill("Dup body");
  await page.getByRole("button", { name: m.form.saveDraft }).click();
  await expect(page.locator("form p[role=alert]")).toHaveText(
    m.errors.duplicateLabel,
  );

  const unchanged = await prisma.informationVersion.findUniqueOrThrow({
    where: { id: live.id },
  });
  expect(unchanged.versionLabel).toBe(`ED LIVE ${runId}`);
  expect(
    await prisma.informationVersion.count({ where: { authorId: adminId } }),
  ).toBe(2);
});

test("a draft is created from an archived version, which has no edit action", async ({
  page,
}) => {
  const archived = await prisma.informationVersion.create({
    data: {
      versionLabel: `ED ARCH ${runId}`,
      title: `Archived title ${runId}`,
      body: "Archived body",
      status: InformationStatus.ARCHIVED,
      publishedAt: new Date("2029-01-01T00:00:00Z"),
      authorId: adminId,
    },
  });
  await login(page);
  await page.goto("/en/admin");

  const row = page.getByTestId(`admin-version-ED ARCH ${runId}`);
  await expect(row).toContainText(m.status.ARCHIVED);
  await expect(row.getByRole("link", { name: m.list.edit })).toHaveCount(0);

  // The edit route for an archived version is a 404.
  const response = await page.goto(`/en/admin/versions/${archived.id}/edit`);
  expect(response?.status()).toBe(404);

  await page.goto("/en/admin");
  await row.getByRole("button", { name: m.list.draftFrom }).click();

  // The server action redirects to the new draft's edit form: wait for it
  // before looking the draft up.
  await expect(page).toHaveURL(/\/en\/admin\/versions\/[^/]+\/edit$/);
  const draft = await prisma.informationVersion.findFirstOrThrow({
    where: { versionLabel: `ED ARCH ${runId} (copy)` },
  });
  expect(page.url()).toContain(`/en/admin/versions/${draft.id}/edit`);
  await expect(page.getByLabel(m.form.title, { exact: true })).toHaveValue(
    `Archived title ${runId}`,
  );
  await expect(page.getByTestId("editor-body")).toContainText("Archived body");
  expect(draft.status).toBe(InformationStatus.DRAFT);

  // Give the draft its real label, then see it listed as a draft; the archived
  // source and the published version are untouched.
  await page.getByLabel(m.form.versionLabel).fill(`ED NEXT ${runId}`);
  await page.getByRole("button", { name: m.form.save }).click();
  await expect(page.getByText(m.form.saved)).toBeVisible();
  await page.goto("/en/admin");
  await expect(
    page.getByTestId(`admin-version-ED NEXT ${runId}`),
  ).toContainText(m.status.DRAFT);
  const [sourceAfter, liveAfter] = await Promise.all([
    prisma.informationVersion.findUniqueOrThrow({ where: { id: archived.id } }),
    prisma.informationVersion.findFirstOrThrow({
      where: { versionLabel: `ED LIVE ${runId}` },
    }),
  ]);
  expect(sourceAfter.updatedAt).toEqual(archived.updatedAt);
  expect(liveAfter.status).toBe(InformationStatus.PUBLISHED);
});
