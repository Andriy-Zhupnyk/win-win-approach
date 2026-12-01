import { randomUUID } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import path from "node:path";
import { PrismaClient, Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import { buildAlignedDocx, buildDocx } from "../tests/helpers/docx";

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

// A real (renderable) 8x8 red PNG, so the browser gives the image a size.
function redSquarePng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const size = 8;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({ length: size }, () => [255, 0, 0]).flat()),
  ]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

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

test("admin adds a description to an imported image that has none", async ({
  page,
}) => {
  await login(page, adminEmail);
  await page.goto("/en/admin");
  const body = page.getByTestId("editor-body");
  await expect(body).toBeVisible();
  await page.getByTestId("editor-body-docx-file").setInputFiles({
    name: "no-alt.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: buildDocx([redSquarePng()], [], ""),
  });
  const image = body.locator("img");
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute("alt", "");
  // Flagged in the editor only.
  await expect(image).toHaveClass(/rt-img-no-alt/);
  await expect(body.locator(".rt-img-no-alt-label")).toHaveText(
    m.editor.imageNoAlt,
  );

  await image.click();
  const panel = page.getByRole("group", { name: m.editor.imageEditDialog });
  await expect(panel).toBeVisible();
  await panel.getByLabel(m.editor.imageEditAlt).fill("A described picture");
  await panel.getByRole("button", { name: m.editor.imageEditApply }).click();

  await expect(image).toHaveAttribute("alt", "A described picture");
  await expect(image).not.toHaveClass(/rt-img-no-alt/);
  await expect(body.locator(".rt-img-no-alt-label")).toHaveCount(0);
  // The stored (posted) HTML keeps the description and none of the editor-only
  // flag.
  const hidden = page.locator('input[type="hidden"][name="body"]').first();
  await expect(hidden).toHaveValue(/alt="A described picture"/);
  const stored = await hidden.inputValue();
  expect(stored).not.toContain("rt-img-no-alt");
  expect(stored).not.toContain(m.editor.imageNoAlt);
  // Still review only: nothing was saved.
  expect(
    await prisma.informationVersion.count({ where: { authorId: adminId } }),
  ).toBe(0);
});

test("imported justified and centered paragraphs keep their alignment in the editor", async ({
  page,
}) => {
  await login(page, adminEmail);
  await page.goto("/en/admin");
  const body = page.getByTestId("editor-body");
  await expect(body).toBeVisible();
  await page.getByTestId("editor-body-docx-file").setInputFiles({
    name: "aligned.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: buildAlignedDocx([
      { text: "Centered heading", style: "Heading1", jc: "center" },
      { text: "Justified imported paragraph.", jc: "both" },
      { text: "Left imported paragraph." },
    ]),
  });
  const justified = body.locator("p", {
    hasText: "Justified imported paragraph.",
  });
  await expect(justified).toHaveCount(1);
  await expect(justified).toHaveClass(/rt-align-justify/);
  await expect(justified).toHaveCSS("text-align", "justify");
  await expect(body.locator("h2")).toHaveCSS("text-align", "center");
  await expect(
    body.locator("p", { hasText: "Left imported paragraph." }),
  ).not.toHaveCSS("text-align", "justify");
  // Review only: nothing was saved.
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
