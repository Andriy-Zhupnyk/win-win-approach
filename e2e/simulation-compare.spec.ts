import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import en from "../messages/en.json";
import uk from "../messages/uk.json";

// Spec 0026 test plan: a member saves scenarios that differ, compares them
// (differing row, signed difference, life-cycle bars), includes the current
// result, hits the limit of 4, sees "not calculable" for an infeasible
// scenario; a visitor sees no compare controls; a phone has no horizontal page
// scroll and reaches the table by keyboard. Every test registers its own user.
const s = en.simulation.page.scenarios;
const c = en.simulation.page.compare;
const password = "a-strong-enough-password";

async function register(page: Page, code: "en" | "uk", label: string) {
  const messages = code === "en" ? en : uk;
  const runId = randomUUID().slice(0, 8);
  const email = `${label}-${code}-${runId}@test.winwinapproach.invalid`;
  await page.goto(`/${code}/register`);
  await page
    .getByLabel(messages.auth.register.displayNameLabel)
    .fill(`Compare ${label} ${runId}`);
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
}

const field = (page: Page, name: string) =>
  page.getByRole("spinbutton", { name, exact: true });
const availability = (page: Page) => field(page, "Availability for work");
const life = (page: Page) => field(page, "Life expectancy");
const status = (page: Page) => page.getByTestId("scenarios-status");
const compareStatus = (page: Page) => page.getByTestId("compare-status");
const pick = (page: Page, name: string) =>
  page.getByRole("checkbox", { name: `${c.select}: ${name}`, exact: true });
const compareButton = (page: Page) =>
  page.getByRole("button", { name: c.button });

async function save(page: Page, name: string, values: Record<string, string>) {
  if (values.availability) await availability(page).fill(values.availability);
  if (values.life) await life(page).fill(values.life);
  await page.getByLabel(s.nameLabel, { exact: true }).fill(name);
  await page.getByRole("button", { name: s.save, exact: true }).click();
  await expect(status(page)).toHaveText(s.saved);
}

const tag = () => randomUUID().slice(0, 6);

test("a member compares two scenarios, adds the current result and hits the limit", async ({
  page,
}) => {
  await register(page, "en", "compare");
  await page.goto("/en/simulation");
  const id = tag();
  const a = `Base ${id}`;
  const b = `Full availability ${id}`;
  await save(page, a, {});
  await save(page, b, { availability: "100" });

  // Nothing to compare with one selection.
  await expect(compareButton(page)).toBeDisabled();
  await pick(page, a).check();
  await expect(compareButton(page)).toBeDisabled();
  await pick(page, b).check();
  await expect(compareButton(page)).toBeEnabled();
  await compareButton(page).click();

  const view = page.getByTestId("comparison");
  await expect(view).toBeVisible();
  await expect(
    view.getByRole("heading", { name: c.heading, exact: true }),
  ).toBeFocused();

  // Baseline = the first selected scenario.
  const columns = view.getByTestId("compare-column");
  await expect(columns).toHaveCount(2);
  await expect(columns.nth(0)).toContainText(a);
  await expect(columns.nth(0)).toContainText(c.baseline);
  await expect(columns.nth(1)).toContainText(b);

  // Only the differing parameter is listed, marked with text.
  const rows = view.getByTestId("compare-param");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Availability for work");
  await expect(rows.first()).toContainText(c.differs);
  await view.getByRole("checkbox", { name: c.onlyDiffering }).uncheck();
  // Every registry parameter, the unused ones marked "not used".
  await expect(rows).toHaveCount(14);

  // A higher availability shortens the period: a negative, explicit sign.
  await expect(view.getByTestId("compare-delta-necessaryWork-1")).toHaveText(
    /^−\d[\d,.]* years$/,
  );
  await expect(view.getByTestId("compare-delta-workFree-1")).toHaveText(
    /^\+\d[\d,.]* years$/,
  );
  await expect(view.getByTestId("compare-delta-requiredFte-1")).toHaveText(
    c.noChange,
  );
  await expect(view.getByRole("img")).toHaveCount(2);
  await expect(view.getByTestId("compare-no-proof")).toBeVisible();
  await expect(view.getByTestId("compare-versions-notice")).toHaveCount(0);
  await expect(view).not.toContainText(/best|winner/i);

  // Add the current result (a third scenario, availability 65: longer than
  // the baseline but still feasible with the reference-country workforce).
  await availability(page).fill("65");
  await page.getByRole("button", { name: "Run simulation" }).click();
  await page.getByLabel(c.includeCurrent).check();
  await compareButton(page).click();
  await expect(view.getByTestId("compare-column")).toHaveCount(3);
  await expect(view.getByTestId("compare-column").nth(2)).toContainText(
    c.currentLabel,
  );
  await expect(view.getByRole("img")).toHaveCount(3);
  // A longer period than the baseline: a plus sign.
  await expect(view.getByTestId("compare-delta-necessaryWork-2")).toHaveText(
    /^\+\d[\d,.]* years$/,
  );

  // Close and reopen from the kept selection.
  await view.getByRole("button", { name: c.close }).click();
  await expect(view).toHaveCount(0);

  // The limit: 3 saved + the current result = 4; a 5th is blocked.
  const extra = [`Extra one ${id}`, `Extra two ${id}`];
  await save(page, extra[0], { life: "80" });
  await save(page, extra[1], { life: "90" });
  await pick(page, a).check();
  await pick(page, b).check();
  await pick(page, extra[0]).check();
  await expect(page.getByLabel(c.includeCurrent)).toBeChecked();
  await pick(page, extra[1]).click();
  await expect(pick(page, extra[1])).not.toBeChecked();
  await expect(compareStatus(page)).toContainText(
    c.limit.replace("{max}", "4"),
  );
  await expect(compareButton(page)).toBeEnabled();
});

