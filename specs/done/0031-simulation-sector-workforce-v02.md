# 0031 — Sector workforce model (v0.2)

**Status:** Done (merged in #33)
**Depends on:** 0023, 0024, 0025, 0026, 0029, 0030

## Context / why

Stage 2 of the task: derive the required workforce **from a country's real sector
structure** instead of typing one percentage. Decision recorded by the owner
(variant 1): take the reference country's employment per working-age person by
sector from ILOSTAT (0029, 0030), scale it to the scenario's population, and let
the user change the result only through **two explicit, editable relative
factors** (needs and productivity). `labor.required_fte_share` stays as an
optional manual mode so v0.1 results and the owner's worked example remain
reproducible. This is a **reference-based estimate** ("how many people work in
each sector today in that country"), **not a forecast of needs** and not a
minimum workforce; the page must say so.

## Scope

1. **Versions.** `MODEL_VERSION` becomes `0.2.0` and `REGISTRY_VERSION` `2`; the
   regression fixtures are updated in the same PR. The result carries the dataset
   versions it used (empty in manual mode) and `DATASET_VERSION`
   handling for saved scenarios becomes "`none` when no dataset was used,
   otherwise the used dataset ids and versions joined" (derived from the result,
   not a constant).
2. **Registry extensions (generic, no per-parameter UI code).**
   - A parameter can be a **choice** (`control: "segmented"` or `"select"`) whose
     value is an **option id string**; numeric parameters stay numbers. The
     simulation input value type becomes `number | string`; validation rejects a
     wrong type or an unknown option (`invalid_option`) and keeps all existing
     codes. Option labels are translation keys.
   - A parameter can declare `dependsOn: { id, equals }`: it is shown and used
     only when the other parameter has that value; otherwise it is hidden/disabled
     with a one-line explanation and does not affect the result.
   - All existing UI pieces that assume numbers (workbench state, templates,
     stored scenarios and their validation, export JSON/CSV, comparison table,
     shared view) are updated to carry strings correctly.
3. **New parameters** (all `assumption` unless stated; names, descriptions and
   options via translation keys):

   | id                                              | section    | kind                                             | default                 | notes                                                                                                                                                                  |
   | ----------------------------------------------- | ---------- | ------------------------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `labor.fte_source`                              | labor      | choice `auto` / `manual`                         | `auto`                  | basic                                                                                                                                                                  |
   | `labor.required_fte_share`                      | labor      | number (existing)                                | 10                      | `dependsOn` source = `manual`                                                                                                                                          |
   | `economy.reference_country`                     | economy    | choice (ISO alpha-3 from `referenceCountries()`) | `UKR`                   | `dependsOn` source = `auto`; source `official` (ILOSTAT) for the country data, the choice itself is an assumption                                                      |
   | `needs.relative_to_reference`                   | needs      | number (ratio)                                   | 1.0 (0.25-2, step 0.05) | `dependsOn` auto; "needs per person relative to the reference country"                                                                                                 |
   | `production.productivity_relative_to_reference` | production | number (ratio)                                   | 1.0 (0.5-10, step 0.05) | `dependsOn` auto; **one combined factor** for productivity, automation and AI so their effects are never counted twice (documented; later specs feed this same factor) |

   The `needs`, `production` and `economy` sections become `active`; the others
   stay `planned`. `UKR` is the default only because it is in both snapshots
   (reference year 2021, before 2022; stated in the docs and the UI note).

4. **Sector module** `lib/simulation/modules/sector-workforce.ts` (pure). In
   `auto` mode, for the chosen reference country with sector employment `E_s`,
   reported total employment `E_tot` and employment rate `r` (0030):
   - sector intensity per working-age person: `i_s = r * (E_s / E_tot)`;
   - scenario working-age population: `P = N * (1 - children_share)` (people
     aged 16+ by the model's own definition; the one-year difference to the
     dataset's 15+ is a documented approximation);
   - required FTE per sector: `W_s = P * i_s * needs / productivity`;
   - `W = sum of W_s` over sectors with reference data; the effective required
     share `f = W / N` then feeds the **unchanged** v0.1 workforce-balance formula
     (`T = E + W / (B * a)` etc.). `ecology` has no reference data: its row is
     `null` ("no reference data"), it is excluded from `W`, and a warning says the
     total omits it. The part of employment the dataset leaves `unallocated` is
     not assigned to any sector (warning with its share).
   - Persons employed are treated as FTE (hours are not in the data): documented
     limitation and a warning.
   - **Shortage against the target period** per sector: capacity in FTE at the
     target period `T*` is `B * a * (T* - E)`; total shortage `max(0, W -
capacity)`, distributed over sectors in proportion to `W_s` (a simplification,
     labeled as such). Shown as "gap to the target period", never as a forecast.
   - `manual` mode: exactly the v0.1 behavior (same numbers for the same inputs);
     the sector module is not run.
5. **Engine result** gets `workforce.bySector` (id, `requiredFte | null`, share of
   total, shortage `| null`) and `reference` (country, both reference years, the
   dataset ids/versions, attribution text) in `auto` mode, both `null` in `manual`
   mode. The `sector_workforce` entry leaves `unavailable` in `auto` mode;
   `minimum_workforce` and the others stay unavailable. New assumptions,
   limitations and warnings (all translation keys): reference-based not forecast,
   persons treated as FTE, `ecology` omitted, unallocated omitted, pre-2022
   reference year when applicable, productivity factor is the single combined
   factor, shortage allocation is proportional.
6. **Compatibility.** A pure `upgradeInput(input, fromModelVersion)` in
   `lib/simulation/`: stored inputs from model `0.1.x` get
   `labor.fte_source = "manual"` (and defaults for the new parameters) so they
   mean what they meant. It is applied wherever a stored input is turned into
   form values (load, open shared scenario in the simulator, comparison rows,
   shared view). Stored results are never recomputed silently (0025 rule); the
   existing model-version notice also appears when dataset versions differ.
   Template `reference_example` sets `labor.fte_source = "manual"` so it still
   gives 9.7 and 44.3 years; `default_country` uses the new defaults.
7. **UI.** Choice controls render from the registry (segmented control for the
   two-option source, searchable-free native `select` for countries with names
   localized through `Intl.DisplayNames` and an ISO alpha-3 to alpha-2 table in
   code, fallback to the dataset's English name; the table covers every
   reference country, tested). Conditional parameters hide with their note. The
   results panel adds a **"Workforce by sector"** block: 13 rows (sector name,
   FTE, share bar, gap to target), `ecology` as "no reference data" (not 0), the
   total FTE and head-count as separate values, the reference line (country, years,
   dataset versions), the ILOSTAT attribution, and the "reference-based estimate,
   not a forecast" statement visible without expanding. Comparison and export
   include the new parameters and, in `auto` mode, the sector rows.
8. **Docs**: the model section (formulas above, factors, shortage definition, what
   `auto` does and does not mean), the compatibility rule and the single combined
   productivity factor rule.
9. `specs/README.md`: add this spec to the table.

## Non-goals

- Physical need units (kWh, m2, pupils), OECD input-output / Leontief, sector
  productivity from data, hours worked or FTE conversion, trade or imports.
- Detailed demography, resources, transition, monetary system, recommendations,
  sensitivity analysis, minimum population or minimum workforce.
- Separate automation or AI parameters (they come later and feed the single
  combined productivity factor).
- Recomputing or migrating stored scenarios in the database; any migration.
- Presenting the sector numbers as "needed workforce"; labels say "reference-based
  estimate".

## Data model changes

None (stored JSON simply carries string values and the new keys; no migration).

## User-facing behavior

By default the page now derives the required workforce from a reference
country's real sector structure: the user picks the country and optionally
changes two relative factors, runs, and sees the period of necessary work and a
sector breakdown with the data source, years and caveats. Choosing "manual"
brings back the single percentage. Old saved scenarios open exactly as before.

## i18n

New `simulation.page.*` / `simulation.params.*` keys for the five parameters,
choice options, dependency notes, new warnings/assumptions/limitations, the
sector block, the reference line and attribution, in both locales (American
English); existing `simulation.sectors.*` reused.

## Acceptance criteria

- [ ] `MODEL_VERSION` is `0.2.0`, `REGISTRY_VERSION` `2`; fixtures updated; results
      carry dataset versions; manual mode results equal the v0.1 values for the
      same inputs (regression test over the old fixtures).
- [ ] Choice parameters validate (wrong type, unknown option rejected); numeric
      validation unchanged; `dependsOn` parameters are hidden and ignored when
      their condition is false.
- [ ] Auto mode: `W_s`, `W`, `f` and the balance match hand-computed values for a
      test country (to tolerance); `ecology` is `null` and excluded; unallocated
      is not assigned; warnings are present.
- [ ] Doubling `needs` doubles each `W_s`; doubling `productivity` halves them;
      identical inputs give byte-identical JSON; no `Date`/randomness.
- [ ] Shortage allocation: sums to the total shortage, zero when capacity covers
      demand, proportional to `W_s`.
- [ ] `upgradeInput` makes a 0.1.x stored input open with `manual` and identical
      numbers; load, shared "open in simulator", comparison and shared view all
      use it; stored results are not recomputed.
- [ ] Template `reference_example` still yields 9.7 / 44.3 years; scenario with a
      string value saves, loads, exports (JSON, CSV) and compares correctly.
- [ ] Results show the sector block with `ecology` as "no reference data", FTE and
      head-count separate, attribution and the "not a forecast" statement; the
      stale/infeasible behavior from 0024 still works.
- [ ] Country names localize in uk and en; every reference country has an alpha-2
      mapping (test); both locales have every key; American English.
- [ ] No new dependency, no migration; 0023 purity test passes; no horizontal scroll
      at 360, 768, 1280 px; keyboard-only flow for the new controls.
- [ ] Gates pass: `npm run verify`, `npm run test:e2e` for the updated/new e2e.

## Test plan

Vitest: sector module (hand-computed case, factor scaling, null sector,
shortage), validation of choices and `dependsOn`, `upgradeInput`, engine
regression fixtures (manual equals v0.1, auto cases), scenario action tests with
string values and version/dataset notice, export and comparison with strings,
alpha-2 table coverage, component tests for the new controls and the sector block.

Playwright (`e2e/simulation-sectors.spec.ts`): default run shows the sector block
and reference line; switching to manual hides country and factors and gives the
v0.1 numbers; change country and a factor and see the result change; save, reload
and load an `auto` scenario; open an old-style (v0.1) scenario via the seeded
database row and see manual mode with unchanged numbers; export JSON contains the
new parameters and dataset versions; uk locale shows localized country names;
phone width has no horizontal scroll.
