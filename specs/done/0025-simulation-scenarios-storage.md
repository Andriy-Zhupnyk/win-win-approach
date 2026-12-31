# 0025 — Saving scenarios, share links and export

**Status:** Done (merged in #27)
**Depends on:** 0003, 0023, 0024

## Context / why

The Simulation page (0024) forgets everything on reload. Registered users need
to keep their own scenarios, reload them, copy them, share them by link and take
the data out. The task also requires that a saved simulation can be
**reproduced later**, so each scenario stores the exact input together with the
model version, registry version and dataset version it was calculated with.
Publishing to a gallery, scenario discussions, forks across users and
comparison are separate, later specs (0026 compares scenarios).

## Scope

1. **Data model** (see below): one new Prisma model and one new migration.
2. **Data access** in `lib/simulation-scenarios.ts` and limits in
   `lib/simulation-scenario-limits.ts` (both outside `lib/simulation/`, which
   stays pure and database-free). A constant `DATASET_VERSION = "none"` is added
   to `lib/simulation/version.ts` (v0.1 uses no datasets); `MODEL_VERSION` and
   `REGISTRY_VERSION` do **not** change and no engine behavior changes.
3. **Server Actions** in `app/[locale]/simulation/actions.ts`. Every action:
   - takes the actor from the session, never from the form; roles
     `MEMBER`, `EXPERT`, `ADMIN` may use them, a visitor gets an
     "unauthorized" result (same role helper as the discussion actions);
   - returns a typed result (`{ ok: true, ... }` or `{ ok: false, error }` with a
     stable error code the UI translates), never a thrown error for bad input;
   - touches only the caller's **own** scenarios; a foreign or unknown id gets the
     same "not found" result (no information about other users' ids).

   Actions:
   - `saveScenario({ name, values })`: creates a scenario. The server validates
     with `resolveInput` (unknown or invalid parameters are rejected with the
     validation codes from 0023), then **computes the result itself** with
     `runSimulation`. Any result, version or date sent by the client is ignored.
   - `updateScenario({ id, name, values })`: same validation and recomputation,
     overwrites the caller's scenario (name, input, result, versions,
     `computedAt`; `updatedAt` changes).
   - `loadScenario({ id })`: returns name, stored input, stored result and the
     versions. It **does not recompute**.
   - `duplicateScenario({ id })`: creates a copy owned by the caller (same input,
     result and versions, name suffixed with a translated "copy" label, never
     shared). Copying stores the original calculation, not a new one.
   - `deleteScenario({ id })`: deletes the caller's scenario.
   - `setScenarioSharing({ id, shared })`: `true` makes the scenario public and
     creates an unguessable `shareToken` (24 random bytes, base64url) if it has
     none; `false` makes it private **and clears the token**, so old links stop
     working and a later re-share gets a new token.
   - `listMyScenarios()` is a data function used by the page (not an action):
     newest `updatedAt` first.

4. **Rules.** Name: trimmed, 1–120 characters. At most 100 scenarios per user
   (clear error beyond that). Duplicate names are allowed. Input is validated
   against the registry only; the stored JSON never contains anything but the
   registry parameter values and the engine result.
5. **Page integration** (`app/[locale]/simulation/page.tsx`, workbench): the page
   becomes dynamic (reads the session and the database). The workbench receives:
   whether the viewer is logged in, the viewer's scenario list (id, name,
   `updatedAt`, shared state, token for shared ones) and an optional scenario
   loaded from a share link.
   - **Visitors** see everything from 0024 plus a short prompt to log in to save
     (existing `LoginPrompt`); no save, load, duplicate, share or export controls.
   - **Logged-in users** get a "My scenarios" panel in the settings column:
     name field with **Save scenario** (creates) and, when a saved scenario is
     loaded, **Update scenario**; a list with **Load**, **Duplicate**, **Delete**
     (with a confirmation step) and a **Share** toggle that shows the share link
     with a copy button; each row shows name, date and shared state. The panel is
     keyboard operable, stacks on a phone and has >= 40 px targets below `sm`.
   - **Load scenario** replaces the current values and shows the **stored**
     result with its own version line. The stale-result notice from 0024 applies
     as usual when values are edited afterwards. If the stored `modelVersion`
     differs from the current `MODEL_VERSION` (never true today, but required for
     reproducibility), show a translated notice saying the result was calculated
     with another model version and that running again uses the current one; the
     stored result is never silently replaced.
   - Save always uses the **current values**, not the displayed result; if they
     are invalid the same per-control errors as for Run appear and nothing is
     saved.
