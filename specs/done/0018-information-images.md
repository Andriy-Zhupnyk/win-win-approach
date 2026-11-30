# 0018 — Images in the Information page

**Status:** Done (merged in #19)
**Depends on:** 0017

## Context / why

The Information page needs illustrations (for example an infographic) placed
between blocks of text. Administrators insert them in the rich-text editor at
the cursor position, so text and pictures alternate freely. Images are stored in
Vercel Blob, which is free on the Hobby plan within its limits.

## Scope

1. **Upload action** (Server Action, or one route handler if the platform body
   limit requires it; document the choice): `requireRole`-protected, ADMIN only,
   role re-read from the database (`fresh`, as in spec 0015). Accepts one image
   per call.
   - Allowed types: PNG, JPEG, WebP, GIF, detected from the **file contents**
     (magic bytes), not from the name or the client-provided type. **SVG is
     refused** (script risk).
   - Maximum **3 MB** per image (Vercel's request body limit is about 4.5 MB);
     a translated error explains the limits and suggests compressing the image.
   - Stored in a **public** Blob store under a server-generated name with a
     random suffix (never the client file name), returning the public URL.
2. **Editor** (extends 0017): an "Insert image" toolbar button that opens the
   file picker and inserts the image at the cursor, with a required alt-text
   field (translated; max 200 chars). Images can be moved by cut/paste and
   removed; there is no separate image gallery. A visible upload state and
   translated error are shown.
3. **Limits:** at most **20 images per language body**, enforced on the server
   when saving (counted in the sanitized HTML), with a translated error.
4. **Sanitizer** (extends 0017): allow `<img>` only with `src` on this
   project's Blob store host (configured by environment; no external hosts, no
   `data:`/`blob:` URLs), `alt`, and a fixed size/alignment class set; add
   `loading="lazy"` and `decoding="async"`; drop everything else. Images pasted
   from Word arrive as `data:`/`blob:` and are removed by the sanitizer; the
   editor tells the user to insert them with the button.
5. **Rendering:** images are responsive (`max-width: 100%`, `height: auto`),
   centered, with optional caption-free spacing; they never overflow the column
   at 360 px. Missing images degrade to their alt text.
6. **Storage module** (`lib/image-storage.ts`): the single place that talks to
   Blob. It must work without a Blob token in local development and CI (for
   example a local-disk implementation behind the same function, served by a
   development-only route), must refuse to use that fallback when `VERCEL` is
   set, and must fail with a clear error on Vercel if no credentials are
   configured. **Credentials on Vercel** are either `BLOB_READ_WRITE_TOKEN`
   (classic stores) or `BLOB_STORE_ID` (newer stores, which authenticate with
   the project's OIDC token that Vercel provides at runtime; the SDK resolves it
   itself when no `token` option is passed). Both must be accepted; do not pass
   an undefined `token` that would block the OIDC path.
7. **Docs:** `.env.example` (names only: the Blob token and the allowed host),
   README deploy section (create the store, limits, what happens at the limit).

## Non-goals

- No deleting of images from the store: images removed from the text, or from
  versions never published, stay in Blob (orphans). Cleanup is a future spec.
- No image resizing/optimization, no `next/image`, no gallery, no captions, no
  drag-and-drop reordering UI beyond the editor's own cut/paste, no SVG.
- No images in discussion posts or proposals.
- No change to how versions are saved or published.

## Data model changes

None. (Images live inside the sanitized body HTML; Blob is the only new store.)

## Human steps (cannot be done by an agent)

- In the Vercel dashboard of the project: **Storage → Create → Blob**, store
  access **Public**, connect it to the project for the **Production**
  environment only (this adds `BLOB_READ_WRITE_TOKEN`, or `BLOB_STORE_ID` and
  `BLOB_WEBHOOK_PUBLIC_KEY` for newer stores that use OIDC). Do not add these to
  Preview/Development. Never paste a token into chat, issues or the repo.
- Add `NEXT_PUBLIC_BLOB_HOST` (type Config, Production only): the host of the
  store's public URLs. OIDC must be enabled for the project (Settings, Security).
- Be aware of the Hobby limits (about 1 GB storage, 10,000 uncached reads and
  2,000 uploads per month): going over does not bill, but Blob access is blocked
  for 30 days, so images would stop loading. The 3 MB and 20-image caps keep a
  demo far below this.

## User-facing behavior

An administrator places the cursor, clicks "Insert image", picks a file, types
the alt text, and the picture appears in the text. After publishing, visitors
see text, picture, text, picture… scaled to their screen.

## i18n

Button, dialog, alt-text label, upload/validation errors (type, size, count,
upload failed), in both `uk.json` and `en.json`.

## Acceptance criteria

- [ ] An administrator can insert 1–20 images into each language body, and
      visitors see them between the text blocks after publishing.
- [ ] A non-administrator, or a request with a forged session, cannot upload.
- [ ] A file that is not a real PNG/JPEG/WebP/GIF (renamed `.exe`, SVG, text
      with an image extension) or is larger than 3 MB is refused with a
      translated error and nothing is stored.
- [ ] A 21st image in one body is refused on save.
- [ ] The sanitizer keeps `<img>` only from the Blob host with `alt`, and strips
      external, `data:`, `blob:` and `javascript:` sources and unknown
      attributes, on save and on render.
- [ ] Images scale to the column at 360, 768 and 1280 px without horizontal
      scroll.
- [ ] Local development and CI work without a Blob token; the fallback is
      impossible to enable on Vercel.
- [ ] `.env.example` and the README document the store, variables and limits; no
      secret is committed.
- [ ] `npm run verify` passes; `npm run deps:verify` passes (new dependency
      `@vercel/blob`, approved); CI is green, including e2e.

## Test plan

- Vitest: type sniffing (valid, renamed, SVG, truncated), size limit, role matrix
  for the upload action, name generation, the 20-image limit, the sanitizer's
  `<img>` rules, and the storage module's selection logic (token present/absent,
  `VERCEL` set) with the Blob client mocked.
- Playwright: administrator inserts two images between paragraphs, publishes,
  and `/` shows text-image-text-image in order, with no horizontal scroll at
  360 px; a member cannot reach the upload.
