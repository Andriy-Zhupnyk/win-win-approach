import { randomUUID } from "node:crypto";
import { InformationStatus, PrismaClient, Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import { takePublishedSlot } from "../tests/helpers/published-slot";

// Spec 0017 test plan: an administrator formats text in the editor, publishes,
// and the formatted result shows on / in both locales; a hostile paste does
// not execute or render script. Replaces the single PUBLISHED version, so it
// runs in its own `chromium-rich-text` project after `chromium-admin` (see
// playwright.config.ts).
const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
const password = "a-strong-enough-password";
const adminEmail = `rt-admin-e2e-${runId}@test.winwinapproach.invalid`;

let adminId: string;
let restorePublished: () => Promise<void>;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  restorePublished = await takePublishedSlot(prisma);
  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      displayName: `RT Admin ${runId}`,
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
      versionLabel: `RT BASE ${runId}`,
      title: `Base ${runId}`,
      body: "Base body",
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

async function loginAndOpenAdmin(page: Page) {
  await page.goto("/en/login");
  await page.getByLabel(en.auth.login.emailLabel).fill(adminEmail);
  await page.getByLabel(en.auth.login.passwordLabel).fill(password);
  await page.getByRole("button", { name: en.auth.login.submit }).click();
  await expect(page).toHaveURL("/en");
  await page.goto("/en/admin");
  await expect(page.getByTestId("editor-body")).toBeVisible();
}

const m = en.admin;

test("admin formats text in the editor and visitors see it in both locales", async ({
  page,
}) => {
  const label = `RT ${runId}`;
  await loginAndOpenAdmin(page);

  await page.getByLabel(m.form.versionLabel).fill(label);
  await page.getByLabel(m.form.title, { exact: true }).fill(`EN ${runId}`);
  await page.getByLabel(m.form.titleUk, { exact: true }).fill(`UK ${runId}`);

  const toolbar = page.getByRole("toolbar", { name: m.editor.toolbar }).first();
  const body = page.getByTestId("editor-body");

  // English body: heading, bold text, red text, a bullet list, centered text.
  await body.click();
  await toolbar
    .getByLabel(m.editor.blockType)
    .selectOption({ label: m.editor.heading2 });
  await expect(body).toBeFocused();
  await page.keyboard.type("English heading");
  await page.keyboard.press("Enter");
  await toolbar.getByRole("button", { name: m.editor.bold }).click();
  await page.keyboard.type("Bold words");
  await toolbar.getByRole("button", { name: m.editor.bold }).click();
  await page.keyboard.type(" and ");
  await toolbar
    .getByLabel(m.editor.color)
    .selectOption({ label: m.editor.colorRed });
  await expect(body).toBeFocused();
  await page.keyboard.type("red words");
  await page.keyboard.press("Enter");
  await toolbar.getByRole("button", { name: m.editor.bulletList }).click();
  await page.keyboard.type("First item");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second item");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await toolbar.getByRole("button", { name: m.editor.alignCenter }).click();
  await page.keyboard.type("Centered text");

  // Ukrainian body: a quote.
  const bodyUk = page.getByTestId("editor-bodyUk");
  await bodyUk.click();
  await page
    .getByRole("toolbar", { name: m.editor.toolbar })
    .nth(1)
    .getByRole("button", { name: m.editor.blockquote })
    .click();
  await page.keyboard.type("Українська цитата");

  await page.getByRole("button", { name: m.form.publish }).click();
  await expect(page.getByText(m.form.published)).toBeVisible();

  await page.goto("/en");
  const rich = page.getByTestId("rich-content");
  await expect(rich.locator("h2")).toHaveText("English heading");
  await expect(rich.locator("strong")).toHaveText("Bold words");
  await expect(rich.locator("span.rt-color-red")).toHaveText("red words");
  await expect(rich.locator("ul li")).toHaveText(["First item", "Second item"]);
  await expect(rich.locator("p.rt-align-center")).toHaveText("Centered text");
  // No inline styles are stored or rendered.
  await expect(rich.locator("[style]")).toHaveCount(0);
  // The class is backed by a real style (the palette is applied).
  await expect(rich.locator("span.rt-color-red")).not.toHaveCSS(
    "color",
    "rgb(23, 23, 23)",
  );

  await page.goto("/uk");
  await expect(
    page.getByTestId("rich-content").locator("blockquote"),
  ).toHaveText("Українська цитата");
  await expect(
    page.getByRole("heading", { name: `UK ${runId}` }),
  ).toBeVisible();

  // The version is stored as sanitized HTML.
  const row = await prisma.informationVersion.findFirstOrThrow({
    where: { versionLabel: label },
  });
  expect(row.bodyFormat).toBe("HTML");
  expect(row.body).not.toMatch(/style=|<script/i);
});

test("a hostile paste does not execute or render script", async ({ page }) => {
  const label = `RT HOSTILE ${runId}`;
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await loginAndOpenAdmin(page);

  await page.getByLabel(m.form.versionLabel).fill(label);
  await page.getByLabel(m.form.title, { exact: true }).fill(`Hostile ${runId}`);

  const hostile =
    '<p style="color:#ff0000;font-family:Comic Sans MS" onclick="window.__pwned=1">Safe text ' +
    '<a href="javascript:window.__pwned=1">bad link</a></p>' +
    "<script>window.__pwned=1;alert('xss')</script>" +
    '<img src="x" onerror="window.__pwned=1;alert(\'xss\')">' +
    '<iframe src="https://example.org"></iframe>';

  const body = page.getByTestId("editor-body");
  await body.click();
  await body.evaluate((el, html) => {
    const data = new DataTransfer();
    data.setData("text/html", html);
    data.setData("text/plain", "Safe text bad link");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, hostile);

  await expect(body).toContainText("Safe text");
  await expect(body.locator("script, iframe, img, [onclick]")).toHaveCount(0);
  await expect(
    body.locator("[style], [class*=Mso], a[href^=javascript]"),
  ).toHaveCount(0);

  await page.getByRole("button", { name: m.form.publish }).click();
  await expect(page.getByText(m.form.published)).toBeVisible();

  await page.goto("/en");
  const rich = page.getByTestId("rich-content");
  await expect(rich).toContainText("Safe text");
  await expect(
    rich.locator("script, iframe, img, [style], [onclick]"),
  ).toHaveCount(0);
  await expect(rich.locator("a[href^='javascript']")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as { __pwned?: number }).__pwned),
  ).toBeUndefined();
  expect(dialogs).toEqual([]);

  const row = await prisma.informationVersion.findFirstOrThrow({
    where: { versionLabel: label },
  });
  expect(row.body).not.toMatch(
    /script|onerror|onclick|javascript:|iframe|<img|style=/i,
  );
});
