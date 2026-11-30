// Field limits for authoring Information versions (spec 0007). Kept free of
// server-only imports so both the client form and the Server Actions can use
// them (same split as lib/profile.ts).
export const VERSION_LABEL_MAX_LENGTH = 80;
export const TITLE_MAX_LENGTH = 200;
// Limits the stored body, which since spec 0017 is HTML: markup (tags, class
// names, links) typically adds 2-3x on top of the visible text, so this is
// three times the former plain-text limit. Checked on the raw input and again
// on the sanitized output.
export const BODY_MAX_LENGTH = 300_000;
