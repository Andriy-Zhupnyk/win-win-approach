# 0022 — Unique version labels, editing the current version, draft from archive

**Status:** Done (merged in #24)
**Depends on:** 0007, 0017, 0018

## Context / why

Found while testing the published site with real content:

1. Nothing stops two versions from having the same label: the owner could create
   a second "GS 0.3" (one is already Published and one Archived).
2. After publishing, a mistake in the text or a wrong image cannot be fixed
   without creating a whole new version.
3. Archived versions are history and **stay unchanged**, but there is no easy way
   to start from one.

## Scope

1. **Unique version label.**
   - Compared after trimming and ignoring letter case ("GS 0.3" equals "gs 0.3 ").
     Enforced on the server in the create and edit actions with a translated
     error, and by a database constraint (a new Prisma migration; never edit an
     applied one) so a race cannot create a duplicate.
   - **Existing data:** the production database already has two rows labeled
     "GS 0.3" (one Published, one Archived), so a unique index over all rows
     cannot be created. The migration must not fail and must not delete data.
     Decision recorded here: enforce uniqueness among **PUBLISHED and DRAFT**
     versions only (a partial unique index on the normalized label, like the
     existing single-PUBLISHED index, see the note in `schema.prisma`), and also
     refuse in the server code a label equal to **any** existing version,
     archived included. Old archived duplicates stay as they are. Report in the
     PR that Prisma cannot model partial indexes and where the index lives.
   - **Owner's decision on the existing duplicate:** one of the two "GS 0.3"
     rows is to be renamed "GS 0.4". Agents never touch the production database
     for this (no credentials, no raw SQL). It is a **human step**: once this
     spec ships, the owner renames the **published** one with the new edit form
     (item 2); an archived row is immutable and is left as it is. The migration
     does not depend on the rename (the index ignores archived rows).
   - The label check also applies when a draft is published and when a version
     is edited (see 2), always excluding the version being edited.
2. **Edit the current (PUBLISHED) version and drafts.** An administrator opens
   an "Edit" action for a version that is `PUBLISHED` or `DRAFT` and gets the same
   form as creation, pre-filled with: label, English and Ukrainian titles and
   bodies (rich text and images, spec 0017/0018). Saving updates the same row,
   with the same validation, sanitizer, image-count limit and role check as
   creation (`requireFreshRole`, ADMIN only, role re-read from the database;
   the actor comes from the session, never from the form).
   - The status does not change by editing; `publishedAt` is kept; `updatedAt`
     changes; a published page shows the edit at once.
   - Saving is atomic and rejects an edit of a version that is not
     `PUBLISHED`/`DRAFT` (refused with a translated error, nothing changes), even
     if the id is forged in the form.
   - Existing `PLAIN` versions (spec 0017): the editor shows their text as simple
     paragraphs and saving stores them as `HTML` (`bodyFormat`). Say so in the PR.
   - Images removed from a text stay in storage as orphans (spec 0018 non-goal).
3. **Archived versions stay immutable.** There is no edit action for them and
   the server refuses any attempt to change an archived version. Instead, an
   **"Create a draft from this version"** action on an archived (or published)
   version creates a new `DRAFT` that copies label (with a suffix the admin must
   change, or an empty label to fill in), titles, bodies and `bodyFormat`; it
   never publishes or archives anything. It opens the edit form of the draft.
4. **Admin list** (`/admin`, "All versions"): each row shows its status, the
   "Edit" link for `PUBLISHED`/`DRAFT`, and "Create a draft from this version" for
   archived and published ones. Reuse the existing form component rather than
   duplicating it.
5. Published versions that proposals point to (`targetVersionId`) are not
   affected: editing never changes the id.

## Non-goals

- No editing of archived versions, no "unarchive", no version diff or edit
  history (the old text of an edited published version is overwritten).
- No scheduling, no new roles, no per-user locking (two admins saving at once:
  last save wins; mention it in the PR).
- No cleanup of orphaned images, no cleanup of the existing duplicate rows.
- No change to the public pages' layout.

## Data model changes

A partial unique index on the normalized label for `PUBLISHED` and `DRAFT`
versions (new migration with raw SQL, justified as the existing partial index
was, since Prisma cannot model partial indexes). No new columns. The test that
guards the single-PUBLISHED index (spec 0011) must keep passing and a similar
guard test is added for the new index.

## User-facing behavior

The administrator sees "Edit" next to the current version and drafts, fixes text
or swaps an image, saves, and visitors see the correction immediately. An
attempt to reuse a label (even in other letter case) is refused with a clear
message. Old versions are read-only; "Create a draft from this version" is the
way to build on one.

## i18n

Edit action and heading, "Create a draft from this version", the duplicate-label
error, the not-editable error, saved messages: both `uk.json` and `en.json`.

## Acceptance criteria

- [ ] Creating or renaming a version to a label that equals another version's
      label (trimmed, case-insensitive; archived included) is refused with a
      translated error and changes nothing; two simultaneous attempts cannot
      both succeed (database index).
- [ ] The migration applies on a database that already contains duplicate
      archived labels, without data loss.
- [ ] An administrator can edit a `PUBLISHED` or `DRAFT` version (label, titles,
      bodies, images); the change persists and is visible on the public page at
      once; status and `publishedAt` are unchanged.
- [ ] Editing an `ARCHIVED` version, by form or by forged id, is refused and
      changes nothing; there is no edit action for archived versions in the UI.
- [ ] "Create a draft from this version" creates a `DRAFT` copy and never
      changes the source version or the published one.
- [ ] A non-administrator, or a forged actor, cannot edit or create drafts.
- [ ] The single-PUBLISHED index still exists (spec 0011 test passes) and the
      new index is guarded by a test.
- [ ] `npm run verify` passes; CI is green, including e2e.

## Test plan

- Vitest (real database, like `tests/admin-actions.test.ts`): duplicate label
  matrix (case, spaces, against archived, against draft, race), edit
  PUBLISHED/DRAFT happy path, edit ARCHIVED refused (also forged id), role
  matrix, `PLAIN` to `HTML`, draft-from-version copy, guard test for the new
  index and the migration on data with duplicates.
- Playwright: administrator edits the published version text and sees it on `/`
  in both locales; tries a duplicate label and sees the error; creates a draft
  from an archived version. Mind the single-`PUBLISHED` slot and unique labels
  per test run (use unique labels).
