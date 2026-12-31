import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import uk from "../messages/uk.json";

// Spec 0025 test plan: a member saves, reloads, loads, updates, duplicates,
// deletes, shares and exports scenarios; a logged-out context opens the share
// link read-only and in the simulator; unsharing kills the link. Every test
// registers its own user, so it can re-run against the persistent database.
const s = en.simulation.page.scenarios;
const sharedText = en.simulation.page.shared;
const password = "a-strong-enough-password";
// Model v0.2 defaults to the automatic (reference country) workforce source.
const MODEL = "0.2.0";
const REGISTRY = "2";
const DATASETS =
  "ilostat-employment-by-sector@2026-12-31+ilostat-employment-to-population@2026-12-31";

async function register(page: Page, code: "en" | "uk", label: string) {
  const messages = code === "en" ? en : uk;
  const runId = randomUUID().slice(0, 8);
  const email = `${label}-${code}-${runId}@test.winwinapproach.invalid`;
  const displayName = `Scenario ${label} ${runId}`;
  await page.goto(`/${code}/register`);
  await page
    .getByLabel(messages.auth.register.displayNameLabel)
    .fill(displayName);
  await page.getByLabel(messages.auth.register.emailLabel).fill(email);
  await page.getByLabel(messages.auth.register.passwordLabel).fill(password);
  await page
    .getByRole("button", { name: messages.auth.register.submit })
    .click();
  await expect(page.getByText(messages.auth.register.success)).toBeVisible();
  await page.goto(`/${code}/login`);
  await page.getByLabel(messages.auth.login.emailLabel).fill(email);
  await page.getByLabel(messages.auth.login.passwordLabel).fill(password);
  await page.getByRole("button", { name: messages.auth.login.submit }).click();
  await expect(page).toHaveURL(`/${code}`);
  return { email, displayName, runId };
}

const life = (page: Page) =>
  page.getByRole("spinbutton", { name: "Life expectancy", exact: true });
const nameField = (page: Page) => page.getByLabel(s.nameLabel);
const row = (page: Page, name: string) =>
  page.getByTestId("scenario-row").filter({ hasText: name });
// Row buttons are named "<action>: <scenario name>" (aria-label).
const rowButton = (page: Page, name: string, action: string) =>
  row(page, name).getByRole("button", {
    name: `${action}: ${name}`,
    exact: true,
  });
const status = (page: Page) => page.getByTestId("scenarios-status");

test("member saves, reloads, loads, updates, duplicates, deletes and exports", async ({
  page,
}) => {
  await register(page, "en", "owner");
  const name = `Longer lives ${randomUUID().slice(0, 6)}`;

  await page.goto("/en/simulation");
  await expect(page.getByTestId("scenarios-panel")).toBeVisible();
  await expect(page.getByTestId("scenarios-empty")).toBeVisible();
  await expect(page.getByRole("button", { name: s.update })).toHaveCount(0);

  // Save with the current values.
  await life(page).fill("80");
  await nameField(page).fill(name);
  await page.getByRole("button", { name: s.save, exact: true }).click();
  await expect(status(page)).toHaveText(s.saved);
  await expect(row(page, name)).toBeVisible();
  await expect(page.getByTestId("results")).toBeVisible();
  await expect(page.getByRole("button", { name: s.update })).toBeVisible();

  // Reload: the scenario survives, the form is back to the defaults.
  await page.reload();
  await expect(row(page, name)).toBeVisible();
  await expect(life(page)).toHaveValue("70");
  await expect(page.getByTestId("empty")).toBeVisible();

  // Load: values and the stored result with its own version line.
  await rowButton(page, name, s.load).click();
  await expect(status(page)).toHaveText(s.loaded);
  await expect(life(page)).toHaveValue("80");
  await expect(nameField(page)).toHaveValue(name);
  await expect(page.getByTestId("versions")).toContainText(MODEL);
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);

  // Update with a new value.
  await life(page).fill("85");
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await page.getByRole("button", { name: s.update }).click();
  await expect(status(page)).toHaveText(s.updated);
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  await page.reload();
  await rowButton(page, name, s.load).click();
  await expect(life(page)).toHaveValue("85");

  // Duplicate, then delete the copy (with confirmation).
  await rowButton(page, name, s.duplicate).click();
  await expect(status(page)).toHaveText(s.duplicated);
  const copyName = `${name} (${s.copyLabel})`;
  await expect(row(page, copyName)).toBeVisible();
  await rowButton(page, copyName, s.delete).click();
  await expect(page.getByRole("alertdialog")).toContainText(copyName);
  await page.getByRole("button", { name: s.cancel }).click();
  await expect(row(page, copyName)).toBeVisible();
  await rowButton(page, copyName, s.delete).click();
  await page.getByRole("button", { name: s.confirmYes }).click();
  await expect(status(page)).toHaveText(s.deleted);
  await expect(row(page, copyName)).toHaveCount(0);
  await expect(row(page, name)).toBeVisible();

  // Export: JSON has the input and all versions, CSV the same ids.
  const jsonDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: s.exportJson }).click();
  const jsonFile = await jsonDownload;
  expect(jsonFile.suggestedFilename()).toMatch(
    /^longer-lives-[a-z0-9]+\.json$/,
  );
  const parsed = JSON.parse(fs.readFileSync((await jsonFile.path())!, "utf8"));
  expect(parsed.name).toBe(name);
  expect(parsed.input["demography.life_expectancy"]).toBe(85);
  expect(parsed.modelVersion).toBe(MODEL);
  expect(parsed.registryVersion).toBe(REGISTRY);
  expect(parsed.datasetVersion).toBe(DATASETS);
  expect(parsed.result.modelVersion).toBe(MODEL);

  const csvDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: s.exportCsv }).click();
  const csv = fs.readFileSync((await (await csvDownload).path())!, "utf8");
  expect(csv).toContain("input,demography.life_expectancy,85");
  expect(csv).toContain(`meta,dataset_version,${DATASETS}`);
});

