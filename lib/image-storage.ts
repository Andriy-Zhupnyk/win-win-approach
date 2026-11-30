// The single place that stores uploaded images (spec 0018). In production
// (VERCEL set) images go to a public Vercel Blob store and missing credentials
// are an error. Everywhere else, without a token, a local-disk implementation
// is used so development and CI need no Blob store; it can never be used on
// Vercel (read-only, ephemeral filesystem, and not a public store).
//
// Credentials: classic stores provide BLOB_READ_WRITE_TOKEN; newer stores
// provide only BLOB_STORE_ID and authenticate with the project's OIDC token
// (VERCEL_OIDC_TOKEN, injected by Vercel at runtime). The SDK resolves OIDC
// itself, but only when no `token` option is given.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";
import type { ImageType } from "@/lib/image-type";
import { isAllowedImageSrc, LOCAL_IMAGE_PATH_PREFIX } from "@/lib/image-url";

export class ImageStorageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageStorageConfigError";
  }
}

type Env = Record<string, string | undefined>;

/**
 * Which backend to use. On Vercel, Blob is used when either credential is set
 * and a missing pair throws. Off Vercel, only an explicit token selects Blob:
 * BLOB_STORE_ID alone is not enough there because OIDC needs a
 * VERCEL_OIDC_TOKEN that exists only on Vercel (or after `vercel env pull`),
 * so local development keeps the disk fallback.
 */
export function imageStorageMode(env: Env = process.env): "blob" | "local" {
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (env.VERCEL) {
    if (!token && !env.BLOB_STORE_ID) {
      throw new ImageStorageConfigError(
        "No Blob credentials: set BLOB_STORE_ID (newer stores, OIDC) or BLOB_READ_WRITE_TOKEN (classic stores) by connecting a public Vercel Blob store to the Production environment.",
      );
    }
    return "blob";
  }
  return token ? "blob" : "local";
}

/** A server-generated name; the client file name is never used. */
export function generateImageName(ext: ImageType["ext"]): string {
  return `image-${randomBytes(12).toString("hex")}.${ext}`;
}

const localDir = () => path.join(process.cwd(), ".local-uploads", "images");

const LOCAL_MIME: Record<string, ImageType["mime"]> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/** Stores an already validated image and returns its public URL. */
export async function storeImage(
  bytes: Buffer,
  type: ImageType,
): Promise<string> {
  const mode = imageStorageMode();
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const name = generateImageName(type.ext);
  if (mode === "blob") {
    // The name already carries a random part; Blob adds its own suffix too.
    const result = await put(`information/${name}`, bytes, {
      access: "public",
      contentType: type.mime,
      addRandomSuffix: true,
      // Omit `token` entirely when absent so the SDK can use OIDC.
      ...(token ? { token } : {}),
    });
    // Never hand out a URL the sanitizer would strip again (wrong host).
    if (!isAllowedImageSrc(result.url)) {
      throw new ImageStorageConfigError(
        "The Blob URL is not on NEXT_PUBLIC_BLOB_HOST: set it to the host of the public Blob store.",
      );
    }
    return result.url;
  }
  // Defense in depth: the local fallback is impossible to use on Vercel.
  if (process.env.VERCEL) {
    throw new ImageStorageConfigError("Local image storage is disabled.");
  }
  await mkdir(localDir(), { recursive: true });
  await writeFile(path.join(localDir(), name), bytes);
  return `${LOCAL_IMAGE_PATH_PREFIX}${name}`;
}

/** Reads a locally stored image (development route); `null` if unavailable. */
export async function readLocalImage(
  name: string,
): Promise<{ bytes: Buffer; mime: ImageType["mime"] } | null> {
  if (process.env.VERCEL) return null;
  const match = name.match(/^image-[0-9a-f]{24}\.(png|jpg|webp|gif)$/);
  if (!match) return null;
  try {
    return {
      bytes: await readFile(path.join(localDir(), name)),
      mime: LOCAL_MIME[match[1]],
    };
  } catch {
    return null;
  }
}
