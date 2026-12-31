# Simulation engine and parameter registry (v0.1)

The Simulation page is a research tool for the "GS" concept: under what
conditions can the period of necessary work be shortened while human needs are
met. This folder documents the calculation core built in
spec 0023 (`specs/`). It has
no UI and no database; the page (0024, see "User interface"), saving (0025)
and comparison (0026) come in later specs.

**This model does not prove that GS is realizable.** All values are scenario
assumptions, not statistics of any real country. A short period only says that
the arithmetic of this simplified model closes.

## Architecture

```
UI (spec 0024)  ->  engine  ->  modules
renders controls    runSimulation()    workforce-balance (v0.1)
from the registry   resolveInput()     (more modules later)
```

All code is in `lib/simulation/`: pure TypeScript, no React, no Prisma, no
`next/*`, no clock, no randomness, no network. A test scans the sources and
fails if that changes.

| File                           | Role                                                        |
| ------------------------------ | ----------------------------------------------------------- |
| `version.ts`                   | `MODEL_VERSION`, `REGISTRY_VERSION`                         |
| `types.ts`                     | Shared types                                                |
| `registry.ts`                  | The 11 sections and all parameters; translation-key helpers |
| `validation.ts`                | `resolveInput(partial)`: defaults + typed errors            |
| `units.ts`                     | The one percent-to-fraction conversion                      |
| `population.ts`                | Age-group counts that sum exactly to the total              |
| `rating.ts`                    | Rating bands for the period of necessary work               |
| `modules/workforce-balance.ts` | The only calculation module in v0.1                         |
| `engine.ts`                    | `runSimulation(input)`: combines modules into one result    |

Flow: the caller (page or server action) calls `resolveInput(partial)`. If it
returns `ok`, the complete input goes to `runSimulation`. The result is plain
JSON without timestamps; whoever stores it adds the date. Every result carries
`modelVersion` and `registryVersion`, so a saved run can be reproduced.

How this stage maps to the later stages of the project: the Information and
Discussion stages are the MVP; Research and Modelling are served by this
engine. Each future module (resources, sectors, demography, transition,
monetary system, sensitivity analysis) is a new file in `modules/` plus
registry entries, without changing the UI contract.

## Formulas

Symbols: `N` population, `L` life expectancy, `s` working start age, `f`
required FTE share, `a` availability, `E` vocational education years.
Percentages are stored as 0 to 100 and converted to fractions once, in
`units.ts`; formulas use fractions, people and years only.

| Quantity                 | Formula                                              |
| ------------------------ | ---------------------------------------------------- |
| Annual cohort            | `B = N / L` (stable-population simplification)       |
| Required workforce, FTE  | `W = N * f`                                          |
| People required          | `W / a` (FTE and head-count are separate fields)     |
| Period of necessary work | `T = E + W / (B * a)`                                |
| Working-period end age   | `s + T`                                              |
| Work-free period         | `L - s - T`                                          |
| Free-life share          | `(L - s - T) / L`                                    |
| Reference threshold      | `upper_working_age_reference - s` (49 for 65 and 16) |

Worked example: `N = 1 000 000`, `L = 70`, `s = 16`, `f = 10 %`, `a = 85 %`,
`E = 1.5`.

- `B = 1 000 000 / 70 = 14 285.7` people per year
- `W = 1 000 000 * 0.10 = 100 000` FTE
- `W / a = 100 000 / 0.85 = 117 647` people
- `T = 1.5 + 100 000 / (14 285.7 * 0.85) = 1.5 + 8.235 = 9.735` years
- end age `16 + 9.735 = 25.735`; work-free period `70 - 16 - 9.735 = 44.265`
  years, which is 63.2 % of life

### Infeasible, not clamped

If `T > L - s` (the work does not fit into a life), or `a = 0`, or `N = 0`
(division by zero), the result has `status: "infeasible"`. Nothing is capped to
the 49-year threshold and nothing is shown as achievable: `endAge`, `workFree`
and `freeLifeShare` are `null`, `lifeCycle` is empty, the rating is `critical`,
and the matching warning is set. `T` itself is reported uncapped when it can be
computed (and `null` when it cannot).

`status: "ok"` only means the arithmetic is feasible. The result always has
`successClaim: false` and the `simplified_model` warning.

### Rating bands

One function (`rating.ts`) on `T` in years, with half-open boundaries and the
threshold from the two age parameters:

| Band             | Condition             |
| ---------------- | --------------------- |
| `critical`       | `T > threshold`       |
| `long`           | `40 < T <= threshold` |
| `initial`        | `30 < T <= 40`        |
| `intermediate`   | `20 < T <= 30`        |
| `high_potential` | `10 < T <= 20`        |
| `target_gs`      | `5 <= T <= 10`        |
| `beyond_target`  | `T < 5`               |

