# 0030 — Simulation dataset: ILOSTAT employment-to-population ratio

**Status:** Done (merged in #32)
**Depends on:** 0029

## Context / why

The sector workforce model (next spec, 0031) estimates "how many workers per
person does a reference country employ in each sector". Spec 0029 gave sector
employment as **numbers of persons** (thousands) but no population, so it cannot
be turned into a per-person intensity. ILOSTAT publishes the **employment-to-
population ratio** (employed persons as a share of the working-age population),
which is the missing piece. Like 0029 this spec only adds data and its checks:
no calculation, no UI, no model change.

## Scope

1. **New bundled dataset** `ilostat-employment-to-population`, same layer as
   0029 (`lib/simulation/datasets/`, snapshot + manifest + SHA-256 under
   `data/simulation/ilostat-employment-to-population/<version>.*`, registered
   in `datasets.ts`, never edited after release).
   - ILOSTAT's annual indicator for the employment-to-population ratio by sex and
     age; use **total sexes, working-age population 15+**. The implementer
     confirms the exact indicator code and the 15+ band, and records them in the
     manifest.
   - One row per country (ISO 3166-1 alpha-3, name): the **latest reference year
     inside the same 5-year window** rule as 0029, the ratio as a **percentage
     (0-100)**, ILOSTAT's source/flag information; aggregates excluded; countries
     without a valid year listed in the manifest as excluded.
2. **Tool**: extend `scripts/simulation-datasets.mjs` so `fetch` and `verify`
   handle both datasets (`fetch ilostat-employment-to-population`), with the same
   strict parsing of untrusted input, no overwrite of an existing version, and
   `verify` covering every bundled dataset.
3. **Helper** `employmentRate(countryCode)` in the dataset layer: the ratio as a
   fraction (0-1) and its year, or a typed "no data" result; plus
   `referenceCountries()`: the sorted list of countries that have **both**
   datasets valid (the only countries the next spec can use), each with the two
   reference years.
4. **License** exactly as in 0029: same ILO CC BY 4.0 basis, recorded in the new
   manifest with attribution. If the indicator is not published under the same
   terms, stop, commit no data and report.
5. **Docs** (`docs/simulation/README.md`, Datasets section): the new dataset, its
   indicator and definition (employed persons / population aged 15+), its
   relation to the employment-by-sector dataset, the year-mismatch note (the two
   datasets can have different reference years for a country), and the
   limitation that persons employed are not FTE.
6. `specs/README.md`: add this spec to the table.

## Non-goals

- Any calculation, engine/registry/version change, UI, database change.
- Population levels, age pyramids, hours worked, sector-level ratios.
- Any other dataset or country-specific manual corrections.

## Data model changes

None.

## User-facing behavior

None.

## i18n

None.

## Acceptance criteria

- [ ] Snapshot, manifest and checksum exist under
      `data/simulation/ilostat-employment-to-population/`; the manifest records
      source, publisher, URL, indicator, age band, sex, unit, retrieval date,
      license and URL, attribution, limitations and excluded countries.
- [ ] License basis recorded before committing data (stop and report if unclear).
- [ ] `node scripts/simulation-datasets.mjs verify` passes for both datasets and
      is run by a test.
- [ ] Every value is finite and within 0-100; years are inside the window;
      aggregates are absent; the strict parser rejects hostile input (extra
      columns, negatives, `NaN`, formulas, oversized files).
- [ ] `employmentRate` and `referenceCountries()` behave as described, including
      countries present in only one dataset (excluded from the list) and an
      unknown code (typed "no data").
- [ ] `fetch` still refuses to overwrite an existing version; the 0029 dataset is
      untouched.
- [ ] `DATASET_VERSION`, `MODEL_VERSION`, `REGISTRY_VERSION` unchanged; no
      simulation result changes; purity scan passes.
- [ ] No new dependency; no secret.
- [ ] Gates pass: `npm run verify`.

## Test plan

Vitest, offline, against the committed snapshots: manifest completeness and
checksum, schema/range checks, window check, `referenceCountries()` as the exact
intersection of the two datasets, the strict parser with hostile input, and the
`verify` command. No e2e (nothing user-facing).