test("sharing: a logged-out visitor opens the read-only page and the simulator, unsharing 404s the link", async ({
  page,
  browser,
  baseURL,
}) => {
  const { email, displayName } = await register(page, "en", "sharer");
  const name = `Shared plan ${randomUUID().slice(0, 6)}`;
  await page.goto("/en/simulation");
  await life(page).fill("82");
  await nameField(page).fill(name);
  await page.getByRole("button", { name: s.save, exact: true }).click();
  await expect(status(page)).toHaveText(s.saved);

  await page.getByLabel(`${s.share}: ${name}`).click();
  await expect(status(page)).toHaveText(s.sharedOn);
  const link = await row(page, name).getByLabel(s.shareLink).inputValue();
  expect(link).toMatch(/\/en\/simulation\/shared\/[A-Za-z0-9_-]{32}$/);
  const token = link.split("/").pop()!;

  const visitor = await browser.newContext({ baseURL });
  const guest = await visitor.newPage();
  const response = await guest.goto(`/en/simulation/shared/${token}`);
  expect(response?.status()).toBe(200);
  await expect(
    guest.getByRole("heading", { level: 1, name, exact: true }),
  ).toBeVisible();
  await expect(guest.getByText(displayName)).toBeVisible();
  await expect(guest.getByTestId("shared-modelVersion")).toHaveText(MODEL);
  await expect(guest.getByTestId("shared-registryVersion")).toHaveText(
    REGISTRY,
  );
  await expect(guest.getByTestId("shared-datasetVersion")).toHaveText(DATASETS);
  await expect(
    guest.getByTestId("shared-inputs").getByRole("row", {
      name: /Life expectancy\s+82 years/,
    }),
  ).toBeVisible();
  await expect(guest.getByTestId("results")).toBeVisible();
  // Read-only, no email or id, not indexable.
  await expect(guest.getByRole("button")).toHaveCount(
    await guest.getByTestId("results").getByRole("button").count(),
  );
  expect(await guest.content()).not.toContain(email);
  await expect(guest.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );

  // Open in the simulator: values load, nothing can be saved.
  await guest.getByRole("link", { name: sharedText.openInSimulator }).click();
  await expect(guest).toHaveURL(`/en/simulation?shared=${token}`);
  await expect(life(guest)).toHaveValue("82");
  await expect(guest.getByTestId("shared-notice")).toContainText(name);
  await expect(guest.getByTestId("results")).toBeVisible();
  await expect(guest.getByTestId("login-prompt")).toBeVisible();
  await expect(
    guest.getByRole("button", { name: s.save, exact: true }),
  ).toHaveCount(0);
  await expect(guest.getByRole("button", { name: s.exportJson })).toHaveCount(
    0,
  );
  await life(guest).fill("90");
  await guest.getByRole("button", { name: "Run simulation" }).click();
  await expect(guest.getByTestId("stale-notice")).toHaveCount(0);

  // The owner unshares: the old link 404s, a re-share gets a new token.
  await page.getByLabel(`${s.share}: ${name}`).click();
  await expect(status(page)).toHaveText(s.sharedOff);
  await expect(row(page, name).getByLabel(s.shareLink)).toHaveCount(0);
  const gone = await guest.goto(`/en/simulation/shared/${token}`);
  expect(gone?.status()).toBe(404);
  await page.getByLabel(`${s.share}: ${name}`).click();
  await expect(status(page)).toHaveText(s.sharedOn);
  const newLink = await row(page, name).getByLabel(s.shareLink).inputValue();
  expect(newLink).not.toBe(link);
  expect((await guest.goto(`/en/simulation/shared/${token}`))?.status()).toBe(
    404,
  );
  await visitor.close();
});

