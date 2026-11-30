// @vitest-environment node
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const put = vi.hoisted(() => vi.fn());
vi.mock("@vercel/blob", () => ({ put }));

import {
  generateImageName,
  ImageStorageConfigError,
  imageStorageMode,
  readLocalImage,
  storeImage,
} from "@/lib/image-storage";
import { PNG } from "./helpers/images";

const PNG_TYPE = { mime: "image/png", ext: "png" } as const;
const HOST = "abc123.public.blob.vercel-storage.com";

describe("imageStorageMode", () => {
  it("off Vercel: Blob only with a token, local disk otherwise", () => {
    expect(imageStorageMode({})).toBe("local");
    expect(imageStorageMode({ BLOB_READ_WRITE_TOKEN: "t" })).toBe("blob");
    // OIDC needs a Vercel-provided token, so BLOB_STORE_ID alone stays local.
    expect(imageStorageMode({ BLOB_STORE_ID: "store_x" })).toBe("local");
  });

  it("on Vercel uses Blob with a token or a store id (OIDC)", () => {
    expect(imageStorageMode({ VERCEL: "1", BLOB_READ_WRITE_TOKEN: "t" })).toBe(
      "blob",
    );
    expect(imageStorageMode({ VERCEL: "1", BLOB_STORE_ID: "store_x" })).toBe(
      "blob",
    );
    expect(
      imageStorageMode({
        VERCEL: "1",
        BLOB_READ_WRITE_TOKEN: "t",
        BLOB_STORE_ID: "store_x",
      }),
    ).toBe("blob");
  });

  it("on Vercel never falls back to local disk and names both variables", () => {
    expect(() => imageStorageMode({ VERCEL: "1" })).toThrow(
      ImageStorageConfigError,
    );
    expect(() => imageStorageMode({ VERCEL: "1" })).toThrow(
      /BLOB_STORE_ID.*BLOB_READ_WRITE_TOKEN/,
    );
  });
});

describe("generateImageName", () => {
  it("is random, server-generated and carries only the detected extension", () => {
    const a = generateImageName("png");
    const b = generateImageName("png");
    expect(a).toMatch(/^image-[0-9a-f]{24}\.png$/);
    expect(a).not.toBe(b);
  });
});

describe("storeImage", () => {
  const original = { ...process.env };
  const localDir = path.join(process.cwd(), ".local-uploads", "images");

  beforeEach(() => {
    put.mockReset();
    delete process.env.VERCEL;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    delete process.env.NEXT_PUBLIC_BLOB_HOST;
  });
  afterEach(() => {
    process.env = { ...original };
    rmSync(localDir, { recursive: true, force: true });
  });

  it("writes to local disk without a token and serves it back", async () => {
    const url = await storeImage(PNG, PNG_TYPE);
    expect(put).not.toHaveBeenCalled();
    expect(url).toMatch(/^\/api\/dev-images\/image-[0-9a-f]{24}\.png$/);
    const name = url.split("/").pop()!;
    expect(existsSync(path.join(localDir, name))).toBe(true);
    const read = await readLocalImage(name);
    expect(read?.mime).toBe("image/png");
    expect(read?.bytes.equals(PNG)).toBe(true);
  });

  it("refuses unsafe names in the local reader and never reads on Vercel", async () => {
    expect(await readLocalImage("../package.json")).toBeNull();
    expect(await readLocalImage("image-zz.png")).toBeNull();
    const url = await storeImage(PNG, PNG_TYPE);
    process.env.VERCEL = "1";
    expect(await readLocalImage(url.split("/").pop()!)).toBeNull();
  });

  it("uploads a public blob under a generated name when a token exists", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "test-token";
    process.env.NEXT_PUBLIC_BLOB_HOST = HOST;
    put.mockResolvedValue({ url: `https://${HOST}/information/x.png` });
    const url = await storeImage(PNG, PNG_TYPE);
    expect(url).toBe(`https://${HOST}/information/x.png`);
    const [pathname, body, options] = put.mock.calls[0];
    expect(pathname).toMatch(/^information\/image-[0-9a-f]{24}\.png$/);
    expect(body).toBe(PNG);
    expect(options).toMatchObject({
      access: "public",
      contentType: "image/png",
      addRandomSuffix: true,
      token: "test-token",
    });
    expect(existsSync(localDir)).toBe(false);
  });

  it("on Vercel with only BLOB_STORE_ID uploads without a token option (OIDC)", async () => {
    process.env.VERCEL = "1";
    process.env.BLOB_STORE_ID = "store_abc123";
    process.env.NEXT_PUBLIC_BLOB_HOST = HOST;
    put.mockResolvedValue({ url: `https://${HOST}/information/x.png` });
    await storeImage(PNG, PNG_TYPE);
    const options = put.mock.calls[0][2];
    expect(options).toMatchObject({ access: "public" });
    expect("token" in options).toBe(false);
    expect(existsSync(localDir)).toBe(false);
  });

  it("rejects a Blob URL outside the configured host", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "test-token";
    process.env.NEXT_PUBLIC_BLOB_HOST = HOST;
    put.mockResolvedValue({ url: "https://other.example/x.png" });
    await expect(storeImage(PNG, PNG_TYPE)).rejects.toThrow(
      ImageStorageConfigError,
    );
  });

  it("on Vercel without any credentials fails with a clear error and stores nothing", async () => {
    process.env.VERCEL = "1";
    await expect(storeImage(PNG, PNG_TYPE)).rejects.toThrow(
      /BLOB_STORE_ID.*BLOB_READ_WRITE_TOKEN/,
    );
    expect(put).not.toHaveBeenCalled();
    expect(existsSync(localDir)).toBe(false);
  });
});
