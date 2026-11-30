# 0016 — Responsive layout

**Status:** Done (merged in #17)
**Depends on:** 0005

## Context / why

The site must be usable on a phone, a tablet and a desktop. Today the content
column (`max-w-3xl px-6`) already shrinks, but the top navigation is a single
non-wrapping row of up to seven items and overflows on a phone, and nothing
checks any viewport other than desktop. This is the layout foundation for the
rich Information page (0017) and its images (0018).

## Scope

1. **Navigation** (`components/site-nav.tsx`): no horizontal overflow at 360 px
   for every role (visitor, member, expert, administrator). Prefer the simplest
   CSS-only solution (wrapping into two rows); a menu button is acceptable only
   if it is keyboard- and screen-reader-accessible. Interactive items keep a
   tap target of at least 40 px height on small screens.
2. **Page containers and forms**: review every page under `app/[locale]/` and
   `components/` at 360, 768 and 1280 px; fix overflow, cramped padding and
   fixed widths (`max-w-*` is fine, fixed `w-*` is not). Long words, URLs and
   email addresses wrap instead of widening the page (`overflow-wrap:anywhere`
   where needed). Admin tables (`/admin/users`) scroll inside their own
   container rather than the whole page.
3. **Information page** (`components/information-view.tsx`): readable line
   length and font size on all three widths (body text at least 16 px on
   phones), comfortable padding on small screens.
4. The viewport meta tag is present (Next.js default; verify, do not duplicate).

## Non-goals

- No redesign, no new colors or fonts, no new pages.
- No changes to the rich text or images (0017, 0018).
- No dark/light theme changes.

## Data model changes

None.

## User-facing behavior

Every page is usable without horizontal scrolling and without pinching on a
phone (360–430 px), a tablet (768 px) and a desktop (1280 px).

## i18n

None expected. If a menu button is chosen, its accessible label goes into both
`messages/uk.json` and `messages/en.json`.

## Acceptance criteria

- [ ] At 360, 768 and 1280 px wide, the document has no horizontal scroll
      (`scrollWidth <= innerWidth`) on: `/`, `/information/versions`,
      `/discussion`, a discussion thread, `/login`, `/register`, `/account`,
      `/admin`, `/admin/users`, `/proposals`, in both locales for `/` and `/admin`.
- [ ] The navigation fits at 360 px for an administrator (the longest case) and
      all its links stay reachable.
- [ ] Interactive nav items are at least 40 px tall at 360 px.
- [ ] `npm run verify` passes; CI is green, including e2e.

## Test plan

- Playwright: parameterized over the three viewports and the pages above
  (log in as the seeded roles where needed); assert no horizontal overflow and
  that the nav links are visible/reachable at 360 px. Keep it fast: one test per
  viewport, pages looped inside.
- No Vitest tests expected (no new logic).