test("an infeasible scenario shows not calculable and no life-cycle bar", async ({
  page,
}) => {
  await register(page, "en", "infeasible");
  await page.goto("/en/simulation");
  const id = tag();
  const ok = `Feasible ${id}`;
  const bad = `Nobody available ${id}`;
  await save(page, ok, {});
  await save(page, bad, { availability: "0" });

  await pick(page, ok).check();
  await pick(page, bad).check();
  await compareButton(page).click();
  const view = page.getByTestId("comparison");
  await expect(view.getByTestId("compare-value-necessaryWork-1")).toHaveText(
    c.notCalculable,
  );
  await expect(view.getByTestId("compare-delta-necessaryWork-1")).toHaveText(
    c.notCalculable,
  );
  await expect(view.getByTestId("compare-infeasible")).toContainText(
    en.simulation.page.result.infeasibleHeading,
  );
  await expect(view.getByRole("img")).toHaveCount(1);
});

test("a visitor sees no compare controls", async ({ page }) => {
  await page.goto("/en/simulation");
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(page.getByTestId("results")).toBeVisible();
  await expect(page.getByTestId("compare-controls")).toHaveCount(0);
  await expect(compareButton(page)).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: c.select })).toHaveCount(0);
  await expect(page.getByTestId("comparison")).toHaveCount(0);
});

test("the whole flow works by keyboard", async ({ page }) => {
  await register(page, "en", "keys");
  await page.goto("/en/simulation");
  const id = tag();
  const a = `Keys A ${id}`;
  const b = `Keys B ${id}`;
  await save(page, a, {});
  await save(page, b, { availability: "100" });

  await pick(page, a).focus();
  await page.keyboard.press("Space");
  await pick(page, b).focus();
  await page.keyboard.press("Space");
  await compareButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: c.heading, exact: true }),
  ).toBeFocused();
  const toggle = page.getByRole("checkbox", { name: c.onlyDiffering });
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).not.toBeChecked();
  await page.getByRole("button", { name: c.close }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("comparison")).toHaveCount(0);
});

test("the Ukrainian page compares in Ukrainian", async ({ page }) => {
  await register(page, "uk", "ukr");
  const t = uk.simulation.page;
  await page.goto("/uk/simulation");
  const id = tag();
  const names = [`Сценарій А ${id}`, `Сценарій Б ${id}`];
  for (const [index, name] of names.entries()) {
    await field(page, uk.simulation.params.labor_availability.name).fill(
      index === 0 ? "85" : "100",
    );
    await page.getByLabel(t.scenarios.nameLabel).fill(name);
    await page
      .getByRole("button", { name: t.scenarios.save, exact: true })
      .click();
    await expect(page.getByTestId("scenarios-status")).toHaveText(
      t.scenarios.saved,
    );
  }
  for (const name of names) {
    await page
      .getByRole("checkbox", { name: `${t.compare.select}: ${name}` })
      .check();
  }
  await page.getByRole("button", { name: t.compare.button }).click();
  const view = page.getByTestId("comparison");
  await expect(
    view.getByRole("heading", { name: t.compare.heading }),
  ).toBeVisible();
  await expect(view.getByTestId("compare-column").first()).toContainText(
    t.compare.baseline,
  );
  await expect(view.getByTestId("compare-delta-necessaryWork-1")).toHaveText(
    /^−/,
  );
});

for (const width of [360, 768, 1280]) {
  test(`no horizontal page scroll with a comparison at ${width}px`, async ({
    page,
  }) => {
    await register(page, "en", `width${width}`);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/en/simulation");
    const id = tag();
    const a = `A rather long scenario name to wrap ${width} ${id}`;
    const b = `Another rather long scenario name ${width} ${id}`;
    await save(page, a, {});
    await save(page, b, { availability: "100", life: "90" });
    await page.getByLabel(c.includeCurrent).check();
    await pick(page, a).check();
    await pick(page, b).check();
    await compareButton(page).click();
    const view = page.getByTestId("comparison");
    await expect(view.getByTestId("compare-column")).toHaveCount(3);
    await view.getByRole("checkbox", { name: c.onlyDiffering }).uncheck();

    const fits = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      );
    expect(await fits()).toBe(true);

    // The table region is named and takes focus from the keyboard.
    const region = view.getByRole("region", { name: c.tableLabel });
    await region.focus();
    await expect(region).toBeFocused();
    if (width < 640) {
      // The table is wider than the phone: it scrolls inside its region.
      expect(
        await region.evaluate((el) => el.scrollWidth > el.clientWidth),
      ).toBe(true);
      // >= 40 px touch targets below `sm`.
      const targets = [
        compareButton(page),
        view.getByRole("button", { name: c.close }),
        page.locator("label", { has: pick(page, a) }),
        page.locator("label", { has: page.getByLabel(c.includeCurrent) }),
        page.locator("label", {
          has: page.getByRole("checkbox", { name: c.onlyDiffering }),
        }),
      ];
      for (const target of targets) {
        expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      }
    }
  });
}
