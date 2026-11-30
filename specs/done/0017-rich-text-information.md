# 0017 — Rich text for the Information page

**Status:** Done (merged in #18)
**Depends on:** 0005, 0007 (0016 recommended first)

## Context / why

The Information page renders the body as unformatted plain text split into
paragraphs, which is hard to read for long documents. Administrators write
their content in Microsoft Word and want to paste it, formatted, straight into
the admin form and have visitors see readable headings, lists, emphasis,
colors and indentation.

## Scope

1. **Editor in the admin form** (`components/admin-version-form.tsx`): replace
   the two body `<textarea>`s (English, Ukrainian) with a rich-text editor
   (Tiptap, React; new dependencies approved: `@tiptap/*`, `sanitize-html`;
   add them with `npm run deps:add`). The editor is a client component, loaded
   only on the admin page. Toolbar (translated, keyboard accessible, wraps or
   scrolls on a phone): paragraph/heading levels (H2, H3), bold, italic,
   underline, bulleted and numbered lists, blockquote, link, text alignment
   (left, center, right, justify), indent, text size, text color, clear
   formatting, undo/redo. The editor writes HTML into a hidden form field.
2. **Restricted formatting, by design.** Pasted Word content carries arbitrary
   fonts, absolute sizes and colors (and `mso-*` markup) that would break
   readability, the dark theme and responsiveness. Therefore:
   - Text color: a fixed palette (default plus about 7 colors, each defined
     with a light-theme and a dark-theme value so contrast holds in both).
   - Text size: a fixed scale (small, normal, large, extra large).
   - Indent: 1–3 levels. Alignment: the four values above.
   - On paste, colors are mapped to the nearest palette color (near-black,
     near-white and "automatic" map to the default, i.e. no color) and point
     sizes are mapped to the nearest size step; fonts, line spacing, margins,
     background colors and everything else from Word are dropped.
3. **Output as class names, not inline styles.** The stored HTML uses fixed
   class names for color, size, indent and alignment (for example `rt-color-red`,
   `rt-size-lg`, `rt-indent-1`, `rt-align-center`), defined once in
   `app/globals.css` under a content scope (such as `.rich-content`). No inline
   `style` attributes are stored.
4. **Server-side sanitizing** with one shared function (for example
   `lib/rich-text.ts`) built on `sanitize-html` with an allowlist: `p, h2, h3,
strong, em, u, ul, ol, li, blockquote, a, br` (and `img`, enabled by spec 0018,
   so it is not allowed yet). Links: `http`, `https`, `mailto` only; forced
   `rel="noopener noreferrer"`. Classes: only the fixed list above. Everything
   else (scripts, event handlers, `javascript:` and `data:` URLs, iframes,
   styles, unknown tags/classes) is removed. The function runs when saving
   (`createVersionAction`) **and** when rendering, so rows written by any other
   path can never inject markup. Empty-after-sanitizing bodies are rejected with
   the existing translated error.
5. **Rendering** (`components/information-view.tsx`): for rich versions render
   the sanitized HTML inside the content scope (`dangerouslySetInnerHTML` is
   acceptable only here, on already-sanitized output). Content styles cover
   headings, lists, quotes, links, the palette, sizes, indents and alignment, in
   light and dark theme, and wrap long words so nothing overflows at 360 px.
6. **Existing content stays as it is.** Add a `bodyFormat` column (`PLAIN` |
   `HTML`, default `PLAIN`) to `InformationVersion`, shared by `body` and
   `bodyUk`. Existing versions, seed data and drafts created from accepted
   proposals stay `PLAIN` and render exactly as today; versions created through
   the new form are `HTML`. Archived versions are history and are not rewritten.
7. Raise `BODY_MAX_LENGTH` (it now limits HTML, which is larger than text) to a
   documented value and keep the server-side check.

## Non-goals

- No images (0018) and no `.docx` file import (0019).
- No tables, fonts, font families, line spacing, background colors, comments,
  footnotes or tracked changes. Tables pasted from Word are flattened to text
  (a separate spec if wanted).
- No editing of existing versions or drafts (the admin still creates a new
  version); no rich text in discussion posts or proposals (they stay plain text).
- No arbitrary colors or sizes.

## Data model changes

Prisma enum `BodyFormat { PLAIN HTML }` and `InformationVersion.bodyFormat
BodyFormat @default(PLAIN)`, via `prisma migrate dev` (new migration file; do
not touch the single-`PUBLISHED` partial index, see the note in `schema.prisma`).

## User-facing behavior

An administrator copies formatted text from Word, pastes it into the editor for
each language and sees it with headings, lists, emphasis and colors mapped to
the site palette; they can adjust it with the toolbar, then save a draft or
publish. Visitors see the same formatted, readable text on every device, in
both themes.

## i18n

Toolbar labels, color and size names, link dialog, and the editor's empty state
in both `uk.json` and `en.json`.

## Acceptance criteria

- [ ] An administrator can publish a version whose Ukrainian and English bodies
      are written in the editor; visitors see headings, lists, bold/italic/
      underline, links, quotes, colors, sizes, indents and alignment.
- [ ] Pasting a representative Word clipboard fragment (committed as a test
      fixture) yields only allowlisted tags and classes; no `style`, `mso-*`,
      fonts or Word classes remain; colors and sizes are mapped to the palette
      and scale.
- [ ] The sanitizer removes `<script>`, `on*` handlers, `javascript:` and
      `data:` URLs, iframes, inline styles and unknown classes, on save and on
      render (tested with hostile input, including HTML stored directly in the
      database).
- [ ] Existing `PLAIN` versions (including archived ones) render unchanged.
- [ ] The rich content is readable and does not overflow at 360, 768 and
      1280 px, in light and dark theme (palette contrast checked by eye and
      documented in the PR).
- [ ] `npm run verify` passes; `npm run deps:verify` passes; CI is green,
      including e2e.

## Test plan

- Vitest: the sanitizer (allowlist, links, classes, hostile input, idempotence);
  the Word-paste mapping functions (nearest palette color, size steps, dropped
  properties) with a Word fixture; `createVersionAction` (non-admin refused,
  empty body, over-limit body, HTML saved sanitized, `bodyFormat = HTML`);
  rendering of `PLAIN` vs `HTML`.
- Playwright: administrator types and formats text in the editor, publishes, and
  the formatted result is visible on `/` in both locales; a hostile paste does
  not execute or render script.
