# 0020 — Next.js security upgrade (16.4.3 to 16.4.6)

**Status:** Done (merged in #21)
**Depends on:** —

## Context / why

Every `next build` and `next start` prints a notice that the installed Next.js
(16.4.3) is affected by a known security vulnerability, and `npm audit` flags
`next` (moderate) with a non-major fix available (16.4.6, a patch release in the
same minor line). The notice also aborts the first build after it appears, which
made local `npm run verify` and the e2e web server (`npm run build && npm run
start`) flaky and risks CI the same way. The app is public on Vercel, so the
patch should be applied.

## Scope

1. Upgrade `next` and `eslint-config-next` from `16.4.3` to `16.4.6` (the same
   version for both, pinned exactly as today, no caret), **only** through
   `npm run deps:add -- next@16.4.6 eslint-config-next@16.4.6` (CLAUDE.md §4.1;
   never plain `npm install`, never `next upgrade`, which would rewrite files
   and the lockfile on the host). Run `npm run deps:verify`.
2. Read the Next.js 16.4.4 to 16.4.6 release notes / changelog and the advisory
   the notice refers to; record in the PR which advisory is fixed, and anything
   in the notes that touches this app (App Router, middleware, Server Actions,
   `next-intl`, `next-auth`, image or `bodySizeLimit` handling).
3. Fix only what the upgrade itself breaks (types, lint, tests, build). No
   unrelated refactors.
4. Confirm the notice is gone: after the upgrade a fresh `npm run build` and
   `npm run start` must not print the "known security vulnerability" notice,
   and the first build after a cold start must pass without a retry. If a
   notice remains, report its exact text and stop (the fix may be a later
   version).
5. Run the e2e suite at least twice in a row and report both results (it was
   unstable because of the aborted first build); a failure that is clearly the
   old abort should now be gone. Do not weaken or skip any test.
6. Record in the PR the remaining `npm audit --omit=dev` findings that this spec
   deliberately does **not** change (see Non-goals), so they are visible.

## Non-goals

- No move from `middleware.ts` to `proxy.ts` (Next.js prints a deprecation
  warning for the `middleware` convention; that is a separate spec, with its
  own tests for auth and locale routing).
- No upgrade of `prisma`/`@prisma/client` (the audit's fix is a major version,
  7.x), `@vercel/blob` (its suggested "fix" is an older major, not usable) or
  their transitive packages. Those need their own specs and a decision.
- No other dependency changes and no minor/major Next.js upgrade.
- No feature or UI changes.

## Data model changes

None.

## User-facing behavior

None; the site works the same.

## i18n

None.

## Acceptance criteria

- [ ] `package.json` and the lockfile have `next` and `eslint-config-next` at
      `16.4.6`, added through `npm run deps:add`; `npm run deps:verify` passes.
- [ ] The "known security vulnerability" notice no longer appears on build or
      start, and a cold first `npm run build` passes without a retry.
- [ ] `npm audit --omit=dev` no longer reports `next`; the remaining findings
      are listed in the PR as out of scope.
- [ ] `npm run verify` passes; `npm run test:e2e` passes twice in a row; CI is
      green.
- [ ] No source file changes beyond what the upgrade requires (the PR explains
      each one).

## Test plan

- No new tests (no new behavior). The existing Vitest and Playwright suites are
  the regression check; run e2e twice and report both results.
