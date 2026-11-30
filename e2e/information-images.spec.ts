import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { InformationStatus, PrismaClient, Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import { takePublishedSlot } from "../tests/helpers/published-slot";

// Spec 0018 test plan: an administrator inserts two images between paragraphs,
// publishes, and `/` shows text-image-text-image in order with no horizontal
// scroll at 360 px; a member cannot reach the upload; invalid files are
// refused. Replaces the single PUBLISHED version, so it runs in its own
// `chromium-images` project after `chromium-rich-text` (playwright.config.ts).
const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
const password = "a-strong-enough-password";
const adminEmail = `img-admin-e2e-${runId}@test.winwinapproach.invalid`;
const memberEmail = `img-member-e2e-${runId}@test.winwinapproach.invalid`;

let adminId: string;
let restorePublished: () => Promise<void>;

test.describe.configure({ mode: "serial" });

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A real, wide solid-color PNG (wider than a 360 px phone column). */
function makePng(width: number, height: number, rgb: [number, number, number]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({ length: width }, () => rgb).flat()),
  ]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test.beforeAll(async () => {
  restorePublished = await takePublishedSlot(prisma);
  const passwordHash = await hash(password, 4);
  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      displayName: `Img Admin ${runId}`,
      role: Role.ADMIN,
      passwordHash,
    },
  });
  adminId = admin.id;
  await prisma.user.create({
    data: {
      email: memberEmail,
      displayName: `Img Member ${runId}`,
      role: Role.MEMBER,
      passwordHash,
    },
  });
});

