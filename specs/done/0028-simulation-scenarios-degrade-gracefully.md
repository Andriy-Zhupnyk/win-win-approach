# 0028 — Simulation page survives a scenario-storage failure

**Status:** Done (merged in #30)
**Depends on:** 0025

## Context / why

After spec 0025 shipped, the production site returned a server error on
`/uk/simulation` for logged-in users because the new table had not been
migrated yet. The simulator itself needs no database (it runs in the browser),
yet one failing query took the whole page down. A saved-scenarios outage should
degrade only the saving features, not the calculator.

## Scope

1. **Page data helper** (`lib/simulation-page-data.ts`, new, server-only):
   `loadSimulationPageData({ userId | null, sharedToken })` returns
   `{ scenarios, sharedScenario, scenariosUnavailable, sharedUnavailable }`.
   It calls `listMyScenarios` and `getSharedScenario` (0025) and **catches
   database errors only** (Prisma known/initialization/validation request errors
   and connection failures). On such a failure the corresponding data is empty
   and the matching `...Unavailable` flag is `true`. A genuine "no such token"
   (`null`, not an error) is **not** an outage and keeps today's behavior.
   Errors that are not database errors (programming mistakes) still propagate.
   The failure is logged once with `console.error` using only the error name and
   Prisma `code` (never the message, connection string or stack, which can
   contain secrets).
2. **Page** (`app/[locale]/simulation/page.tsx`): uses the helper instead of
   calling the two functions directly. The workbench receives the two flags.
   - `scenariosUnavailable` (logged-in viewer): the simulator, templates, Run,
     Reset and results work as usual; the "My scenarios" panel is replaced by a
     translated notice (`role="status"`) that saved scenarios are temporarily
     unavailable, with no save/load/share/compare controls; export of the
     displayed result stays available (it is client-side).
   - `sharedUnavailable` (`?shared=<token>`): the simulator opens with defaults and
     a translated notice that the shared scenario could not be loaded now (distinct
     from the existing behavior for an unknown token).
3. **Server Actions** (0025) return a new typed failure `unavailable` instead of
   throwing when the **database** is the cause (same detection as item 1, logged
   the same way). The panel shows a translated message for it and keeps the user's
   unsaved values untouched. The role/auth checks and all other error codes are
   unchanged. Detection of "is this a database error" is a small pure helper
   (`isDatabaseError`) shared by both places and unit tested.
4. **Shared page** `/simulation/shared/[token]`: unchanged. A database failure
   there must **not** turn into a 404 (that would claim the link is dead); it
   keeps failing as an error.
5. `docs/simulation/README.md`: a short note on the degradation behavior.
6. `specs/README.md`: add this spec to the table.

## Non-goals

- Hiding or retrying failures, caching, circuit breakers, health checks,
  monitoring or alerting.
- Making the shared page, the login or any other page tolerate a database
  outage.
- Any change to what gets stored, validated or authorized; any migration.
- Changing 0025's other error codes or the not-found behavior.

## Data model changes

None.

## User-facing behavior

If the scenario table (or the database) is unavailable, a logged-in visitor of
the Simulation page still gets a working simulator and sees a short notice instead
of the "My scenarios" panel. A save, update or other action fails with a clear
"temporarily unavailable" message and the typed values stay. A share link that
cannot be read now opens the simulator with defaults and a notice. When the
database is healthy nothing changes.

## i18n

New keys in both `uk.json` and `en.json` (American English): the panel notice, the
shared-link notice and the action error message for `unavailable`, under
`simulation.page.scenarios.*`.

## Acceptance criteria

- [ ] With the scenario query failing with a database error, the page still
      renders the simulator for a logged-in user, with the notice and no
      scenario controls; Run and results work.
- [ ] With the shared-scenario query failing with a database error, the page
      renders with defaults and the shared-link notice; an unknown token still
      behaves as before (no outage notice).
- [ ] A non-database error from either query still propagates (not swallowed).
- [ ] Every scenario action returns `{ ok: false, error: "unavailable" }` on a
      database error, shows the translated message, and leaves the form values.
- [ ] The log line contains only the error name and Prisma code, never the
      message, a connection string or a stack.
- [ ] `isDatabaseError` is true for Prisma known/initialization/validation request
      errors and false for ordinary errors.
- [ ] The shared page still errors (not 404) on a database failure.
- [ ] Both locales have the new keys; no hard-coded text.
- [ ] No migration, no new dependency, no change to 0025's other behavior.
- [ ] Gates pass: `npm run verify`.

## Test plan

Vitest (no e2e: an outage is hard to produce reliably in a browser test):

- `isDatabaseError`: Prisma error classes vs plain `Error`/`TypeError`.
- `loadSimulationPageData`: success; scenario query throws a database error;
  shared query throws a database error; unknown token (`null`); non-database
  error propagates; the logged line has no message or connection text.
- Actions: each action returns `unavailable` when the data layer throws a
  database error (prisma mocked to throw), and still returns the existing codes
  otherwise.
- Workbench component: renders the unavailable notice, hides the panel controls,
  Run still produces a result; shows the shared-link notice.
