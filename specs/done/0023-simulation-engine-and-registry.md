# 0023 — Simulation engine and parameter registry (v0.1)

**Status:** Done (merged in #25)
**Depends on:** 0004

## Context / why

The site gets a new **Simulation** page (research tool for the "GS" concept: under
what conditions can the period of necessary work be shortened while human needs
are met). Source requirements: owner's Task4 document (technical task, sections
5–8 and 11). The work is split into several specs, one PR each:

| Spec            | What                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0023** (this) | Engine + parameter registry + docs, no UI, no database                                                                                                         |
| 0024            | Simulation page UI (nav item, two columns, modes, sections, results, life-cycle chart, templates)                                                              |
| 0025            | Saving scenarios (Prisma model, server validation, load/duplicate/share link/export)                                                                           |
| 0026            | Scenario comparison                                                                                                                                            |
| later           | Sector workforce, resource balances, demography, transition, monetary system, sensitivity/recommendations, research platform (new specs, written when started) |

This spec builds the part everything else stands on: a **pure, deterministic
calculation core** and a **central registry of parameters**, so the UI (0024)
renders controls from the registry instead of hard-coding each slider, and later
modules can be added without reworking either.

## Scope

All new code lives in `lib/simulation/` (pure TypeScript, **no React, no Prisma,
no `Date`, no `Math.random`, no network**) plus docs and messages.

1. **Types and constants** (`types.ts`, `version.ts`):
   `MODEL_VERSION = "0.1.0"`, `REGISTRY_VERSION = "1"`. A result always carries
   both, so a saved run can be reproduced later (spec 0025).
2. **Parameter registry** (`registry.ts`). One entry per parameter with:
   `id` (unique, dotted, e.g. `demography.life_expectancy`), `section`, `control`
   (`slider` | `number`; the type also allows `radio`, `select`, `checkbox`,
   `segmented` for later specs), `scale` (`linear` | `log`), `unit`, `default`,
   `min`, `max`, `step`, `level` (`basic` | `advanced` | `research`),
   `sourceType` (`assumption` | `official` | `user`), `calibrationStatus`
   (`uncalibrated` | `calibrated`), `affects` (module ids; empty = informational
   only in this model version), `active`. **No user-facing text in the registry.**
   Names, descriptions and help are translation keys derived by convention:
   `simulation.params.<id with dots as underscores>.name|description`.
   Order in the registry is the display order.
   The registry also lists the **11 configuration sections** from the task
   (population/demography, natural resources, needs and standard of living,
   resource distribution, production/technology/automation, economic structure,
   labor and vocational education, governance, climate/environment, monetary
   system, initial infrastructure/transition), each with
   `status: "active" | "planned"`. Only sections whose calculation exists are
   `active`; the rest are `planned` and have **no parameters yet**. A control
   that changes nothing must not exist (no fake sliders for automation, AI,
   resources, etc. until a module uses them).
3. **v0.1 parameters** (all `assumption` / `uncalibrated`; the owner's example
   values from Task4, not statistics of any real country):

   | id                                  | unit            | default    | range                       | step | level                   |
   | ----------------------------------- | --------------- | ---------- | --------------------------- | ---- | ----------------------- |
   | `demography.population_total`       | people          | 10 000 000 | 1 000 – 1 000 000 000 (log) | 1    | basic                   |
   | `demography.life_expectancy`        | years           | 70         | 50 – 100                    | 1    | basic                   |
   | `demography.working_start_age`      | years           | 16         | 16 – 25                     | 1    | basic                   |
   | `demography.children_share`         | %               | 20         | 0 – 50                      | 1    | advanced, informational |
   | `demography.elderly_share`          | %               | 15         | 0 – 50                      | 1    | advanced, informational |
   | `labor.required_fte_share`          | % of population | 10         | 0.1 – 100                   | 0.1  | basic                   |
   | `labor.availability`                | %               | 85         | 0 – 100                     | 1    | basic                   |
   | `labor.vocational_education_years`  | years           | 1.5        | 0 – 5                       | 0.1  | basic                   |
   | `labor.target_period_years`         | years           | 10         | 5 – 49                      | 1    | basic                   |
   | `labor.upper_working_age_reference` | years           | 65         | 50 – 80                     | 1    | advanced                |

   `labor.required_fte_share` is a **direct input** in v0.1 (required workforce
   as FTE share of the population). In spec "sector workforce" it becomes a
   computed value derived from needs and productivity; this is stated in the
   docs and in the result's limitations.

