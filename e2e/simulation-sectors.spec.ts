import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { test, expect, type Page } from "@playwright/test";
import legacy from "../tests/simulation/fixtures/regression-v0.1.json";
import en from "../messages/en.json";
import uk from "../messages/uk.json";

// Spec 0031 test plan: the sector workforce of model v0.2. The simulator
// itself needs no login; saving and loading do, so those tests register their
// own user and can re-run against the persistent database.
const prisma = new PrismaClient();
test.afterAll(async () => {
  await prisma.$disconnect();
});

const p = en.simulation.page;
const s = p.scenarios;
const password = "a-strong-enough-password";
const DATASETS =
  "ilostat-employment-by-sector@2026-12-31+ilostat-employment-to-population@2026-12-31";

const CASES = [
  { code: "en", messages: en },
  { code: "uk", messages: uk },
] as const;

async function register(page: Page, label: string) {
  const runId = randomUUID().slice(0, 8);
  const email = `${label}-${runId}@test.winwinapproach.invalid`;
  await page.goto("/en/register");
  await page
    .getByLabel(en.auth.register.displayNameLabel)
    .fill(`Sector ${label} ${runId}`);
  await page.getByLabel(en.auth.register.emailLabel).fill(email);
  await page.getByLabel(en.auth.register.passwordLabel).fill(password);
  await page.getByRole("button", { name: en.auth.register.submit }).click();
  await expect(page.getByText(en.auth.register.success)).toBeVisible();
  await page.goto("/en/login");
  await page.getByLabel(en.auth.login.emailLabel).fill(email);
  await page.getByLabel(en.auth.login.passwordLabel).fill(password);
  await page.getByRole("button", { name: en.auth.login.submit }).click();
  await expect(page).toHaveURL("/en");
  return { email, runId };
}

// The page carries the whole model (datasets included) to the browser, so
// hydration takes a moment: wait for the scripts to settle before interacting,
// or an early fill/select is lost when React takes over.
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

const source = (page: Page, code: "en" | "uk", which: "auto" | "manual") =>
  page.getByRole("radio", {
    name: (code === "en" ? en : uk).simulation.params.labor_fte_source.options[
      which
    ],
  });
const country = (page: Page, code: "en" | "uk") =>
  page.getByRole("combobox", {
    name: (code === "en" ? en : uk).simulation.params.economy_reference_country
      .name,
  });
const factor = (page: Page, code: "en" | "uk", id: "needs" | "productivity") =>
  page.getByRole("spinbutton", {
    name: (code === "en" ? en : uk).simulation.params[
      id === "needs"
        ? "needs_relative_to_reference"
        : "production_productivity_relative_to_reference"
    ].name,
    exact: true,
  });
const run = (page: Page, code: "en" | "uk" = "en") =>
  page.getByRole("button", {
    name: (code === "en" ? en : uk).simulation.page.actions.run,
  });
const totalFte = (page: Page) => page.getByTestId("sector-total-fte");

for (const c of CASES) {
  test.describe(`sector workforce (${c.code})`, () => {
    test("the default run is automatic: sector block, reference line, 13 sectors, no proof", async ({
      page,
    }) => {
      await open(page, `/${c.code}/simulation`);
      await expect(source(page, c.code, "auto")).toBeChecked();
      await expect(country(page, c.code)).toHaveValue("UKR");
      await run(page, c.code).click();

      const block = page.getByTestId("sector-workforce");
      await expect(block).toBeVisible();
      await expect(page.getByTestId("sector-estimate-note")).toBeVisible();
      await expect(page.getByTestId("sector-reference")).toContainText("2021");
      await expect(page.getByTestId("sector-row")).toHaveCount(13);
      await expect(page.getByTestId("sector-attribution")).toContainText(
        "ILOSTAT",
      );
      await expect(page.getByTestId("no-proof")).toBeVisible();
      // Ecology has no reference data: a statement, not a zero.
      const ecology = block.locator('[data-sector="ecology"]');
      await expect(ecology.getByTestId("sector-fte")).toHaveText(
        c.messages.simulation.page.sector.noData,
      );
      await expect(totalFte(page)).not.toBeEmpty();
    });

    test("localized country names in the picker", async ({ page }) => {
      await open(page, `/${c.code}/simulation`);
      const expected = new Intl.DisplayNames([c.code], { type: "region" }).of(
        "DE",
      )!;
      await expect(
        country(page, c.code).locator('option[value="DEU"]'),
      ).toHaveText(expected);
    });
  });
}

