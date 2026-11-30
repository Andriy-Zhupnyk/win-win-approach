import { describe, expect, it } from "vitest";
import { isAllowedImageSrc } from "@/lib/image-url";

const HOST = "abc123.public.blob.vercel-storage.com";

describe("isAllowedImageSrc", () => {
  it("with a configured host allows only https URLs on exactly that host", () => {
    const ok = `https://${HOST}/information/image-aa11.png`;
    expect(isAllowedImageSrc(ok, HOST)).toBe(true);
    expect(isAllowedImageSrc(ok, HOST.toUpperCase())).toBe(true);
    for (const bad of [
      `http://${HOST}/a.png`,
      `https://evil.example/a.png`,
      `https://${HOST}.evil.example/a.png`,
      `https://evil.example/${HOST}/a.png`,
      `https://user@${HOST}/a.png`,
      `https://${HOST}:8443/a.png`,
      `https://${HOST}/a.png?x=1`,
      `//${HOST}/a.png`,
      "/api/dev-images/image-aa11.png",
      "data:image/png;base64,AAAA",
      "blob:https://x/1",
      "javascript:alert(1)",
      "",
      null,
      undefined,
    ]) {
      expect(isAllowedImageSrc(bad, HOST), String(bad)).toBe(false);
    }
  });

  it("without a host allows only the development route", () => {
    expect(isAllowedImageSrc("/api/dev-images/image-aa11.png", "")).toBe(true);
    for (const bad of [
      "/api/dev-images/../secret",
      "/api/dev-images/a/b.png",
      "//evil.example/api/dev-images/a.png",
      `https://${HOST}/a.png`,
      "data:image/png;base64,AAAA",
    ]) {
      expect(isAllowedImageSrc(bad, ""), bad).toBe(false);
    }
  });
});