6. **Share link and shared view.** `/[locale]/simulation/shared/[token]` (public,
   read-only, `dynamic`): title (scenario name), author display name only (never
   email or id), saved date, model/registry/dataset versions, a table of the
   input values (translated parameter names, units), the stored result in the
   same results panel from 0024, and a link **Open in simulator**
   (`/simulation?shared=<token>`) that loads those values into the editable
   workbench for anyone (running there uses the current model; nothing is saved
   to the owner's scenario). An unknown, unshared or revoked token returns the
   normal 404. The page sends `robots: noindex`.
7. **Export** (logged-in users, per the task's permission list; it is a
   convenience gate, not a security boundary, since the data is already on
   screen). Pure functions in `lib/simulation/export.ts`: `toJson` and `toCsv`
   for the **displayed run** (input, result, `modelVersion`, `registryVersion`,
   `datasetVersion`, and the scenario name when one is loaded). JSON uses stable
   keys. CSV has one row per parameter id and per headline result, with stable
   English ids (no UI strings, so no i18n), and **neutralizes spreadsheet
   formula injection** in the free-text name (cells starting with `=`, `+`, `-`,
   `@`, tab or CR are prefixed). Buttons **Export JSON** / **Export CSV** appear
   once a result exists and download a file named from a slug of the scenario
   name (or `simulation`), generated in the browser (Blob), no server round trip.
8. **Docs.** Extend `docs/simulation/README.md` with: what a stored scenario
   contains, the reproducibility rule (input + model + registry + dataset
   version; stored results are never recomputed silently; recomputation always
   uses the current model), the sharing model, export formats, the 100-scenario
   limit.
9. `specs/README.md`: add this spec to the table.

## Non-goals

- Publishing to a public list, scenario discussions, comments, forks between
  users, "created by Researcher" cards (a later spec; this one has private and
  link-shared only).
- Comparing scenarios (0026), recommendations, sensitivity analysis.
- Admin management of scenarios, templates stored in the database, model-version
  management, researcher proposals.
- Editing another user's scenario, transferring ownership, soft delete, history
  of changes to a scenario, rate limiting beyond the per-user count.
- Server-side export, PDF, image export of charts, email sharing.
- Any change to engine behavior, registry values, `MODEL_VERSION` or
  `REGISTRY_VERSION`.
- Applying the migration to the production database (human step, see below).

## Data model changes

New model `SimulationScenario` (name follows the existing PascalCase models):

| Field                     | Type                        | Notes                                      |
| ------------------------- | --------------------------- | ------------------------------------------ |
| `id`                      | String @id @default(cuid()) |                                            |
| `ownerId`                 | String                      | relation to `User`, `onDelete: Cascade`    |
| `name`                    | String                      | 1–120 chars (enforced in code)             |
| `input`                   | Json                        | complete resolved input, registry ids only |
| `result`                  | Json                        | the engine result for that input           |
| `modelVersion`            | String                      | from the result                            |
| `registryVersion`         | String                      | from the result                            |
| `datasetVersion`          | String                      | `DATASET_VERSION` at save time             |
| `computedAt`              | DateTime                    | set by the server when calculated          |
| `shareToken`              | String? @unique             | null unless shared                         |
| `isShared`                | Boolean @default(false)     |                                            |
| `createdAt` / `updatedAt` | DateTime                    |                                            |

Index on `(ownerId, updatedAt)`. New migration folder (e.g.
`20261231120000_add_simulation_scenarios`); never edit an applied migration.
`User` gets the back-relation. **Human step:** the owner applies the migration to
the Neon production database after merge; agents never touch production data.
Mention this in the PR.

## User-facing behavior

A logged-in user tunes values, names the scenario and saves it; it appears in
"My scenarios". They can load it later (the stored result appears, the model
version is shown), update, duplicate or delete it. Turning on sharing gives a
link; anyone with the link sees a read-only page and can open the values in the
simulator, but cannot change or save the original. Turning sharing off kills the
link. After a run, the user can download the input and result as JSON or CSV.
Visitors can do none of the saving, only the prompt to log in.

## i18n

New `simulation.page.scenarios.*` keys (panel, labels, buttons, confirmations,
copy label, share link texts, empty state, limits), error messages per action
error code, the version-mismatch notice, export button labels, and the shared
page texts (headings, "Open in simulator", metadata), in both `uk.json` and
`en.json`; American English; existing 0023/0024 keys reused.

## Acceptance criteria

- [ ] Migration exists, matches `schema.prisma`, applies on a clean database, and
      no old migration is edited.
- [ ] A visitor calling any action gets "unauthorized" and nothing is written.
- [ ] Save validates with `resolveInput`; invalid or unknown parameters are
      rejected with the 0023 codes and nothing is saved; a client-supplied
      result, version or date is ignored (test with a tampered payload).
- [ ] The stored result equals `runSimulation` on the stored input with the
      stored versions (JSON-equal), and recomputing it later reproduces it.
- [ ] Name rules (empty, whitespace only, 121 chars) and the 100-scenario limit
      are enforced with translated errors.
- [ ] Update, delete, duplicate, load and share on another user's or an unknown
      id all return the same "not found"; the caller's data is unchanged.
- [ ] Load returns the stored result without recomputing; a stored model version
      different from the current one shows the translated notice.
- [ ] Duplicate creates an independent, unshared copy owned by the caller.
- [ ] Sharing creates a token; unsharing clears it; the old link then 404s; a
      new share yields a different token.
- [ ] The shared page shows the name, author display name, versions, inputs and
      stored result, exposes no email or user id, is `noindex`, and 404s for
      unknown, unshared and revoked tokens. "Open in simulator" loads the values
      for a logged-out visitor without saving anything.
- [ ] Export JSON/CSV contain the input, result and all three versions; the CSV
      neutralizes formula-injection characters in the name.
- [ ] Visitors see the login prompt and no save/load/share/export controls.
- [ ] Both locales have every new key; no hard-coded text; no horizontal scroll at
      360, 768 and 1280 px; keyboard-only save, load and delete work.
- [ ] No new dependency; `lib/simulation/` stays free of database and framework
      imports (the 0023 purity test still passes).
- [ ] Gates pass: `npm run verify`, `npm run test:e2e` for the new e2e file.

## Test plan

Vitest:

- `lib/simulation/export.ts`: JSON shape, CSV rows, injection neutralization,
  slug.
- Actions against the test database (same pattern as the discussion and admin
  action tests): unauthorized, happy paths, tampered payload, validation
  failures, name and count limits, ownership/IDOR on every action, load without
  recompute and the version-mismatch notice (stored row edited to another
  version), duplicate, share/unshare/re-share token behavior, shared lookup that
  exposes only public fields, reproducibility (stored result vs recomputation).
- Workbench/panel component tests: visitor view, logged-in view, errors on save,
  loaded scenario with the stale notice.

Playwright (`e2e/simulation-scenarios.spec.ts`, seeded users like the other
auth specs): a member saves, reloads the page, loads, updates, duplicates and
deletes a scenario; shares it and a logged-out context opens the link read-only
and opens it in the simulator; the owner unshares and the link 404s; export JSON
contains the input and versions; a visitor sees the prompt and no controls;
phone width has no horizontal scroll with the panel open.
