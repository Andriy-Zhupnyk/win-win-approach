# 0029 — Simulation datasets: layer and ILOSTAT employment by sector

**Status:** Done (merged in #31)
**Depends on:** 0023, 0025

## Context / why

Stage 2 of the Simulation (workforce by economic sector) needs real sector
numbers, and the owner decided that coefficients come from **real statistical
datasets (ILOSTAT, later OECD) added by a separate spec**, never from numbers an
agent makes up. This spec builds the **dataset layer** (versioned, sourced,
reproducible, offline at runtime) and loads the first dataset: employment by
economic activity from ILOSTAT, mapped to the 13 sectors of the owner's design
with a documented ISIC mapping. It changes **no calculation and no UI**: the
sector workforce model that consumes the data is the next spec (0030).

## Scope

1. **Dataset layer** in `lib/simulation/datasets/` (pure TypeScript, no React,
   no Prisma, no network at runtime; the 0023 purity test applies):
   - Types: a `DatasetManifest` (`id`, `version`, `title`, `source` name and
     publisher, `sourceUrl`, `indicator` code(s), `retrievedOn` date, `license`
     name and URL, required `attribution` text, `checksum` of the data file,
     list of known `limitations`) and the data itself.
   - `datasets.ts`: a registry of bundled datasets and `getDataset(id)` returning
     the manifest plus parsed data. Datasets are **static JSON snapshots in the
     repository** (`data/simulation/<dataset-id>/<version>.json` and
     `.manifest.json`), imported at build time. No runtime API calls, no
     database. A snapshot never changes after release: a refresh creates a new
     version file and never edits an old one (the old file stays so saved
     scenarios remain reproducible).
   - `DATASET_VERSION` in `lib/simulation/version.ts` **stays `"none"`**: no
     module reads a dataset yet. Wiring the version into results happens in 0030.
2. **Refresh tool** `scripts/simulation-datasets.mjs` (Node ESM, no new
   dependency): `fetch ilostat-employment-by-sector` downloads from ILOSTAT's
   documented public interface, validates and normalizes it, writes the snapshot
   and manifest (with `retrievedOn` and a SHA-256 checksum), and prints a summary;
   `verify` re-checks every bundled snapshot against its manifest (checksum,
   schema, mapping totals). Downloaded content is **untrusted**: parse strictly,
   accept only expected columns and finite non-negative numbers, never execute or
   interpolate it, write only inside `data/simulation/`.
3. **First dataset** `ilostat-employment-by-sector`:
   - ILOSTAT's annual indicator for employment by sex and economic activity,
     ISIC Rev. 4 sections (thousands of persons); the implementer confirms the
     exact current indicator code and records it in the manifest. Total sexes only.
   - One row per country (ISO 3166-1 alpha-3 code and name) with the **latest
     reference year available within the last 5 years of the retrieval date** and
     the value for each ISIC Rev. 4 section A–U plus the reported total. Countries
     without any such year are left out and listed in the manifest. Aggregates
     (regions, income groups) are excluded.
   - Values are stored as ILOSTAT reports them (thousands, persons employed,
     **not FTE**); the manifest says so.
4. **Sector mapping** `lib/simulation/datasets/sectors.ts` (code, tested,
   documented): the 13 sectors, each with an id (`industry`, `health_care`,
   `agriculture`, `construction`, `education_science`, `transport`,
   `utilities`, `energy`, `trade_services`, `it_communications`, `public_admin`,
   `culture_sport`, `ecology`) and the ISIC Rev. 4 sections that feed it:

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
   | `ecology`           | none                       |

   Rules: **every ISIC section A–U belongs to exactly one sector** (no gap, no
   double counting; X "not classified" is kept as `unallocated` and never put in a
   sector). `ecology` has **no reference data** at section level (it is part of E
   and cannot be separated), so its reference value is **unavailable, never 0**.
   Science (part of M) cannot be separated from `trade_services` at this level.
   These two limits are written into the manifest and the docs. The sector names
   are translation keys (`simulation.sectors.<id>`) in both locales, added now so
   0030 and the UI can use them.

5. **Helper** `sectorEmployment(country)` returning, for a country, thousands of
   employed persons per sector, `null` for `ecology`, the `unallocated` part and
   the total, with the conservation check **sum of sectors + unallocated = total
   (within rounding tolerance)**; a country that fails the check is rejected by
   `verify`, not silently fixed.
6. **Docs** `docs/simulation/README.md`: a "Datasets" section: how snapshots are
   made and versioned, provenance and license, how to refresh and verify, the
   sector/ISIC mapping table, the two limitations above, that employment is not
   FTE, and the rule that no coefficient enters the model without a dataset
   source or an explicit "scenario assumption" label. Attribution for ILOSTAT
   is shown in the docs (and will be shown wherever data is displayed).
7. `specs/README.md`: add this spec to the table.

## Non-goals

- Any calculation, any change to the engine, registry, `MODEL_VERSION`,
  `REGISTRY_VERSION` or `DATASET_VERSION`, any UI, any database change.
- OECD input-output tables, World Bank, FAOSTAT, IEA or any other dataset.
- Hours worked, FTE conversion, productivity or value added by sector (needed
  later; added by a dataset spec when the model needs them).
- A runtime download, an admin screen for datasets, user-uploaded datasets.
- Sub-section (ISIC division) detail such as separating science or waste.
- Choosing which country a scenario uses (0030).

## Data model changes

None. Datasets are versioned repository files, not database rows.

## User-facing behavior

None yet. Users see nothing new; the data is read by the next spec.

## i18n

New `simulation.sectors.<id>` names for the 13 sectors in `uk.json` and
`en.json` (American English), under existing parity checks.

## Acceptance criteria

- [ ] The snapshot, manifest and checksum exist under
      `data/simulation/ilostat-employment-by-sector/`; the manifest records source,
      publisher, URL, indicator code, retrieval date, license name and URL,
      attribution and limitations.
- [ ] **License check recorded before committing data.** If ILOSTAT's current
      terms do not clearly allow keeping a redistributed snapshot in this
      repository with attribution, the implementer stops, commits no data and
      reports the terms found (the spec is then revised).
- [ ] `node scripts/simulation-datasets.mjs verify` passes and is run by a test.
- [ ] Every ISIC section A–U is mapped to exactly one sector (test); `X` is never
      mapped to a sector; `ecology` returns `null`, never 0.
- [ ] For every country: sectors + unallocated equals the reported total within
      the tolerance, all values are finite and non-negative, the reference year is
      within 5 years of the retrieval date; aggregates are absent.
- [ ] The dataset layer and mapping contain no network, React, Prisma or `Date`
      use at runtime (purity test passes); a refresh creates a new version file
      and never rewrites an old one.
- [ ] `DATASET_VERSION`, `MODEL_VERSION` and `REGISTRY_VERSION` are unchanged and
      no simulation result changes.
- [ ] Sector names exist in both locales; docs have the "Datasets" section with
      attribution.
- [ ] No new dependency; no secret needed or stored.
- [ ] Gates pass: `npm run verify`.

## Test plan

Vitest (no e2e: no user-facing change), offline, against the committed
snapshot only (CI has no network access to ILOSTAT):

- `sectors.test.ts`: full ISIC A–U coverage without overlap, `X` handling,
  `ecology` is `null`, translation keys exist in both locales.
- `datasets.test.ts`: manifest completeness, checksum match, schema and numeric
  validation, conservation per country, reference-year window, no aggregates,
  `getDataset` for an unknown id returns a typed error.
- `scripts` test for the `verify` command and the strict parser with hostile
  input (extra columns, negative numbers, `NaN`, formulas, oversized files).
- Existing purity scan keeps covering `lib/simulation/`.
