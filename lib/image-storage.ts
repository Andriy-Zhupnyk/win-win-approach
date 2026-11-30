// The single place that stores uploaded images (spec 0018). In production
// (VERCEL set) images go to a public Vercel Blob store and a missing token is
// an error. Everywhere else, without a token, a local-disk implementation is
// used so development and CI need no Blob store; it can never be used on
// Vercel (read-only, ephemeral filesystem, and not a public store).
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

/** Which backend to use; throws on Vercel when the token is missing. */
export function imageStorageMode(env: Env = process.env): "blob" | "local" {
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (env.VERCEL) {
    if (!token) {
      throw new ImageStorageConfigError(
        "BLOB_READ_WRITE_TOKEN is not set: connect a public Vercel Blob store to the Production environment.",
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
  const name = generateImageName(type.ext);
  if (mode === "blob") {
    // The name already carries a random part; Blob adds its own suffix too.
    const result = await put(`information/${name}`, bytes, {
      access: "public",
      contentType: type.mime,
      addRandomSuffix: true,
      token: process.env.BLOB_READ_WRITE_TOKEN,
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
