# 0021 — Word import keeps paragraph alignment

**Status:** Done (merged in #23)
**Depends on:** 0017, 0019

## Context / why

Found while testing the Word import (spec 0019) with the owner's real files: all
body paragraphs in the `.docx` are justified (`<w:jc w:val="both"/>`), but after
import the text is left-aligned on the site, in both languages. The editor, the
sanitizer and the CSS already support justified text (`rt-align-justify`, spec
0017); the import simply never passes the alignment on, because `mammoth` does
not emit it.

## Scope

1. In `lib/docx-import.ts`, read the paragraph alignment from the document and
   carry it into the output as the existing alignment classes. `mammoth` exposes
   it on paragraph elements (`alignment`: `left`, `center`, `right`, `both`);
   use its `transformDocument` hook, or an equivalent documented approach, so the
   result for a justified paragraph is `<p class="rt-align-justify">`.
2. Mapping: `both` (and `distribute`) to `rt-align-justify`, `center` to
   `rt-align-center`, `right` (and `end`) to `rt-align-right`; `left`, `start`
   and absent produce no class (left is the default). Applies to paragraphs and
   headings. Use the shared constants in `lib/rich-text-constants.ts`; do not
   introduce new classes.
3. Alignment inherited from a paragraph **style** (Word styles can define it) is
   resolved when `mammoth` reports it; if it does not, say so in the PR rather
   than building a parallel style parser. In the owner's real files the
   alignment is set directly on the paragraphs.
4. The result still passes through the shared sanitizer (spec 0017), which keeps
   only the known alignment classes.
5. Check the two real Word files (copies in a scratch directory outside the
   repo, read only, never committed) and report how many paragraphs now carry
   `rt-align-justify`. Before this spec it is zero.

## Non-goals

- No other formatting from Word (colors, sizes, fonts, indents, line spacing,
  tables).
- No change to the editor, the sanitizer allowlist, the CSS or stored versions.
  Existing published versions are not rewritten; the administrator re-imports
  the file into a new version (or edits, spec 0022).
- No new alignment options.

## Data model changes

None.

## User-facing behavior

After importing a Word file, paragraphs justified in Word appear justified in the
editor and on the page; centered or right-aligned paragraphs stay so.

## i18n

None.

## Acceptance criteria

- [ ] A justified paragraph in a `.docx` becomes `<p class="rt-align-justify">`
      after import; centered and right-aligned ones get their classes; left and
      unspecified ones get none.
- [ ] Headings keep an explicit alignment as well.
- [ ] Only the existing alignment classes appear in the output (sanitizer
      unchanged); no inline styles.
- [ ] On the owner's two real files the justified paragraphs are preserved
      (count reported; no real file is committed).
- [ ] `npm run verify` passes; CI is green, including e2e.

## Test plan

- Vitest: generated `.docx` fixtures (small, committed) with paragraphs aligned
  left, center, right and both, plus a heading; assert the classes after import.
  Extend the existing fixture helpers in `tests/helpers/docx.ts`.
- Playwright: extend the existing docx import test so an imported justified
  paragraph is visibly justified (computed `text-align`) in the editor.