4. **Validation** (`validation.ts`): `resolveInput(partial)` fills missing ids
   with registry defaults (and reports which were defaulted) and validates:
   unknown id, non-number / `NaN` / `Infinity`, out of range, not on the step
   (tolerance for floating point), and **cross-field conflicts**:
   `children_share + elderly_share ≤ 100` (working-age share is the remainder, so
   the three always sum to exactly 100 %), `working_start_age < life_expectancy`,
   `upper_working_age_reference > working_start_age`. It returns a typed list of
   errors with stable codes (`unknown_parameter`, `not_a_number`, `below_min`,
   `above_max`, `off_step`, `conflict`) and the offending ids; no exception for
   bad user input. This function is what the server will call in 0025.
5. **Workforce-balance module** (`modules/workforce-balance.ts`), the only
   calculation module in v0.1, with formulas written in the module doc comment
   and in `docs/simulation/README.md`. Let `N` = population, `L` = life
   expectancy, `s` = working start age, `f` = required FTE share, `a` =
   availability, `E` = vocational education years.
   - Stable-population simplification: annual cohort `B = N / L`.
   - Required workforce in FTE: `W = N · f`.
   - People needed to supply that FTE: `W / a` (FTE and head-count are separate
     fields in the result).
   - Period of necessary work: `T = E + W / (B · a)`.
   - Working-period end age: `s + T`. Work-free period: `L − s − T`. Free-life
     share after the working period: `(L − s − T) / L`.
   - Reference threshold: `labor.upper_working_age_reference − s` (49 with the
     defaults 65 and 16); it is recomputed when either age changes.
6. **Engine** (`engine.ts`): `runSimulation(input)` takes a complete valid input
   (call `resolveInput` first) and returns a result object (JSON-serializable,
   **no timestamps**; the date is added by the caller when storing):
   - `modelVersion`, `registryVersion`, `status` (`ok` | `infeasible`);
   - `population`: counts for children / working-age / 65+ derived from the
     shares and **summing exactly to the total** (largest-remainder rounding);
   - `workforce`: `requiredFte`, `peopleRequired`, `annualCohort`;
   - `periods`: `necessaryWork` (T), `endAge`, `workFree`, `freeLifeShare`, and
     a `lifeCycle` array of segments `childhood | working | free` with
     `from`/`to` ages (fed to the chart in 0024);
   - `rating`: one band id (see below);
   - `warnings`: array of `{code, params}`: `exceeds_reference_period`,
     `target_not_met`, `infeasible_exceeds_lifespan`,
     `infeasible_no_available_workforce`, `uncalibrated_assumptions`,
     `simplified_model`;
   - `assumptions` and `limitations`: arrays of translation-key ids (e.g. stable
     population, FTE share is an input, no resources, no finances, no sectors,
     no mortality, no transition investment);
   - `unavailable`: array of `{id, reasonCode}` for results the task lists but
     this model version cannot compute (sector workforce, resource shortages,
     minimum population/workforce, initial infrastructure, sustainability
     indicators, limiting-factor ranking). **Never a made-up number.**
   - **Infeasible, not clamped:** if `T > L − s` (the work does not fit in a
     life) or `a = 0` or `N = 0`/`B = 0` (division by zero), `status` is
     `infeasible`, the impossible numbers are not capped to 49 or shown as
     achievable, `workFree`/`endAge` are `null`, and the matching warning is
     set. Reaching a short period never means "success" by itself: `status: ok`
     only says the arithmetic is feasible; the result carries
     `successClaim: false` plus the `simplified_model` warning, and the docs
     state the model does not prove GS is realizable.
   - **Rating bands** (`rating.ts`), one function with unambiguous half-open
     boundaries on `T` (years): `critical` T > threshold; `long` 40 < T ≤
     threshold; `initial` 30 < T ≤ 40; `intermediate` 20 < T ≤ 30;
     `high_potential` 10 < T ≤ 20; `target_gs` 5 ≤ T ≤ 10; `beyond_target`
     T < 5. (If the threshold is ≤ 40 the `long` band is empty; keep the rule
     simple and tested.)
   - Percent parameters are stored as 0–100 and converted once, in one helper
     (`units.ts`); formulas use fractions and `people`/`years` only.
7. **Translations:** keys for every section, parameter (name + description),
   unit label, warning, assumption, limitation, unavailable-reason and rating
   band, in `messages/uk.json` and `messages/en.json` under `simulation.*`.
   Terminology (use exactly): Ukrainian «Період вимушеної праці», «Виробничий
   період», «Період, вільний від праці», «Симуляція»; English **American**
   spelling: "Period of necessary work", "Working period", "Work-free period",
   "Simulation", "labor productivity", "standard of living". Descriptions are plain
   language and say each value is a scenario assumption, not statistics.
