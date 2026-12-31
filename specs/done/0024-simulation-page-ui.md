# 0024 — Simulation page (UI)

**Status:** Done (merged in #26)
**Depends on:** 0023, 0016

## Context / why

Spec 0023 shipped the pure simulation core (`lib/simulation/`: registry,
validation, `runSimulation`). Nothing uses it yet. This spec adds the public
**Simulation** page so anyone can change the v0.1 parameters, run the model and
read the result, with the layout from the owner's Task4 mockups (two columns,
expandable sections, life-cycle bar). Saving, loading, sharing, export and
comparison are the next specs (0025, 0026) and are **not** on this page yet.

## Scope

1. **Route and navigation.** Public page `app/[locale]/simulation/page.tsx`
   (no login, no database, no server actions). New nav item "Simulation" /
   «Симуляція» in `components/site-nav.tsx` right after "Discussion", visible to
   everyone, same tap-size classes as the other links (spec 0016). Page
   `<title>` and `<h1>` translated.
2. **Layout.** Main container `max-w-7xl` (1280 px). From the `lg` breakpoint:
   two columns, settings on the left, results on the right. Below it: one column,
   settings first, then the Run button, then results. White background, black
   primary button, gray secondary text, thin dividers, existing typography and
   dark-mode classes. Color only for the result tone, chart segments, warnings
   and shortages. No horizontal scroll at 360 px; interactive items >= 40 px tall
   below `sm` (spec 0016).
3. **Client workbench.** One client component holds the state (current values
   and, separately, the last result with the exact input it was computed from).
   It calls `resolveInput` and `runSimulation` from `lib/simulation/` in the
   browser (they are pure). No persistence in this spec: reloading the page
   resets everything.
4. **Modes.** A segmented control: **Basic / Advanced / Research**. Basic shows
   parameters with `level: "basic"`; Advanced adds `advanced`; Research adds
   `research`. In Research mode each parameter also shows its id, source type
   (`assumption`...), calibration status and affected modules, and the page shows
   the model and registry versions and the full assumptions list. A parameter
   hidden by the mode keeps its value (and is still used by the run).
5. **Sections from the registry.** All 11 sections are rendered as independent
   expandable panels (button with `aria-expanded` / `aria-controls`), in
   registry order. `active` sections list their parameters; `planned` sections
   show a "Planned" badge and their description, with **no controls and no
   numbers**. Nothing about planned modules looks operational.
6. **Generic controls.** One `ParameterControl` component renders any
   registry parameter: `slider` = range input plus a number input kept in sync;
   `number` = number input (with the log slider when `scale: "log"`). Visible
   label (translated name), description, unit, allowed range and the
   "scenario assumption" marker come from the registry and messages. The other
   control kinds are not rendered in this spec (no parameter uses them); an
   unknown kind must fail loudly in a test rather than render nothing. The log /
   linear position mapping is a pure helper in `lib/simulation/scale.ts` (value
   to slider position and back, snapped to `step` and clamped to the range).
   Adding a parameter to the registry (plus its messages) must make it appear
   with no UI change; a test proves this with a temporary registry entry.
7. **Age structure diagram.** In the Population section, a stacked bar (children /
   working age / 65+) with the percentages and people counts, computed from the
   current values via `splitPopulation`; it is always 100 % and sums to the
   population. Informational: states that it does not change the result in this
   version (the parameter descriptions already say so).
8. **Actions.** **Run simulation** (black primary): validates; if there are
   errors, shows them next to the offending controls and in a short summary
   (translated message per error code, parameter names translated), does **not**
   run, and keeps the previous result. Otherwise computes and shows the result.
   **Reset settings**: restores registry defaults and the default template,
   clears the validation errors, and **keeps the displayed result**. No Save /
   Load / Compare / Export / Share buttons yet.
9. **Stale-result notice.** The result is never cleared by editing. If the
   current values differ from the input of the displayed result, show (role
   `status`) the translated notice: "Settings have changed. Run the simulation
   again to update the results." / «Налаштування змінено. Запустіть симуляцію
   повторно.» It disappears after a new run or when values are changed back.
10. **Templates.** A select above the settings with two **transparent, editable**
    value sets in `lib/simulation/templates.ts` (partial inputs, ids and values
    only): `default_country` (registry defaults, "Conditional country") and
    `reference_example` (the Task4 section 5.3 example: 1 000 000 people, life
    expectancy 70, start age 16, FTE share 10 %, availability 85 %, vocational
    education 1.5 years). Choosing one replaces the values (not the result).
    When the values match no template the select shows "Custom". The template
    id never reaches the engine; a test proves identical values give identical
    results for any template. The other templates named in the task (market,
    mixed, highly automated, GS stages...) need parameters that do not exist yet
    and are **not** invented here.
11. **Results panel** (right column). Before the first run: a short empty state.
    After a run:
    - the **period of necessary work** (large), the **work-free period**, the
      **end age** of the working period and the **free share of life**, the
      rating band name and description (color tone by band: `critical` warning
      color, `target_gs` and above positive, others neutral);
    - **required workforce**, shown as FTE and, separately, as people, plus the
      annual cohort (labelled so FTE and head-count are never confused);
    - the **life-cycle bar**: childhood / working / free segments proportional
      to years with an age axis and a marker at the end age (SVG or CSS, no chart
      library), with a text alternative for screen readers;
    - the population split from the result;
    - **warnings** from the result (translated, with their params);
    - if `status` is `infeasible`: a clear explanation block with the reason,
      and **no** free period, end age, life-cycle or share (they are `null`);
      never a capped 49;
    - the **assumptions** and **limitations** lists (collapsed by default,
      always reachable), the "not proof of feasibility" statement visible without
      expanding, and the **unavailable results** list with a translated reason
      each (no numbers, no empty cards that look like zero);
    - model and registry version in small gray text.
