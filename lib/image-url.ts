// Which image sources may appear in an Information body (spec 0018). Shared by
// the sanitizer (server and client), the Word-paste conversion and the editor,
// so it must stay free of server-only imports.
//
// With NEXT_PUBLIC_BLOB_HOST set (the host of this project's public Vercel
// Blob store, e.g. `abc123.public.blob.vercel-storage.com`) only https URLs on
// exactly that host are allowed. Without it (local development and CI, which
// use the local-disk fallback of lib/image-storage.ts) only the same-origin
// development route is allowed. The variable is NEXT_PUBLIC_ because the
// editor runs this check in the browser; Next inlines it at build time.

export const LOCAL_IMAGE_PATH_PREFIX = "/api/dev-images/";

const LOCAL_PATH = /^\/api\/dev-images\/[A-Za-z0-9._-]+$/;
const BLOB_PATH = /^\/[A-Za-z0-9._~%/-]+$/;

export function configuredBlobHost(
  host: string | undefined = process.env.NEXT_PUBLIC_BLOB_HOST,
): string | null {
  const normalized = host?.trim().toLowerCase();
  return normalized ? normalized : null;
}

/** True when `src` is an image URL this project may store and render. */
export function isAllowedImageSrc(
  src: string | null | undefined,
  host: string | undefined = process.env.NEXT_PUBLIC_BLOB_HOST,
): boolean {
  if (!src) return false;
  const blobHost = configuredBlobHost(host);
  if (!blobHost) return LOCAL_PATH.test(src);
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.hostname === blobHost &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === "" &&
    BLOB_PATH.test(url.pathname)
  );
}