Bands are checked top-down, so when the threshold is 40 or less the `long` band
is empty (and lower bands are cut at the threshold).

## Parameters (v0.1)

All are `assumption` / `uncalibrated`: the owner's example values, not real
statistics.

| Id                                  | Unit            | Default    | Range                       | Step | Level    |
| ----------------------------------- | --------------- | ---------- | --------------------------- | ---- | -------- |
| `demography.population_total`       | people          | 10 000 000 | 1 000 - 1 000 000 000 (log) | 1    | basic    |
| `demography.life_expectancy`        | years           | 70         | 50 - 100                    | 1    | basic    |
| `demography.working_start_age`      | years           | 16         | 16 - 25                     | 1    | basic    |
| `demography.children_share`         | %               | 20         | 0 - 50                      | 1    | advanced |
| `demography.elderly_share`          | %               | 15         | 0 - 50                      | 1    | advanced |
| `labor.required_fte_share`          | % of population | 10         | 0.1 - 100                   | 0.1  | basic    |
| `labor.availability`                | %               | 85         | 0 - 100                     | 1    | basic    |
| `labor.vocational_education_years`  | years           | 1.5        | 0 - 5                       | 0.1  | basic    |
| `labor.target_period_years`         | years           | 10         | 5 - 49                      | 1    | basic    |
| `labor.upper_working_age_reference` | years           | 65         | 50 - 80                     | 1    | advanced |

`children_share` and `elderly_share` are informational in this version: they
split the population into age groups (children, working age as the remainder,
65+ with counts that sum exactly to the total) but do not change `T`.

`labor.required_fte_share` is a **direct input** in v0.1. In the later "sector
workforce" spec it becomes a value computed from needs and productivity.

Validation (`resolveInput`) reports `unknown_parameter`, `not_a_number` (also
for `NaN` and `Infinity`), `below_min`, `above_max`, `off_step` and `conflict`,
each with the offending ids. Cross-field rules: `children_share +
elderly_share <= 100`, `working_start_age < life_expectancy`,
`upper_working_age_reference > working_start_age`. With the v0.1 ranges these
rules cannot be broken without also breaking a range, so they are a guard for
future range changes.

## Assumptions and limitations

Assumptions (`simulation.assumptions.*`): every value is a scenario assumption;
the population is stable; the required FTE share is an input; vocational
education counts as part of the period of necessary work.

Limitations (`simulation.limitations.*`): no sectors, no resources, no finances,
no mortality before the end of life expectancy, no transition investment, and
no proof of feasibility.

Results the task asks for but this version cannot compute are listed in
`unavailable` with a reason code (sector workforce, resource shortages, minimum
population, minimum workforce, initial infrastructure, sustainability
indicators, ranking of limiting factors). They are never replaced by a made-up
number.

## Versioning

`MODEL_VERSION` and `REGISTRY_VERSION` live in `version.ts`. Any change to a
formula, a default or a range bumps them, and the regression fixture
`tests/simulation/fixtures/regression.json` is regenerated and a regression
case added in the same PR. The fixture test fails if results change without
the fixture changing.

## How to add a parameter

1. Add an entry to `DEFINITIONS` in `lib/simulation/registry.ts`, in display
   order, in a section that is `active`. Fill every field. A control that
   changes nothing must not exist: either a module reads it (`affects`), or it
   is deliberately informational (`affects: []`).
2. Add `simulation.params.<id with dots as underscores>.name` and
   `.description` (and a unit under `simulation.units` if new) to
   `messages/uk.json` and `messages/en.json`. Descriptions are plain language
   and say the value is a scenario assumption.
3. Add any cross-field rule to `CONFLICTS` in `validation.ts`.
4. Bump `REGISTRY_VERSION`, update the table above, add a regression case.

## How to add a module

1. Create `lib/simulation/modules/<name>.ts`: a pure function in people, years
   and fractions, with its formulas in the doc comment. Handle division by zero
   by reporting an infeasible state, never `NaN` or `Infinity`.
2. Register its id in `ModuleId` (`types.ts`), add a parameter section as
   `active` in `registry.ts` (flip it from `planned`) and its parameters.
3. Call it from `runSimulation` in `engine.ts` and extend the result; remove
   the matching entry from `unavailable` and from the limitations.
4. Add translation keys, tests under `tests/simulation/`, a regression case,
   bump `MODEL_VERSION` and `REGISTRY_VERSION`, and document the formulas here.

## User interface

The public page is `app/[locale]/simulation/page.tsx` (spec 0024). Anyone can
use it without logging in: `components/simulation/simulation-workbench.tsx`
holds the state and calls `resolveInput` and `runSimulation` in the browser
(both are pure). Unsaved values are lost on reload. Since spec 0025 the page is
dynamic (it reads the session and the database) so that logged-in users can
save scenarios, see "Saved scenarios" below. Comparison comes in a later spec.

