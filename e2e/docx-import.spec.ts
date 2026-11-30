import { randomUUID } from "node:crypto";
import path from "node:path";
import { PrismaClient, Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";

// Spec 0019 test plan: an administrator imports a small .docx with one image
// and sees it in the editor; nothing is saved by the import; a renamed text
// file is refused; a member cannot reach the import. It never publishes, so it
// does not need the single-PUBLISHED-version slot and runs in the default
// project.
const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
const password = "a-strong-enough-password";
const adminEmail = `docx-admin-e2e-${runId}@test.winwinapproach.invalid`;
const memberEmail = `docx-member-e2e-${runId}@test.winwinapproach.invalid`;
const fixture = path.join(__dirname, "..", "tests", "fixtures", "docx");
const m = en.admin;

let adminId: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const passwordHash = await hash(password, 4);
  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      displayName: `Docx Admin ${runId}`,
      role: Role.ADMIN,
      passwordHash,
    },
  });
  adminId = admin.id;
  await prisma.user.create({
    data: {
      email: memberEmail,
      displayName: `Docx Member ${runId}`,
      role: Role.MEMBER,
      passwordHash,
    },
  });
});

test.afterAll(async () => {
  await prisma.informationVersion.deleteMany({ where: { authorId: adminId } });
  await prisma.user.deleteMany({
    where: { email: { in: [adminEmail, memberEmail] } },
  });
  await prisma.$disconnect();
});

async function login(page: Page, email: string) {
  await page.goto("/en/login");
  await page.getByLabel(en.auth.login.emailLabel).fill(email);
  await page.getByLabel(en.auth.login.passwordLabel).fill(password);
  await page.getByRole("button", { name: en.auth.login.submit }).click();
  await expect(page).toHaveURL("/en");
}

test("admin imports a Word file with an image into the editor for review", async ({
  page,
}) => {
  await login(page, adminEmail);
  await page.goto("/en/admin");
  const body = page.getByTestId("editor-body");
  await expect(body).toBeVisible();
  await expect(
    page.getByRole("button", { name: m.editor.importDocx }).first(),
  ).toBeVisible();
  await expect(
    page.getByText(/tables lose their structure/).first(),
  ).toBeVisible();

  // Existing text is replaced only after a confirmation.
  await body.click();
  await page.keyboard.type("Existing text");
  const input = page.getByTestId("editor-body-docx-file");
  await input.setInputFiles(path.join(fixture, "one-image.docx"));
  const confirm = page.getByRole("group", {
    name: m.editor.importConfirmTitle,
  });
  await expect(confirm).toBeVisible();
  await expect(body).toContainText("Existing text");
  await confirm
    .getByRole("button", { name: m.editor.importConfirmYes })
    .click();

  await expect(body.locator("h2")).toHaveText("Imported Heading");
  await expect(body).toContainText("Imported paragraph with bold text.");
  await expect(body.locator("strong")).toHaveText("bold");
  await expect(body).not.toContainText("Existing text");
  const image = body.locator("img");
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute("alt", "Imported red square");
  await expect(image).toHaveAttribute("src", /^\/api\/dev-images\/image-/);
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).complete))
    .toBe(true);
  await expect(body).toContainText("Closing imported paragraph.");

  // Review only: nothing was saved or published by the import itself.
  expect(
    await prisma.informationVersion.count({ where: { authorId: adminId } }),
  ).toBe(0);
});

test("a renamed text file is refused with a translated error", async ({
  page,
}) => {
  await login(page, adminEmail);
  await page.goto("/en/admin");
  const body = page.getByTestId("editor-body");
  await expect(body).toBeVisible();
  await page.getByTestId("editor-body-docx-file").setInputFiles({
    name: "fake.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from("this is not a Word document"),
  });
  await expect(page.locator("p[role=alert]")).toContainText("not a valid Word");
  await expect(body.locator("p").first()).not.toContainText("not a Word");
});

test("a member cannot reach the admin panel or its Word import", async ({
  page,
}) => {
  await login(page, memberEmail);
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/forbidden/);
  await expect(page.getByTestId("editor-body")).toHaveCount(0);
});
