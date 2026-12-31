# Simulation engine and parameter registry (v0.1)

The Simulation page is a research tool for the "GS" concept: under what
conditions can the period of necessary work be shortened while human needs are
met. This folder documents the calculation core built in
spec 0023 (`specs/`). It has
no UI and no database; the page (0024, see "User interface"), saving (0025)
and comparison (0026) are built on top of it in later specs.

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

**When the database is unavailable (spec 0028).** The simulator runs in the
browser, so a failing scenario query only switches the saving features off. For
a logged-in viewer the "My scenarios" panel is replaced by a notice (export of
the displayed result stays); a `?shared=` link that cannot be read opens the
simulator with defaults and a notice (an unknown token is still silent). Every
scenario Server Action returns `{ ok: false, error: "unavailable" }` instead of
throwing and the form keeps its values. Only database errors
(`lib/database-error.ts`) are absorbed, and only the error name and code are
logged; other errors still propagate. `/simulation/shared/[token]` is
unchanged: a database failure there stays an error, never a 404.

Not part of spec 0025: publishing to a gallery, discussions about scenarios and
forks between users. Scenario comparison came with spec 0026 (next section).

## Scenario comparison (spec 0026)

Logged-in users can put 2 to 4 results side by side. Comparison only presents
results that already exist: it recalculates nothing, writes nothing and adds no
Server Action. Visitors see no compare controls.

**What can be compared.** Saved scenarios of the caller (a "Compare" checkbox
per row in "My scenarios") and, optionally, the result on screen ("Include the
current result", labeled "Current result"). The limit is 4 items in total,
`MAX_COMPARED_SCENARIOS` in `lib/simulation/compare.ts`; the UI blocks a 5th
selection with a message. Compare selected fetches the stored input and result
of each ticked scenario with the existing `loadScenario` action, which only
returns the caller's own; if any fetch fails ("not found" included) an error is
shown and no table, never a partial one. Shared-link scenarios and other users'
scenarios cannot be compared.

**The function.** `compareScenarios(items)` in `lib/simulation/compare.ts` is
pure (the purity scan of `lib/simulation/` covers it). Each item is
`{ key, label, input, result, modelVersion, registryVersion, datasetVersion }`.
It returns `{ ok: true, comparison }` or `{ ok: false, error }` with a typed
code (`too_few_items`, `too_many_items`, `duplicate_keys`); it does not throw.
The comparison holds:

- `parameters`: one row per registry parameter with `active: true`, in registry
  order, with every item's value and `differs` (not all equal);
- `results`: the headline rows in a fixed order (necessary-work period,
  work-free period, end age, free share of life, required FTE, people required,
  annual cohort, rating band);
- `deltas`: for each numeric result, the item's value minus the **baseline**
  value;
- `versionsDiffer` and each item's `warnings`.

**Baseline and signs.** The baseline is the first item: the first scenario the
user ticked (the current result, if included, is appended last). A delta is the
plain arithmetic difference, so a shorter period is negative and the view
always prints an explicit sign (`+`, `−`) or "no change". The free share of
life is a fraction, so its difference is shown in percentage points.

**`null` is not 0.** A value the model could not calculate stays `null` in the
rows and the deltas, and the view says "not calculable". A delta is `null` when
either side is `null`, so an infeasible baseline makes every delta `null`. For
an infeasible scenario the necessary-work period is also `null` (the engine
keeps the uncapped number internally, but the results panel never shows it, so
the comparison does not either). No life-cycle bar is drawn for it, only the
translated reason.

**No ranking.** There is no score, order, "best" or "winner" anywhere: no field
in the data and no wording in the view. The reader draws the conclusions, and the
"not proof of feasibility" statement of the results panel is repeated once under
the table.

**Versions.** If the items do not all share the same model, registry and dataset
version, a notice says the results may not be strictly comparable and a
"Versions" row lists each item's versions. Nothing is recalculated to hide the
difference.

**View.** A closable section under the results with a real `<table>` (columns =
items, rows grouped as Parameters and Results), a "Show only parameters that
differ" checkbox (on by default; differing rows carry the text "Differs"), the
difference to the baseline under each numeric result, the rating band and
warnings of each item, and one life-cycle bar per feasible item. The bars share
one age axis scaled to the longest life expectancy among the items, so they are
visually comparable. On a phone the table scrolls inside a keyboard-focusable,
named region; the page itself never scrolls sideways.

Not part of this spec: ranking or scoring, sensitivity analysis, saving or
exporting a comparison, comparison history, comparing shared-link scenarios.

## Datasets (specs 0029, 0030)

Coefficients that describe the real world (for example employment by economic
sector) come from **statistical datasets with a named source**, never from
numbers invented for the model. The dataset layer holds them; no calculation
reads a dataset yet (the sector workforce model is the next spec), so
`DATASET_VERSION` stays `"none"`, and `MODEL_VERSION` and `REGISTRY_VERSION` are
unchanged.

**Rule.** No coefficient enters the model without either a dataset source (id,
version, license, attribution) or an explicit **"scenario assumption"** label
shown to the user.

### How snapshots are made and versioned

A dataset is a static JSON **snapshot in the repository**, imported at build
time: `data/simulation/<dataset-id>/<version>.json` plus
`<version>.manifest.json`. Nothing is downloaded or queried at runtime and the
database is not involved. The version is the retrieval date (`YYYY-MM-DD`).

A released snapshot is **immutable**. A refresh writes a new version next to the
old one and never edits or overwrites it (the tool refuses to), so a saved
scenario can always be reproduced from the version it recorded. Code in
`lib/simulation/datasets/` (`getDataset(id, version?)`, default latest) stays
pure: no network, React, Prisma or clock (the purity test covers it).

The manifest records: `id`, `version`, `title`, `source` (name and publisher),
`sourceUrl` (the exact API request), `indicator` code, `retrievedOn`, `unit`,
the reference-year window and selection rule, the conservation tolerance,
`license` (name, URL, terms URL and the note on how it was checked),
`attribution`, `checksum` (SHA-256 of the data file), the countries left out
with a reason, and the known `limitations`.

### Refresh and verify

```bash
node scripts/simulation-datasets.mjs fetch ilostat-employment-by-sector
node scripts/simulation-datasets.mjs fetch ilostat-employment-to-population
node scripts/simulation-datasets.mjs verify
```

`fetch` downloads from ILOSTAT's documented public API (`rplumber.ilo.org`,
no key), validates and normalizes the data and writes a new dated snapshot and
manifest. Downloaded content is untrusted: only the expected columns, codes and
plain non-negative numbers are accepted (anything else aborts the run), it is
never evaluated or interpolated, the host is fixed, redirects and oversized
responses are refused, and files are written only inside `data/simulation/`.
After a refresh, review the diff, point `lib/simulation/datasets/datasets.ts` at
the new version and, once a model reads the data, bump `DATASET_VERSION`.

