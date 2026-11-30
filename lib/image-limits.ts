// Limits for images in Information bodies (spec 0018). Free of server-only
// imports so the editor (client) and the upload action (server) share them.

/** Vercel's request body limit is about 4.5 MB; stay safely below it. */
export const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
export const IMAGE_MAX_MB = IMAGE_MAX_BYTES / (1024 * 1024);
export const IMAGE_ALT_MAX_LENGTH = 200;
export const IMAGES_PER_BODY_MAX = 20;