test("manual mode hides the country and the factors and reproduces the v0.1 numbers", async ({
  page,
}) => {
  await open(page, "/en/simulation");
  await expect(country(page, "en")).toBeVisible();
  await expect(factor(page, "en", "needs")).toBeVisible();
  await expect(
    page.getByRole("spinbutton", {
      name: en.simulation.params.labor_required_fte_share.name,
      exact: true,
    }),
  ).toHaveCount(0);

  await page
    .getByText(en.simulation.params.labor_fte_source.options.manual, {
      exact: true,
    })
    .click();
  await expect(country(page, "en")).toHaveCount(0);
  await expect(factor(page, "en", "needs")).toHaveCount(0);
  await expect(factor(page, "en", "productivity")).toHaveCount(0);
  await expect(
    page.locator('[data-parameter-inactive="economy.reference_country"]'),
  ).toBeVisible();
  await expect(
    page.getByRole("spinbutton", {
      name: en.simulation.params.labor_required_fte_share.name,
      exact: true,
    }),
  ).toBeVisible();

  await run(page).click();
  await expect(page.getByTestId("necessary-work")).toHaveText("9.7 years");
  await expect(page.getByTestId("work-free")).toHaveText("44.3 years");
  await expect(page.getByTestId("sector-workforce")).toHaveCount(0);
});

test("changing the country and a factor changes the sector result", async ({
  page,
}) => {
  await open(page, "/en/simulation");
  await run(page).click();
  const ukraine = (await totalFte(page).textContent())!;
  const ukraineSector = (await page
    .locator('[data-sector="industry"]')
    .getByTestId("sector-fte")
    .textContent())!;

  await country(page, "en").selectOption("DEU");
  await expect(page.getByTestId("stale-notice")).toBeVisible();
  await run(page).click();
  await expect(page.getByTestId("sector-reference")).toContainText("Germany");
  const germany = (await totalFte(page).textContent())!;
  expect(germany).not.toBe(ukraine);
  expect(
    await page
      .locator('[data-sector="industry"]')
      .getByTestId("sector-fte")
      .textContent(),
  ).not.toBe(ukraineSector);

  // A higher productivity means fewer people for the same needs.
  await factor(page, "en", "productivity").fill("1.5");
  await run(page).click();
  await expect(totalFte(page)).not.toHaveText(germany);
  const efficient = await totalFte(page).textContent();
  await factor(page, "en", "productivity").fill("1");
  await factor(page, "en", "needs").fill("1.25");
  await run(page).click();
  await expect(totalFte(page)).not.toHaveText(germany);
  await expect(totalFte(page)).not.toHaveText(efficient!);
});