12. **Numbers and text.** All numbers go through the next-intl formatter for the
    active locale. Every string is a next-intl key under `simulation.page.*`
    (and `nav.simulation`) in both `messages/uk.json` and `messages/en.json`;
    English uses **American** spelling; terms exactly as in spec 0023. The
    existing `simulation.*` keys from 0023 are reused, not duplicated.
13. **Accessibility.** Every control has a programmatic label and description,
    errors are tied with `aria-describedby`, sections, mode control and the
    template select work with keyboard only, focus order follows visual order,
    and the stale notice and run errors are announced (`role="status"` /
    `role="alert"`). Color is never the only carrier of meaning (rating, warning
    and shortage also have text).
14. **Docs.** Add a short "User interface" section to
    `docs/simulation/README.md` (how the page is built from the registry, how a
    new parameter shows up, what is intentionally not shown yet).

## Non-goals

- Saving, loading, duplicating, sharing, publishing, exporting, comparing
  scenarios, any database or server action (0025, 0026).
- Sector, resource, demography, transition, monetary views; the dynamics-over-
  decades chart; sensitivity analysis and recommendations; reverse simulation.
- The other scenario templates from the task, and any parameter that no module
  reads.
- A chart library or any new dependency; the radio / select / checkbox /
  segmented controls for parameters (the mode switch and template select are
  page chrome, not registry parameters).
- Persisting the state across reloads, URL state, analytics.
- Changes to the engine, registry values or `MODEL_VERSION` (a defect found in
  0023 is a separate fix or spec).

## Data model changes

None.

## User-facing behavior

A visitor opens Simulation from the menu, optionally picks a template or a mode,
expands sections, edits values (slider and number input stay in sync), presses
Run and reads the result and its warnings. Editing after a run leaves the old
result in place and shows the "run again" notice. Invalid values are explained
and nothing runs. Reset restores defaults without erasing the shown result. All
of it works on a phone, in Ukrainian and in English, and by keyboard.

## i18n

New `nav.simulation`; `simulation.page.*` for: heading, intro, mode names and
descriptions, template names and descriptions, action labels, stale notice, empty
state, result labels (including FTE vs people), chart and age-axis labels with
text alternatives, validation messages per error code and conflict rule, planned
badge, section expand / collapse labels, research-mode labels. Both locales,
checked by the existing key-parity test.

## Acceptance criteria

- [ ] `/en/simulation` and `/uk/simulation` render for a logged-out visitor, and
      the nav shows the link after "Discussion" for visitor, member, expert and
      admin.
- [ ] The container is capped at 1280 px; at >= 1024 px the settings and results
      are side by side, below that they stack (settings, Run, results).
- [ ] All 11 sections are shown; `planned` ones have a badge and no controls;
      `active` ones show their parameters according to the selected mode.
- [ ] Every control is rendered from the registry by one generic component; a
      parameter added to the registry appears without UI code changes.
- [ ] Slider and number input stay in sync; the log slider round-trips and
      snaps to `step`; values outside the range are reported, not silently clamped.
- [ ] The age-structure diagram always sums to 100 % and to the population.
- [ ] Run with the defaults shows the same numbers as `runSimulation` called
      directly in a test (no extra rounding logic beyond display formatting).
- [ ] Run with invalid values shows translated per-control errors, does not run
      and keeps the previous result.
- [ ] After editing a value following a run, the previous result is still shown
      together with the stale notice; running again or restoring the values
      removes the notice.
- [ ] Reset restores defaults and keeps the displayed result.
- [ ] An infeasible scenario (for example availability 0) shows the explanation
      and none of the free-period, end-age or life-cycle values.
- [ ] FTE and people are shown as separate, labeled values.
- [ ] Unavailable results are listed with reasons and without numbers.
- [ ] Templates only set values; identical values give identical results for
      every template; editing after choosing one shows "Custom".
- [ ] No hard-coded user-facing text in the new components; both locales have all
      keys; English text is American spelling.
- [ ] Keyboard-only run works; the page has no horizontal scroll at 360, 768 and
      1280 px; tap targets are >= 40 px below `sm`.
- [ ] No new dependency; no change to `lib/simulation/` behavior or versions.
- [ ] Gates pass: `npm run verify`, and `npm run test:e2e` for the new e2e file.

## Test plan

Vitest (jsdom, Testing Library, real `messages/en.json` and `uk.json`):

- `lib/simulation/scale.ts`: linear and log mapping, round trip, snapping, clamping.
- `ParameterControl` and the section list rendered from a test registry (unknown
  control kind fails; added parameter appears); mode filtering; planned sections
  have no controls.
- Workbench: run result equals the direct engine call; invalid input blocks the
  run and keeps the old result; stale notice appears and clears; reset keeps the
  result; infeasible rendering; template matching and "Custom".
- Age diagram sums; key parity for the new keys (existing test).

Playwright (`e2e/simulation.spec.ts`, no database needed for the page itself):
visitor opens the page from the nav in English and Ukrainian, runs the defaults,
sees the numbers, edits a value and sees the stale notice with the old result,
resets, runs the reference template and sees 9.7 and 44.3 years, triggers the
infeasible case, switches mode and expands a planned section, runs by keyboard
only, and checks no horizontal scroll at 360, 768 and 1280 px.
