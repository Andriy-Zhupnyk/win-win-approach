import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import uk from "../messages/uk.json";

// Spec 0024 test plan. The page needs no login and no database: the model runs
// in the browser.
const CASES = [
  { code: "en", messages: en, years: (v: string) => `${v} years`, dec: "." },
  { code: "uk", messages: uk, years: (v: string) => `${v} р.`, dec: "," },
] as const;

const NAMES = {
  en: { life: "Life expectancy", availability: "Availability for work" },
  uk: {
    life: uk.simulation.params.demography_life_expectancy.name,
    availability: uk.simulation.params.labor_availability.name,
  },
} as const;

// The page carries the whole model (datasets included) to the browser, so
// hydration takes a moment: wait for the scripts to settle before interacting,
// or an early fill/select is lost when React takes over.
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

const sourceOptions = (code: "en" | "uk") =>
  (code === "en" ? en : uk).simulation.params.labor_fte_source.options;

const spin = (page: Page, name: string) =>
  page.getByRole("spinbutton", { name, exact: true });

for (const c of CASES) {
  const p = c.messages.simulation.page;
  const names = NAMES[c.code];

  test.describe(`simulation page (${c.code})`, () => {
    test("opens from the nav, runs the defaults and shows the numbers", async ({
      page,
    }) => {
      await page.goto(`/${c.code}`);
      const nav = page.getByRole("navigation");
      const links = await nav.getByRole("link").allTextContents();
      expect(links.indexOf(c.messages.nav.simulation)).toBe(
        links.indexOf(c.messages.nav.discussion) + 1,
      );
      await nav
        .getByRole("link", { name: c.messages.nav.simulation, exact: true })
        .click();
      await expect(page).toHaveURL(`/${c.code}/simulation`);
      await expect(page).toHaveTitle(p.title);
      await expect(
        page.getByRole("heading", { level: 1, name: p.heading }),
      ).toBeVisible();
      await expect(page.getByTestId("empty")).toBeVisible();

      // The v0.1 numbers (9.7 / 44.3) belong to the manual workforce source;
      // the default since model 0.2 is the reference country (spec 0031).
      await page
        .getByText(sourceOptions(c.code).manual, { exact: true })
        .click();
      await page.getByRole("button", { name: p.actions.run }).click();
      await expect(page.getByTestId("necessary-work")).toHaveText(
        c.years(`9${c.dec}7`),
      );
      await expect(page.getByTestId("work-free")).toHaveText(
        c.years(`44${c.dec}3`),
      );
      await expect(page.getByTestId("end-age")).toHaveText(`25${c.dec}7`);
      await expect(page.getByTestId("fte")).not.toBeEmpty();
      await expect(page.getByTestId("people-required")).not.toBeEmpty();
      await expect(page.getByTestId("life-cycle")).toBeVisible();
      await expect(page.getByTestId("no-proof")).toBeVisible();
      await expect(page.getByTestId("unavailable")).toBeVisible();
    });

    test("keeps the old result on edit with a stale notice; reset keeps the result", async ({
      page,
    }) => {
      await open(page, `/${c.code}/simulation`);
      await page.getByRole("button", { name: p.actions.run }).click();
      const before = await page.getByTestId("necessary-work").textContent();

      await spin(page, names.life).fill("80");
      await expect(page.getByRole("status")).toContainText(p.stale);
      await expect(page.getByTestId("necessary-work")).toHaveText(before!);

      await page.getByRole("button", { name: p.actions.reset }).click();
      await expect(spin(page, names.life)).toHaveValue("70");
      await expect(page.getByTestId("stale-notice")).toHaveCount(0);
      await expect(page.getByTestId("necessary-work")).toHaveText(before!);

      await spin(page, names.life).fill("80");
      await expect(page.getByTestId("stale-notice")).toBeVisible();
      await page.getByRole("button", { name: p.actions.run }).click();
      await expect(page.getByTestId("stale-notice")).toHaveCount(0);
    });

    test("shows translated errors and does not run on invalid values", async ({
      page,
    }) => {
      await open(page, `/${c.code}/simulation`);
      await spin(page, names.availability).fill("150");
      await page.getByRole("button", { name: p.actions.run }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: p.errors.summary }),
      ).toBeVisible();
      await expect(spin(page, names.availability)).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(page.getByTestId("results")).toHaveCount(0);
    });

    test("runs the reference template and shows 9.7 and 44.3 years", async ({
      page,
    }) => {
      await open(page, `/${c.code}/simulation`);
      await page
        .getByRole("combobox", { name: p.templates.label })
        .selectOption("reference_example");
      await expect(
        spin(
          page,
          c.messages.simulation.params.demography_population_total.name,
        ),
      ).toHaveValue("1000000");
      await page.getByRole("button", { name: p.actions.run }).click();
      await expect(page.getByTestId("necessary-work")).toHaveText(
        c.years(`9${c.dec}7`),
      );
      await expect(page.getByTestId("work-free")).toHaveText(
        c.years(`44${c.dec}3`),
      );
    });

    test("explains an infeasible scenario without free period, end age or life cycle", async ({
      page,
    }) => {
      await open(page, `/${c.code}/simulation`);
      await spin(page, names.availability).fill("0");
      await page.getByRole("button", { name: p.actions.run }).click();
      await expect(page.getByTestId("infeasible")).toContainText(
        p.result.infeasibleHeading,
      );
      for (const id of ["work-free", "end-age", "free-share", "life-cycle"]) {
        await expect(page.getByTestId(id)).toHaveCount(0);
      }
    });

    test("switches mode and expands a planned section without controls", async ({
      page,
    }) => {
      await open(page, `/${c.code}/simulation`);
      const childrenShare =
        c.messages.simulation.params.demography_children_share.name;
      await expect(spin(page, childrenShare)).toHaveCount(0);
      await page.getByText(p.modes.advanced.name, { exact: true }).click();
      await expect(spin(page, childrenShare)).toBeVisible();

      await page.getByText(p.modes.research.name, { exact: true }).click();
      await expect(page.getByText("demography.life_expectancy")).toBeVisible();

      const planned = page.getByRole("button", {
        name: new RegExp(c.messages.simulation.sections.natural_resources.name),
      });
      await expect(planned).toHaveAttribute("aria-expanded", "false");
      await expect(planned).toContainText(p.sections.planned);
      await planned.click();
      await expect(planned).toHaveAttribute("aria-expanded", "true");
      const panel = page.locator(
        `#${await planned.getAttribute("aria-controls")}`,
      );
      await expect(panel).toBeVisible();
      await expect(panel.getByRole("spinbutton")).toHaveCount(0);
      await expect(panel.getByRole("slider")).toHaveCount(0);
    });

    test("runs with the keyboard only", async ({ page }) => {
      await open(page, `/${c.code}/simulation`);
      await spin(page, names.availability).focus();
      await page.keyboard.press("Control+a");
      await page.keyboard.type("90");
      for (let i = 0; i < 40; i += 1) {
        const onRun = await page.evaluate(
          (label) => document.activeElement?.textContent === label,
          p.actions.run,
        );
        if (onRun) break;
        await page.keyboard.press("Tab");
      }
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("necessary-work")).toBeVisible();
    });
  });
}

