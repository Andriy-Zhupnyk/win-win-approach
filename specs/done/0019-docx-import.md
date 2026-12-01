# 0019 — Import a Word (.docx) file into the editor

**Status:** Done (merged in #20)
**Depends on:** 0017, 0018

## Context / why

Pasting from Word (0017) works for text, but images do not survive the
clipboard. Importing the `.docx` file itself would bring text structure and
embedded pictures into the editor in one step. This spec is **conditional**: it
is only worth shipping if the import is clean, i.e. it does not pull redundant
HTML out of the document.

## Scope

1. **Spike first (go/no-go).** Using the `mammoth` library (new dependency
   approved) on at least two real-looking documents (one provided by the human
   if available, one generated for the test), check that after conversion and the
   0017 sanitizer the result contains only allowlisted tags and classes, keeps
   headings, paragraphs, bold/italic/underline, lists and links, keeps inline
   images, and contains no `style`, `mso-*`, empty wrappers or duplicated
   spans. If the output is not clean enough with a small, documented style map,
   **stop and report instead of building the feature** (the paste path from 0017
   remains). Record the verdict in the PR.
2. **Import button** in the admin editor (per language): choose a `.docx`,
   convert on the server, and put the sanitized result **into the editor for
   review**; nothing is published or saved automatically, and the existing
   content is replaced only after a confirmation.
3. **Server action:** ADMIN only, role re-read from the database; file must be a
   real `.docx` (ZIP with the expected parts, checked by content, not by name);
   maximum **4 MB** (platform body limit); a translated error for anything else.
   Mammoth's output is never trusted: it always goes through the shared
   sanitizer.
4. **What is imported:** structure only (headings mapped to H2/H3, paragraphs,
   bold/italic/underline, bulleted and numbered lists, links, inline images).
   Colors, sizes, fonts and tables from the file are not imported (mammoth
   ignores direct formatting by design); the administrator applies palette
   colors in the editor if needed. State this in the UI hint.
5. **Images** go through the 0018 upload path (same type, 3 MB and 20-image
   limits, same storage module) through mammoth's image callback, never as
   `data:` URLs. If a limit is exceeded, the whole import fails with a
   translated error and nothing is uploaded beyond what was already stored
   (document this orphan behavior).
   **Alt text of imported images:** Word files usually carry no description, so
   imported images arrive with an empty `alt`. The administrator must be able to
   add or change the description of any image already in the editor (imported or
   inserted by the 0018 button): select the image, then edit its description in
   a small translated field/dialog (max 200 characters, same limit as 0018).
   Imported images without a description are visibly marked in the editor (for
   example an outline plus a "no description" label, editor-only, never in the
   stored HTML), and the import hint says that descriptions must be added by
   hand. Saving is not blocked by an empty description (it is a hint, not a
   rule), and the sanitizer keeps `alt=""` as today. Found while testing with
   the real Word files.
6. Conversion messages from mammoth (unsupported features) are summarized to the
   administrator as a short translated warning, not shown raw.

## Non-goals

- No `.doc` (old binary format), no `.odt`/`.pdf`, no Google Docs link import.
- No tables, text boxes, charts, comments, footnotes, headers/footers.
- No export to Word. No automatic publishing. No bulk import of many files.

## Data model changes

None.

## User-facing behavior

The administrator clicks "Import Word file", picks a `.docx`, and sees the
document's structure and pictures in the editor, ready to review, adjust and
publish.

## i18n

Button, confirmation, hints (what is and is not imported), errors and the
warning summary, in both `uk.json` and `en.json`.

## Acceptance criteria

- [ ] The spike verdict (clean / not clean) is recorded in the PR; if not clean,
      only the spike result and a note are delivered and the rest is not built.
- [ ] Importing a representative `.docx` fills the editor with headings,
      paragraphs, lists, emphasis, links and its images in the original order.
- [ ] The imported HTML contains only allowlisted tags/classes (tested on the
      fixtures); images come from the Blob host (or the local fallback), never
      `data:`.
- [ ] Non-administrators cannot import; a non-`.docx` file, a renamed file, an
      oversized file, and a document over the image limits are refused with a
      translated error.
- [ ] Nothing is saved or published by the import itself.
- [ ] An administrator can add and edit the description (alt) of any image in the
      editor; the edit persists after save/publish and is visible in the stored
      HTML; imported images with an empty description are flagged in the editor
      only.
- [ ] `npm run verify` and `npm run deps:verify` pass; CI is green, including e2e.

## Test plan

- Vitest: conversion of generated `.docx` fixtures (structure, images through a
  mocked storage module, hostile link in the document, oversized, wrong type),
  role matrix, sanitizer applied to mammoth output.
- Playwright: administrator imports a small `.docx` fixture with one image and
  sees it in the editor; a member cannot reach the action.
