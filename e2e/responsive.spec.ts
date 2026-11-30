import { randomUUID } from "node:crypto";
import { PrismaClient, Role } from "@prisma/client";
import { hash } from "bcryptjs";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import uk from "../messages/uk.json";

// Spec 0016 test plan: at phone, tablet and desktop widths no page scrolls
// horizontally, and the navigation fits at 360px for every role with
// tap-sized (>= 40px) items. Long unbroken words (display names, thread
// titles) are seeded on purpose to exercise wrapping.
const prisma = new PrismaClient();
const runId = randomUUID().slice(0, 8);
const password = "a-strong-enough-password";
const longWord = `Averyveryveryverylongunbrokenword${runId}`.repeat(2);
const email = (name: string) =>
  `${name}-${longWord.slice(0, 30).toLowerCase()}-resp-${runId}@test.winwinapproach.invalid`;
const users = {
  member: { email: email("member"), role: Role.MEMBER },
  expert: { email: email("expert"), role: Role.EXPERT },
  admin: { email: email("admin"), role: Role.ADMIN },
} as const;
let threadId: string;

const VIEWPORTS = [
  { name: "phone", width: 360, height: 740 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

test.beforeAll(async () => {
  const passwordHash = await hash(password, 4);
  const created = [];
  for (const [name, u] of Object.entries(users)) {
    created.push(
      await prisma.user.create({
        data: {
          email: u.email,
          displayName: `${name}${longWord}`,
          role: u.role,
          passwordHash,
        },
      }),
    );
  }
  const thread = await prisma.thread.create({
    data: {
      title: `Thread ${longWord}`,
      createdById: created[0].id,
      posts: {
        create: {
          authorId: created[0].id,
          body: `https://example.invalid/${longWord}/${longWord} ${longWord}`,
        },
      },
    },
  });
  threadId = thread.id;
});

test.afterAll(async () => {
  await prisma.post.deleteMany({ where: { threadId } });
  await prisma.thread.delete({ where: { id: threadId } });
  await prisma.user.deleteMany({
    where: { email: { in: Object.values(users).map((u) => u.email) } },
  });
  await prisma.$disconnect();
});

async function login(page: Page, address: string) {
  await page.goto("/en/login");
  await page.getByLabel(en.auth.login.emailLabel).fill(address);
  await page.getByLabel(en.auth.login.passwordLabel).fill(password);
  await page.getByRole("button", { name: en.auth.login.submit }).click();
  await expect(page).toHaveURL("/en");
}

async function expectNoHorizontalScroll(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), path).toBeLessThan(400);
  await page.waitForLoadState("networkidle");
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${path} overflows horizontally`).toBeLessThanOrEqual(
    innerWidth,
  );
}

async function versionPaths(page: Page) {
  await page.goto("/en/information/versions");
  const href = await page.locator("main ul a").first().getAttribute("href");
  return href ? [href] : [];
}

for (const viewport of VIEWPORTS) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test(`public pages do not scroll horizontally at ${viewport.width}px`, async ({
      page,
    }) => {
      const paths = [
        "/en",
        "/uk",
        "/en/information/versions",
        ...(await versionPaths(page)),
        "/en/discussion",
        `/en/discussion/${threadId}`,
        "/en/login",
        "/en/register",
      ];
      for (const path of paths) await expectNoHorizontalScroll(page, path);
    });

    test(`member pages do not scroll horizontally at ${viewport.width}px`, async ({
      page,
    }) => {
      await login(page, users.member.email);
      for (const path of [
        "/en/account",
        "/en/proposals",
        "/en/discussion/new",
        `/en/discussion/${threadId}`,
      ]) {
        await expectNoHorizontalScroll(page, path);
      }
    });

    test(`admin pages do not scroll horizontally at ${viewport.width}px`, async ({
      page,
    }) => {
      await login(page, users.admin.email);
      for (const path of [
        "/en/admin",
        "/uk/admin",
        "/en/admin/users",
        "/en/proposals",
      ]) {
        await expectNoHorizontalScroll(page, path);
      }
      // The users table scrolls inside its own container, not the page.
      await page.goto("/en/admin/users");
      await expect(page.getByTestId("user-table")).toBeVisible();
    });
  });
}

test.describe("navigation at 360px", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  async function expectNavUsable(page: Page, names: string[]) {
    const nav = page.locator("body > nav");
    for (const name of names) {
      const link = nav.getByRole("link", { name, exact: true });
      await expect(link).toBeVisible();
      const box = await link.boundingBox();
      expect(box?.height, `${name} tap target`).toBeGreaterThanOrEqual(40);
      expect(
        box!.x + box!.width,
        `${name} inside viewport`,
      ).toBeLessThanOrEqual(360);
    }
    const navBox = await nav.boundingBox();
    expect(navBox!.width).toBeLessThanOrEqual(360);
  }

  test("visitor", async ({ page }) => {
    await page.goto("/en");
    await expectNavUsable(page, [
      en.common.siteName,
      en.nav.discussion,
      en.nav.login,
      en.nav.register,
      "EN",
      "UK",
    ]);
    await page.goto("/uk");
    await expectNavUsable(page, [
      uk.nav.discussion,
      uk.nav.login,
      uk.nav.register,
    ]);
  });

  for (const [role, names] of [
    ["member", ["proposals", "account"]],
    ["expert", ["proposals", "account"]],
    ["admin", ["account", "admin"]],
  ] as const) {
    test(role, async ({ page }) => {
      await login(page, users[role].email);
      await expectNavUsable(page, [
        en.common.siteName,
        en.nav.discussion,
        ...names.map((n) => en.nav[n]),
        "EN",
        "UK",
      ]);
      const logout = page
        .locator("body > nav")
        .getByRole("button", { name: en.nav.logout });
      await expect(logout).toBeVisible();
      expect((await logout.boundingBox())?.height).toBeGreaterThanOrEqual(40);
    });
  }
});
