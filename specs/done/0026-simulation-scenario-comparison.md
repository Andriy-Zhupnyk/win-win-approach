# 0026 — Scenario comparison

**Status:** Done (merged in #28)
**Depends on:** 0024, 0025

## Context / why

The task calls comparing scenarios the feature that turns the page from a
calculator into a research tool: save a result, change a few parameters, and
see the old and new scenario side by side. Saved scenarios exist since 0025;
this spec adds the comparison view. It is a pure presentation of already
stored (or just computed) results: nothing is recalculated and nothing is
written.

## Scope

1. **Pure comparison logic** in `lib/simulation/compare.ts` (no React, no
   database, no `Date`, no randomness; covered by the existing purity test).
   `compareScenarios(items)` takes 2–4 items
   `{ key, label, input, result, modelVersion, registryVersion, datasetVersion }`
   and returns:
   - `parameters`: one row per registry parameter that has `active: true`, in
     registry order, with the value of every item and `differs` (true when the
     items' values are not all equal);
   - `results`: one row per headline result — necessary-work period, work-free
     period, end age, free share of life, required FTE, people required, annual
     cohort, rating band — with the value of every item. A value the model
     could not calculate (`null`, for example an infeasible scenario) stays
     `null`; it is never turned into 0;
   - `deltas`: for each numeric headline result, the difference of every item
     to the **first item (the baseline)**, or `null` when either side is `null`.
     The sign is the plain arithmetic difference (a shorter period is negative);
   - `versionsDiffer`: true when the items do not all share the same
     `modelVersion`, `registryVersion` and `datasetVersion`;
   - `warnings` per item (the result's warning codes), passed through.
     It **never ranks, scores or names a "best" scenario.** Invalid input (fewer
     than 2 or more than 4 items, duplicate keys) is rejected with a typed error,
     not an exception.
2. **Limit constant** `MAX_COMPARED_SCENARIOS = 4` in
   `lib/simulation/compare.ts` (UI and logic share it).
3. **Choosing what to compare** (logged-in users only, as in the task's
   permission list; visitors see nothing new). In the "My scenarios" panel
   each saved scenario gets a "Compare" checkbox. A **Compare selected** button
   (enabled for 2–4 selections) opens the comparison. When a result is currently
   displayed, an extra option "Include the current result" adds it as an item
   labeled with a translated "Current result" label; it counts toward the 4.
   Selecting a 5th item is blocked with a translated message. The server is not
   asked for anything new: the stored input and result of each selected saved
   scenario are fetched with the existing `loadScenario` action (owner check
   already enforced there; a "not found" or failed fetch shows a translated
   error and no partial comparison).
4. **Comparison view** (a section under the results panel, closable, focus
   moves to its heading when opened):
   - a real `<table>`: columns are the scenarios (the first one marked
     "Baseline"), rows are grouped as _Parameters_ and _Results_; names via
     translation keys, units shown, numbers through the next-intl formatter;
   - a **"Show only parameters that differ"** checkbox, on by default; rows with
     differences are also marked with text (not color alone);
   - the **difference to the baseline** under each numeric result for every
     non-baseline column, always with an explicit sign (`+`, `−`, or "no
     change"), e.g. "−28 years"; "not calculable" when `null`;
   - a **life-cycle bar per scenario** on one shared age axis (scaled to the
     longest life expectancy among the items, so bars are visually comparable),
     reusing the 0024 bar; no bar for an infeasible scenario, only its translated
     reason;
   - the rating band name and the warnings of each scenario, so a shorter
     period alongside new warnings is visible; the **"not proof of
     feasibility"** statement from the results panel is repeated once;
   - a translated notice when `versionsDiffer` ("calculated with different model
     versions, results may not be strictly comparable"); nothing is recalculated
     to hide the difference;
   - on a phone the table sits in a horizontally scrollable region that is
     keyboard focusable and has an accessible name; the **page itself** never
     scrolls horizontally; tap targets are >= 40 px below `sm`.
5. **Docs.** Extend `docs/simulation/README.md`: what comparison does and does
   not do (stored results, baseline = first column, signs, `null` handling, no
   ranking, version-difference rule, limit of 4).
6. `specs/README.md`: add this spec to the table.

## Non-goals

- Ranking, scoring, "best scenario" labels, recommendations, sensitivity
  analysis, reverse simulation.
- Comparing other users' or shared-link scenarios, or more than 4 items.
- Saving, sharing or exporting a comparison; comparison history.
- Recalculating stored results; any new Server Action, database model or
  migration; any change to the engine, registry values or versions.
- Comparison charts beyond the life-cycle bars; dynamics over decades.
- Scenario discussions and publishing (later specs).

## Data model changes

None.

## User-facing behavior

A logged-in user ticks 2–4 saved scenarios (and optionally the current result),
presses Compare selected and sees a table with the first scenario as the
baseline: which parameters differ, each headline result, the signed difference to
the baseline and the life-cycle bars on a common axis, with warnings and
ratings next to them. Nothing is judged for them. They can close the view and
change the selection.

## i18n

New `simulation.page.compare.*` keys: checkbox and button labels, the
"Include the current result" and "Current result" labels, baseline label, group
headings, "show only parameters that differ", difference and "no change" /
"not calculable" texts, the version-difference notice, limit and fetch error
messages, accessible names, the repeated feasibility statement. Both
`uk.json` and `en.json`; American English; existing keys reused.

## Acceptance criteria

- [ ] `compareScenarios` returns parameter rows in registry order with correct
      `differs`, headline rows, and deltas to the first item; a shorter period is
      a negative delta.
- [ ] A `null` result (infeasible scenario) stays `null` in rows and deltas and
      renders as "not calculable", never as 0.
- [ ] Fewer than 2 or more than 4 items, or duplicate keys, return a typed error.
- [ ] `versionsDiffer` is true when any of the three versions differ, and the
      notice is shown.
- [ ] The function never produces a ranking or winner field; the view shows no
      "best" or "winner" wording.
- [ ] Visitors see no compare controls; logged-in users see a checkbox per saved
      scenario and the button is enabled only for 2–4 selections; a 5th selection
      is blocked with a message.
- [ ] "Include the current result" appears only when a result is displayed and
      counts toward the limit.
- [ ] The comparison fetches only the caller's own scenarios through the existing
      action; a failed or "not found" fetch shows an error and no partial table.
- [ ] The table has proper headers, the baseline is marked, differing rows are
      marked with text, signed differences are shown with explicit signs.
- [ ] Life-cycle bars share one age axis; none is drawn for an infeasible
      scenario.
- [ ] No horizontal page scroll at 360, 768 and 1280 px; the table region is
      keyboard focusable and named; the whole flow works by keyboard.
- [ ] Both locales have every new key; American English; no hard-coded text.
- [ ] No new dependency, migration or Server Action; `lib/simulation/` purity
      test passes; no change to engine behavior or versions.
- [ ] Gates pass: `npm run verify`, `npm run test:e2e` for the new e2e file.

## Test plan

Vitest:

- `lib/simulation/compare.ts`: baseline deltas (including negative), `differs`,
  `null` handling for infeasible items, ordering, limits and typed errors,
  `versionsDiffer`, no ranking fields, purity (covered by the existing scan).
- Panel/view component tests: selection rules (2–4, 5th blocked, current-result
  option), only-differences toggle, version notice, error on failed fetch, text
  markers and signs, rendering in both locales.

Playwright (`e2e/simulation-compare.spec.ts`, seeded user as in 0025): save two
scenarios that differ in availability, select both, compare, see the differing
parameter row, the signed difference to the baseline and two life-cycle bars;
include the current result and see a third column; the 5th selection is blocked;
an infeasible scenario shows "not calculable"; a visitor sees no compare
controls; phone width has no horizontal page scroll and the table region is
reachable by keyboard.