test.beforeEach(async () => {
  await prisma.informationVersion.deleteMany({ where: { authorId: adminId } });
  await prisma.informationVersion.create({
    data: {
      versionLabel: `IMG BASE ${runId}`,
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
  await prisma.user.deleteMany({
    where: { email: { in: [adminEmail, memberEmail] } },
  });
  await restorePublished();
  await prisma.$disconnect();
});

async function login(page: Page, email: string) {
  await page.goto("/en/login");
  await page.getByLabel(en.auth.login.emailLabel).fill(email);
  await page.getByLabel(en.auth.login.passwordLabel).fill(password);
  await page.getByRole("button", { name: en.auth.login.submit }).click();
  await expect(page).toHaveURL("/en");
}

const m = en.admin;

async function insertImage(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
  alt: string,
) {
  const toolbar = page.getByRole("toolbar", { name: m.editor.toolbar }).first();
  await expect(
    toolbar.getByRole("button", { name: m.editor.insertImage }),
  ).toBeVisible();
  await page.getByTestId("editor-body-image-file").setInputFiles(file);
  const dialog = page.getByRole("group", { name: m.editor.imageDialog });
  await dialog.getByLabel(m.editor.imageAlt).fill(alt);
  await dialog.getByRole("button", { name: m.editor.imageInsert }).click();
  await expect(dialog).toHaveCount(0);
}

test("admin inserts two images between paragraphs and visitors see them in order", async ({
  page,
}) => {
  const label = `IMG ${runId}`;
  const wide = makePng(1200, 300, [30, 120, 200]);
  await login(page, adminEmail);
  await page.goto("/en/admin");
  const body = page.getByTestId("editor-body");
  await expect(body).toBeVisible();

  await page.getByLabel(m.form.versionLabel).fill(label);
  await page.getByLabel(m.form.title, { exact: true }).fill(`Images ${runId}`);

  await body.click();
  await page.keyboard.type("First paragraph");
  await page.keyboard.press("Enter");
  await insertImage(
    page,
    { name: "chart.png", mimeType: "image/png", buffer: wide },
    "First chart",
  );
  await expect(body.locator("img")).toHaveCount(1);
  await page.keyboard.type("Second paragraph");
  await page.keyboard.press("Enter");
  await insertImage(
    page,
    { name: "map.png", mimeType: "image/png", buffer: wide },
    "Second map",
  );
  await expect(body.locator("img")).toHaveCount(2);
  await page.keyboard.type("Third paragraph");

  await page.getByRole("button", { name: m.form.publish }).click();
  await expect(page.getByText(m.form.published)).toBeVisible();

  // Text, image, text, image, text, in this order.
  for (const width of [1280, 768, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/en");
    const rich = page.getByTestId("rich-content");
    const order = await rich.evaluate((el) =>
      Array.from(el.children).map((child) =>
        child.tagName === "IMG"
          ? `img:${child.getAttribute("alt")}`
          : (child.textContent ?? "").trim(),
      ),
    );
    expect(order).toEqual([
      "First paragraph",
      "img:First chart",
      "Second paragraph",
      "img:Second map",
      "Third paragraph",
    ]);
    const images = rich.locator("img");
    await expect(images).toHaveCount(2);
    for (const image of await images.all()) {
      await expect
        .poll(() => image.evaluate((el) => (el as HTMLImageElement).complete))
        .toBe(true);
      await expect(image).toHaveJSProperty("loading", "lazy");
      const box = await image.boundingBox();
      expect(box!.width).toBeGreaterThan(50);
      expect(box!.width).toBeLessThanOrEqual(width);
    }
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, `no horizontal scroll at ${width}px`).toBeLessThanOrEqual(
      0,
    );
  }

  const row = await prisma.informationVersion.findFirstOrThrow({
    where: { versionLabel: label },
  });
  expect(row.body.match(/<img /g)).toHaveLength(2);
  expect(row.body).toMatch(/loading="lazy"/);
  expect(row.body).not.toMatch(/data:|blob:|style=/i);
});

test("invalid files and oversized images are refused with a translated error", async ({
  page,
}) => {
  await login(page, adminEmail);
  await page.goto("/en/admin");
  const body = page.getByTestId("editor-body");
  await expect(body).toBeVisible();
  const picker = page.getByTestId("editor-body-image-file");
  const dialog = page.getByRole("group", { name: m.editor.imageDialog });

  // A text file with an image extension is refused by the server.
  await picker.setInputFiles({
    name: "fake.png",
    mimeType: "image/png",
    buffer: Buffer.from("this is not an image"),
  });
  await dialog.getByLabel(m.editor.imageAlt).fill("fake");
  await dialog.getByRole("button", { name: m.editor.imageInsert }).click();
  await expect(page.locator("p[role=alert]")).toContainText("PNG, JPEG, WebP");
  await expect(body.locator("img")).toHaveCount(0);
  await dialog.getByRole("button", { name: m.editor.imageCancel }).click();

  // SVG is refused too.
  await picker.setInputFiles({
    name: "logo.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
  });
  await dialog.getByLabel(m.editor.imageAlt).fill("svg");
  await dialog.getByRole("button", { name: m.editor.imageInsert }).click();
  await expect(page.locator("p[role=alert]")).toContainText("PNG, JPEG, WebP");
  await dialog.getByRole("button", { name: m.editor.imageCancel }).click();

  // Alt text is required.
  await picker.setInputFiles({
    name: "ok.png",
    mimeType: "image/png",
    buffer: makePng(10, 10, [0, 0, 0]),
  });
  await dialog.getByRole("button", { name: m.editor.imageInsert }).click();
  await expect(page.locator("p[role=alert]")).toHaveText(
    m.editor.imageAltRequired,
  );
  await dialog.getByRole("button", { name: m.editor.imageCancel }).click();

  // Over 3 MB is refused before anything is sent.
  await picker.setInputFiles({
    name: "huge.png",
    mimeType: "image/png",
    buffer: Buffer.concat([
      makePng(10, 10, [0, 0, 0]),
      Buffer.alloc(3 * 1024 * 1024),
    ]),
  });
  await expect(page.locator("p[role=alert]")).toContainText("3 MB");
  await expect(dialog).toHaveCount(0);
});

test("a member cannot reach the admin panel or its image upload", async ({
  page,
}) => {
  await login(page, memberEmail);
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/forbidden/);
  await expect(page.getByTestId("editor-body")).toHaveCount(0);
});