`verify` runs offline (and in the test suite) over **every** bundled dataset:
checksum, schema, finite non-negative values (ratios within 0-100), reference
year inside the window, no aggregates and, per dataset, the conservation check
and sector mapping (employment by sector, see below). It fails on the first
inconsistent country rather than correcting it. `fetch` refuses to overwrite an
existing version of either dataset.

### ilostat-employment-by-sector

ILOSTAT indicator `EMP_TEMP_SEX_ECO_NB_A` (employment by sex and economic
activity, annual, thousands of persons), total sexes, ISIC Rev. 4 sections A-U
plus X (not classified) and the reported total. One row per country (ISO 3166-1
alpha-3): the **latest valid reference year within the last 5 years of the
retrieval date**, where valid means the total is reported and the sections plus
X add up to it within the tolerance (the larger of 0.05 thousand and 0.1 % of
the total). Countries with no such year are not in the snapshot and are listed
with a reason in the manifest. Regions and income groups are excluded.

Values are **persons employed in thousands, as ILOSTAT reports them. They are not
full-time equivalents** and not hours worked. A section ILOSTAT does not report
for a country is `null` (never 0). Values ILOSTAT flags as unreliable are kept
and listed in the country's `unreliable` field.

**Provenance and license.** Source: ILOSTAT, International Labour Organization
(ILO). The ILO states that its databases and datasets published on or after
3 May 2023 are covered by the **Creative Commons Attribution 4.0 (CC BY 4.0)**
license (https://www.ilo.org/rights-and-permissions;
https://creativecommons.org/licenses/by/4.0/), which allows reproduction,
distribution and adaptation with credit to the ILO. Attribution (shown here and
wherever the data is displayed):

> Source: ILOSTAT, International Labour Organization (ILO), indicator
> EMP_TEMP_SEX_ECO_NB_A (Employment by sex and economic activity),
> https://ilostat.ilo.org/data/, licensed under CC BY 4.0. Retrieved on the
> snapshot's `retrievedOn` date and regrouped into model sectors by Win-Win
> Approach. Not endorsed by the ILO.

### ilostat-employment-to-population

ILOSTAT indicator `EMP_DWAP_SEX_AGE_RT_A` (employment-to-population ratio by sex
and age, annual, %), **total sexes (`SEX_T`), age band `AGE_YTHADULT_YGE15`**
(persons aged 15 and over). The ratio is **employed persons divided by the
population aged 15 and over**, a percentage. One row per country (ISO 3166-1
alpha-3, name): the **latest reference year with a value inside the same 5-year
window** as the employment-by-sector dataset, the ratio as a **percentage
(0-100)**, ILOSTAT's source id and observation flag (`B` break in series, `U`
unreliable, otherwise `null`). Regions and income groups are excluded; countries
with no value in the window (and ILO's non-ISO code `KOS`) are listed with a
reason in the manifest.

**Relation to employment by sector.** That dataset gives _numbers of persons_
(thousands) per sector but no population; this one gives the missing
denominator, the share of the population that is employed. The two are separate
snapshots, so a country's **reference years can differ** (`referenceCountries()`
returns both years per country) and the figures come from different series. The
ratio is a national average over all sectors, not a sector-level ratio. Like the
sector data it counts **persons employed, not full-time equivalents** and not
hours worked.