test("keyboard only: change the source and the country without a mouse", async ({
  page,
}) => {
  await open(page, "/en/simulation");
  await source(page, "en", "auto").focus();
  await page.keyboard.press("ArrowRight");
  await expect(source(page, "en", "manual")).toBeChecked();
  await expect(country(page, "en")).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(source(page, "en", "auto")).toBeChecked();
  await expect(country(page, "en")).toBeVisible();

  await country(page, "en").focus();
  await page.keyboard.type("Germ");
  await expect(country(page, "en")).toHaveValue("DEU");
  await factor(page, "en", "needs").focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("1.25");
  await page.keyboard.press("Tab");
  await run(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sector-reference")).toContainText("Germany");
});

test.describe("layout", () => {
  for (const { width, height } of [
    { width: 360, height: 740 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ]) {
    test(`the sector block fits at ${width}px (en and uk)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      for (const c of CASES) {
        await open(page, `/${c.code}/simulation`);
        await country(page, c.code).selectOption("DEU");
        await run(page, c.code).click();
        await expect(page.getByTestId("sector-workforce")).toBeVisible();
        const fits = await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        );
        expect(fits).toBe(true);
      }
    });
  }
});

test("a member saves, reloads and loads an automatic scenario; the export carries the new values", async ({
  page,
}) => {
  await register(page, "sectors");
  const name = `Germany plan ${randomUUID().slice(0, 6)}`;
  await open(page, "/en/simulation");
  await country(page, "en").selectOption("DEU");
  await factor(page, "en", "needs").fill("1.25");
  await page.getByLabel(s.nameLabel).fill(name);
  await page.getByRole("button", { name: s.save, exact: true }).click();
  await expect(page.getByTestId("scenarios-status")).toHaveText(s.saved);

  await page.reload();
  await expect(country(page, "en")).toHaveValue("UKR");
  const row = page.getByTestId("scenario-row").filter({ hasText: name });
  await row.getByRole("button", { name: `${s.load}: ${name}` }).click();
  await expect(page.getByTestId("scenarios-status")).toHaveText(s.loaded);
  await expect(country(page, "en")).toHaveValue("DEU");
  await expect(factor(page, "en", "needs")).toHaveValue("1.25");
  await expect(source(page, "en", "auto")).toBeChecked();
  await expect(page.getByTestId("sector-reference")).toContainText("Germany");
  await expect(page.getByTestId("versions")).toContainText("0.2.0");
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  await expect(page.getByTestId("model-mismatch-notice")).toHaveCount(0);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: s.exportJson }).click();
  const parsed = JSON.parse(
    fs.readFileSync((await (await download).path())!, "utf8"),
  );
  expect(parsed.input["labor.fte_source"]).toBe("auto");
  expect(parsed.input["economy.reference_country"]).toBe("DEU");
  expect(parsed.input["needs.relative_to_reference"]).toBe(1.25);
  expect(parsed.datasetVersion).toBe(DATASETS);
  expect(parsed.result.reference.country).toBe("DEU");
  expect(parsed.result.workforce.bySector).toHaveLength(13);
});

test("a scenario saved with model 0.1 opens in manual mode with its stored numbers", async ({
  page,
}) => {
  const { email } = await register(page, "legacy");
  const owner = await prisma.user.findUniqueOrThrow({ where: { email } });
  const input = {
    "demography.population_total": 1_000_000,
    "demography.life_expectancy": 70,
    "demography.working_start_age": 16,
    "demography.children_share": 20,
    "demography.elderly_share": 15,
    "labor.required_fte_share": 10,
    "labor.availability": 85,
    "labor.vocational_education_years": 1.5,
    "labor.target_period_years": 10,
    "labor.upper_working_age_reference": 65,
  };
  // The stored v0.1 result: exactly what model 0.1.0 produced.
  const result = legacy[0].result;
  const name = `Old plan ${randomUUID().slice(0, 6)}`;
  await prisma.simulationScenario.create({
    data: {
      ownerId: owner.id,
      name,
      input: JSON.stringify(input),
      result: JSON.stringify(result),
      modelVersion: "0.1.0",
      registryVersion: "1",
      datasetVersion: "none",
      computedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  });

  await open(page, "/en/simulation");
  const row = page.getByTestId("scenario-row").filter({ hasText: name });
  await row.getByRole("button", { name: `${s.load}: ${name}` }).click();
  await expect(page.getByTestId("scenarios-status")).toHaveText(s.loaded);
  await expect(source(page, "en", "manual")).toBeChecked();
  await expect(
    page.getByRole("spinbutton", {
      name: en.simulation.params.labor_required_fte_share.name,
      exact: true,
    }),
  ).toHaveValue("10");
  await expect(page.getByTestId("versions")).toContainText("0.1.0");
  await expect(page.getByTestId("model-mismatch-notice")).toBeVisible();
  await expect(page.getByTestId("sector-workforce")).toHaveCount(0);

  // Running again recomputes explicitly, with the same v0.1 numbers.
  await run(page).click();
  await expect(page.getByTestId("necessary-work")).toHaveText("9.7 years");
  await expect(page.getByTestId("versions")).toContainText("0.2.0");
});
