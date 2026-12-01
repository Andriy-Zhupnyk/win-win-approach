// Limits for importing a Word file into the Information editor (spec 0019).
// Free of server-only imports so the editor (client) and the import action
// (server) share them.

/** Same as the Server Action body limit (next.config.ts); Vercel allows ~4.5 MB. */
export const DOCX_MAX_BYTES = 4 * 1024 * 1024;
export const DOCX_MAX_MB = DOCX_MAX_BYTES / (1024 * 1024);
