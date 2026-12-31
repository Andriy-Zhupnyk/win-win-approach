# 0027 — ESLint zero warnings, enforced

**Status:** Done (merged in #29)
**Depends on:** 0001

## Context / why

`CLAUDE.md` section 4 requires `npm run lint` to pass with **zero warnings**, but
two things are off:

1. `npm run lint` is plain `eslint .`, so warnings never fail the gate (the
   `verify` script and CI both call it).
2. The repo currently has 7 `@typescript-eslint/no-unused-vars` warnings, all
   unused parameters of mock functions in two test files:
   `tests/admin-create.test.ts` (lines around 40, 41, 203) and
   `tests/demo-seed.test.ts` (lines around 27, 60). They predate the simulation
   work and were noticed while reviewing PR #28.

## Scope

1. Remove the 7 warnings **without** weakening the lint rules: no
   `eslint-disable` comments, no `argsIgnorePattern` or other rule changes, no
   `_`-prefix exemption. Typical fix: give the mock its call signature through
   the generic (for example `vi.fn<(input: unknown) => Promise<...>>(async () => ...)`)
   instead of declaring parameters the body does not use, so the tests keep
   their typed `mock.calls` access and their assertions stay as they are.
2. Run `eslint .` over the whole repository and fix any other warning it reports
   in the same way, so the gate can be turned on (the 7 above are the only ones
   known today; if more appear, fix them here and list them in the PR).
3. Change the `lint` script in `package.json` to `eslint . --max-warnings 0` so
   a warning fails `npm run lint`, `npm run verify` and CI from now on. Do not
   change anything else in `package.json` or the lockfile.

## Non-goals

- Changing ESLint rules, plugins or config, or adding new rules.
- Reformatting or rewriting the two test files beyond what the fix needs;
  test behavior and coverage stay exactly the same.
- Fixing anything that is an ESLint **error** elsewhere (there are none today).
- Any change to application code.

## Data model changes

None.

## User-facing behavior

None.

## i18n

None.

## Acceptance criteria

- [ ] `npx eslint . --max-warnings 0` exits 0 with no warnings.
- [ ] `package.json` `lint` is `eslint . --max-warnings 0` and nothing else in
      `package.json` / `package-lock.json` changed.
- [ ] No `eslint-disable` comment and no ESLint config change was introduced.
- [ ] The tests in both files still pass unchanged in meaning (same cases, same
      assertions); the full Vitest suite passes.
- [ ] Gates pass: `npm run verify`.

## Test plan

No new tests. The existing suites for `admin-create` and `demo-seed` must keep
passing; the new lint gate is itself the check (verify fails on any warning).