Helpers (`lib/simulation/datasets/employment-rate.ts`, pure, no model reads them
yet, so `DATASET_VERSION` stays `"none"`):

- `employmentRate(code)` returns `{ ok: true, fraction (0-1), year, source,
flag }` or the typed `{ ok: false, error: "no_data", code }`.
- `referenceCountries()` returns the countries present in **both** datasets,
  sorted by code, as `{ code, name, employmentYear, rateYear }`: the only
  countries the sector workforce model can use.

**Provenance and license.** Same basis as above: ILOSTAT, ILO, CC BY 4.0
(https://www.ilo.org/rights-and-permissions, checked again when this snapshot was
retrieved; the ILO states datasets published on or after 3 May 2023 are covered
and may be reproduced and redistributed with credit to the ILO). Attribution:

> Source: ILOSTAT, International Labour Organization (ILO), indicator
> EMP_DWAP_SEX_AGE_RT_A (Employment-to-population ratio by sex and age, %),
> https://ilostat.ilo.org/data/, licensed under CC BY 4.0. Retrieved on the
> snapshot's `retrievedOn` date and processed by Win-Win Approach. Not endorsed
> by the ILO.

### Sector mapping (ISIC Rev. 4 to model sectors)

The table lives in `lib/simulation/datasets/isic-mapping.json` (typed access in
`sectors.ts`); the dataset tool checks the same file.

| Sector              | ISIC Rev. 4 sections       |
| ------------------- | -------------------------- |
| `agriculture`       | A                          |
| `industry`          | B, C                       |
| `energy`            | D                          |
| `utilities`         | E (water, sewerage, waste) |
| `construction`      | F                          |
| `trade_services`    | G, I, K, L, M, N, S, T     |
| `transport`         | H                          |
| `it_communications` | J                          |
| `public_admin`      | O, U                       |
| `education_science` | P                          |
| `health_care`       | Q                          |
| `culture_sport`     | R                          |
| `ecology`           | none (no reference data)   |

Every section A-U belongs to exactly one sector (no gap, no double counting).
X (not classified) is kept as `unallocated` and never put in a sector. Sector
names are translation keys `simulation.sectors.<id>`.
`sectorEmployment(country)` returns thousands of employed persons per sector,
`unallocated` and `total`, and rejects a country whose sectors plus unallocated
do not equal the total within the tolerance.

**Two limitations.**

1. `ecology` has **no reference data**: it is part of section E and cannot be
   separated at section level. Its reference value is unavailable (`null`),
   never 0.
2. Science is part of section M and cannot be separated from `trade_services` at
   this level.

## One combined effect

Automation, AI, labor productivity and industrialization are not independent
multipliers. When they arrive they must be modeled as **one combined effect**
(a single productivity parameter or module), otherwise the same gain is counted
twice.