How the page is built from the registry:

- Sections come from `SECTIONS` in registry order. `active` ones list their
  parameters; `planned` ones show a "Planned" badge and their description, with
  no controls and no numbers.
- Every parameter is rendered by one generic `ParameterControl` (`slider` =
  range input plus number input kept in sync; `number` = number input, with a
  log slider when `scale: "log"`). The slider/value mapping is the pure helper
  `lib/simulation/scale.ts`. Other control kinds throw until a parameter needs
  them.
- Modes (Basic / Advanced / Research) filter by `level`. A parameter hidden by
  the mode keeps its value and is still used by the run. Research mode also
  shows the id, source type, calibration status and affected modules.
- Templates (`lib/simulation/templates.ts`) are plain editable value sets. They
  only fill the form; the template id never reaches the engine. When the values
  match no template the select shows "Custom".
- The result is never cleared by editing. When the values differ from the
  input the shown result was computed from, a "run again" notice is shown.
  "Reset settings" restores the defaults and keeps the shown result.

How a new parameter shows up: add it to the registry and add its
`simulation.params.*` messages in both locales (the steps in "How to add a
parameter"). It appears in its section, in the right mode, with its range,
unit, validation errors and research details, with no UI code change.

Intentionally not shown yet: sector, resource, demography, transition and
monetary views, the dynamics-over-decades chart, sensitivity analysis,
recommendations, and the other scenario templates from the task (they need
parameters that do not exist). Unavailable results are listed with a reason and
no numbers. In Research mode the full assumptions list is expanded, but it
only exists after the first run because it is part of the engine result.

## Saved scenarios (spec 0025)

Members, experts and administrators can keep scenarios; visitors see a prompt to
log in and nothing else changes for them.

**What is stored.** One `SimulationScenario` row per scenario: owner, name
(1 to 120 characters, trimmed, duplicates allowed), the complete resolved
`input` (registry parameter ids only), the engine `result` for it,
`modelVersion`, `registryVersion`, `datasetVersion` (`DATASET_VERSION`,
`"none"` while the model uses no datasets), `computedAt`, and the sharing state.
A user may keep at most 100 scenarios. The server computes everything: a
client-supplied result, version or date is never read. The `input` and
`result` columns hold the value as a JSON **string** (see
`encodeJson` in `lib/simulation-scenarios.ts`), not a nested object, because
Prisma's query engine parses JSON numbers with less than full double precision
and a nested object would not come back identical to the engine's output.

**Reproducibility rule.** A scenario is reproducible from its input plus the
model, registry and dataset versions. A stored result is **never recomputed
silently**: loading shows the stored result as it was, and duplicating copies the
original calculation. Recomputation (the Run button, or Update) always uses the
**current** model. When a loaded result's model version differs from the current
one, the page says so and keeps the stored result until the user runs again.
Whoever changes the model bumps `MODEL_VERSION` / `REGISTRY_VERSION` (see "How to
add a parameter"), which is what makes old scenarios identifiable.

**Sharing.** A scenario is private by default. Turning sharing on creates an
unguessable token (24 random bytes, base64url) and the link
`/<locale>/simulation/shared/<token>`: a public, read-only page with the name,
the author's display name (never email or id), the saved date, the three
versions, the input values and the stored result, marked `noindex`. "Open in
simulator" (`/simulation?shared=<token>`) loads those values into the editable
workbench for anyone; it never saves to the owner's scenario. Turning sharing
off deletes the token, so the link 404s, and a later re-share gets a new token.
An unknown, unshared or revoked token is a plain 404.

**Export.** Logged-in users get "Export JSON" and "Export CSV" once a result is
on screen. Both are built in the browser by the pure functions in
`lib/simulation/export.ts` for the **displayed run** (not necessarily a saved
one). JSON has the keys `name`, `modelVersion`, `registryVersion`,
`datasetVersion`, `input` (registry order) and `result`. CSV has the header
`section,id,value` with `meta` rows (name and the three versions), one `input`
row per parameter id and the headline `result` rows (status, rating, necessary
work, end age, work-free years, free life share, FTE, people required, annual
cohort), all with stable English ids. A scenario name that starts with `=`, `+`,
`-`, `@`, a tab or a carriage return is prefixed with `'` so a spreadsheet does
not run it as a formula. The file name is a slug of the scenario name, or
`simulation`.

Not part of this spec: publishing to a gallery, discussions about scenarios,
forks between users and scenario comparison.

## One combined effect

Automation, AI, labor productivity and industrialization are not independent
multipliers. When they arrive they must be modeled as **one combined effect**
(a single productivity parameter or module), otherwise the same gain is counted
twice.