test.describe("layout", () => {
  for (const { width, height } of [
    { width: 360, height: 740 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ]) {
    test(`no horizontal scroll at ${width}px, before and after a run`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      for (const code of ["en", "uk"]) {
        await open(page, `/${code}/simulation`);
        const fits = () =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          );
        expect(await fits()).toBe(true);
        await page
          .getByRole("button", { name: en.simulation.page.actions.run })
          .or(
            page.getByRole("button", { name: uk.simulation.page.actions.run }),
          )
          .click();
        await expect(page.getByTestId("results")).toBeVisible();
        expect(await fits()).toBe(true);
      }
    });
  }

  test("two columns from 1024px up, container capped at 1280px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await open(page, "/en/simulation");
    await page
      .getByRole("button", { name: en.simulation.page.actions.run })
      .click();
    const main = await page.locator("main").boundingBox();
    expect(main!.width).toBeLessThanOrEqual(1280);
    const settings = await page
      .getByRole("heading", { name: en.simulation.page.settingsHeading })
      .boundingBox();
    const results = await page
      .getByRole("heading", { name: en.simulation.page.resultsHeading })
      .boundingBox();
    expect(results!.x).toBeGreaterThan(settings!.x + 300);
    expect(Math.abs(results!.y - settings!.y)).toBeLessThan(5);
  });

  test("stacks below 1024px: settings, Run, results; tap targets >= 40px at 360px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, "/en/simulation");
    const run = page.getByRole("button", {
      name: en.simulation.page.actions.run,
    });
    const settings = await page
      .getByRole("heading", { name: en.simulation.page.settingsHeading })
      .boundingBox();
    const runBox = await run.boundingBox();
    const results = await page
      .getByRole("heading", { name: en.simulation.page.resultsHeading })
      .boundingBox();
    expect(settings!.y).toBeLessThan(runBox!.y);
    expect(runBox!.y).toBeLessThan(results!.y);

    for (const target of [
      run,
      page.getByRole("button", { name: en.simulation.page.actions.reset }),
      page.getByRole("combobox", { name: en.simulation.page.templates.label }),
      page.getByRole("button", { name: /Population and demography/ }),
      page.getByRole("spinbutton", { name: "Life expectancy", exact: true }),
      page.getByText(en.simulation.page.modes.basic.name, { exact: true }),
    ]) {
      const box = await target.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(40);
    }
  });
});