8. **Documentation** `docs/simulation/README.md` (new folder): architecture
   (UI → engine → modules, how this stage maps to the later stages), the formulas
   above with a worked example, parameter table, assumptions, limitations,
   model/registry versioning rule (any change to a formula, default or range
   bumps `MODEL_VERSION`/`REGISTRY_VERSION` and adds a regression case), how to
   add a parameter and how to add a module (steps and file locations), and
   a note that automation, AI, productivity and industrialization must be
   modeled as **one combined effect** when they arrive, to avoid double counting.
9. `specs/README.md`: add this spec to the table.

## Non-goals

- Any page, route, nav item, React component or chart (0024).
- Database tables, scenario saving, sharing, export (0025), comparison (0026).
- Sector workforce, human-needs calculation, resource balances, demographics
  beyond the stable-population simplification, transition, monetary system,
  sensitivity analysis and recommendations, reverse simulation, real datasets.
- Parameters for automation, AI, productivity, resources, etc. (no module uses
  them yet).
- A user-defined acceptable-period limit (the 49-year reference and the target
  are enough for v0.1; a limit parameter comes with recommendations).
- A new Prisma role for researchers (researchers map to `EXPERT` later).

## Data model changes

None.

## User-facing behavior

None yet (library and docs only). Users see nothing new until 0024.

## i18n

New `simulation.*` keys (sections, params, units, warnings, assumptions,
limitations, unavailable reasons, rating bands) in both `uk.json` and `en.json`,
checked by the existing key-parity test.

## Acceptance criteria

- [ ] `lib/simulation/` contains no import of React, Prisma, `next/*`, and no use
      of `Date` or `Math.random` (enforced by a test that scans the sources).
- [ ] The registry has unique ids, every parameter has all fields from item 2,
      defaults lie inside range and on the step, and every section and parameter
      has translation keys in both locales (name, description; units too).
- [ ] The 11 sections exist; only those with a calculation are `active`; planned
      sections have no parameters.
- [ ] Reference case (N = 1 000 000, L = 70, s = 16, f = 10 %, a = 85 %, E = 1.5)
      gives `requiredFte = 100 000`, `annualCohort ≈ 14 286`, `T ≈ 9.7`,
      `workFree ≈ 44.3`.
- [ ] Table from Task4 section 5.4 is reproduced (N = 1 000 000, L = 70, E = 1.5,
      a = 85 %): feeding W = 576 785 / 467 500 / 346 071 / 224 642 / 103 214 /
      42 500 gives T ≈ 49 / 40 / 30 / 20 / 10 / 5 (±0.01).
- [ ] Identical input and versions give a byte-identical JSON result (run twice
      and compare).
- [ ] `resolveInput` reports each error code for: unknown id, `NaN`, `Infinity`,
      string value, below min, above max, off step, and all three cross-field
      conflicts; missing ids are defaulted and listed.
- [ ] Population counts always sum exactly to the total; children + working-age +
      65+ shares sum to 100 % for a range of inputs, including extremes.
- [ ] Edge cases: `a = 0`, `N` at minimum and maximum, `L − s` tiny, `f` at 0.1
      and 100 %, `E = 0`; none throws, divides by zero, or returns `NaN`/
      `Infinity`; an impossible period yields `status: "infeasible"`, no clamped
      49, no free period.
- [ ] A short period with a failed constraint is not reported as success
      (`successClaim` is always `false`; the `simplified_model` warning is always
      present in v0.1).
- [ ] Rating bands cover every real `T ≥ 0` with exactly one band (property test
      over a grid including every boundary value) and the threshold follows the
      two age parameters.
- [ ] `unavailable` lists every task result the model cannot compute and the
      result never contains a made-up number for them.
- [ ] `docs/simulation/README.md` exists with the sections of item 8.
- [ ] Gates pass: `npm run verify`.

## Test plan

Vitest only (no UI, so no e2e), under `tests/simulation/`:

- `registry.test.ts`: uniqueness, completeness, defaults valid, key parity.
- `validation.test.ts`: every error code, defaults, cross-field conflicts.
- `workforce-balance.test.ts`: reference case, Task4 5.4 table, edge cases,
  unit consistency (percent vs fraction).
- `engine.test.ts`: determinism (JSON equality), population sums, infeasible
  results, warnings, `unavailable`, rating-band property test, purity scan of
  `lib/simulation/`.
- A **regression fixture** (`tests/simulation/fixtures/`) holding results for a
  few fixed inputs; a changed formula must change `MODEL_VERSION` and the fixture
  in the same PR.