test("an unknown share token is a 404 and an unknown ?shared= is ignored", async ({
  page,
}) => {
  const response = await page.goto("/en/simulation/shared/does-not-exist");
  expect(response?.status()).toBe(404);
  const ok = await page.goto("/en/simulation?shared=does-not-exist");
  expect(ok?.status()).toBe(200);
  await expect(page.getByTestId("empty")).toBeVisible();
  await expect(page.getByTestId("shared-notice")).toHaveCount(0);
});

test("a visitor sees the login prompt and no scenario controls", async ({
  page,
}) => {
  await page.goto("/en/simulation");
  await expect(page.getByTestId("login-prompt")).toContainText(s.loginPrompt);
  await expect(page.getByTestId("scenarios-panel")).toHaveCount(0);
  await expect(nameField(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(page.getByTestId("results")).toBeVisible();
  for (const label of [s.save, s.exportJson, s.exportCsv, s.load]) {
    await expect(page.getByRole("button", { name: label })).toHaveCount(0);
  }
});

test("save, load and delete work with the keyboard alone", async ({ page }) => {
  await register(page, "en", "keyboard");
  const name = `Keys ${randomUUID().slice(0, 6)}`;
  await page.goto("/en/simulation");

  await nameField(page).focus();
  await page.keyboard.type(name);
  await page.getByRole("button", { name: s.save, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(s.saved);

  await rowButton(page, name, s.load).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(s.loaded);

  await rowButton(page, name, s.delete).focus();
  await page.keyboard.press("Enter");
  // The confirmation takes the focus, so Enter confirms.
  await expect(page.getByRole("button", { name: s.confirmYes })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(s.deleted);
  await expect(row(page, name)).toHaveCount(0);
});

test("the Ukrainian page offers the panel in Ukrainian", async ({ page }) => {
  await register(page, "uk", "ukr");
  const t = uk.simulation.page.scenarios;
  const name = `Сценарій ${randomUUID().slice(0, 6)}`;
  await page.goto("/uk/simulation");
  await expect(page.getByRole("heading", { name: t.heading })).toBeVisible();
  await page.getByLabel(t.nameLabel).fill(name);
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByTestId("scenarios-status")).toHaveText(t.saved);
  await page
    .getByRole("button", { name: `${t.duplicate}: ${name}`, exact: true })
    .click();
  await expect(page.getByTestId("scenarios-status")).toHaveText(t.duplicated);
  await expect(
    page
      .getByTestId("scenario-row")
      .filter({ hasText: `${name} (${t.copyLabel})` }),
  ).toBeVisible();
});

for (const width of [360, 768, 1280]) {
  test(`no horizontal scroll with the panel and a shared link at ${width}px`, async ({
    page,
  }) => {
    await register(page, "en", `width${width}`);
    await page.setViewportSize({ width, height: 900 });
    const name = `A rather long scenario name to wrap ${width} ${randomUUID().slice(0, 6)}`;
    await page.goto("/en/simulation");
    await nameField(page).fill(name);
    await page.getByRole("button", { name: s.save, exact: true }).click();
    await expect(status(page)).toHaveText(s.saved);
    await page.getByLabel(`${s.share}: ${name}`).click();
    await expect(row(page, name).getByLabel(s.shareLink)).toBeVisible();

    const fits = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      );
    expect(await fits()).toBe(true);

    if (width < 640) {
      // >= 40 px touch targets below `sm`.
      for (const button of await row(page, name).getByRole("button").all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      }
    }

    const token = (await row(page, name).getByLabel(s.shareLink).inputValue())
      .split("/")
      .pop()!;
    await page.goto(`/en/simulation/shared/${token}`);
    await expect(page.getByTestId("results")).toBeVisible();
    expect(await fits()).toBe(true);
  });
}
