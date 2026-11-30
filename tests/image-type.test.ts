import { describe, expect, it } from "vitest";
import { sniffImageType } from "@/lib/image-type";
import { GIF, JPEG, PNG, SVG, WEBP } from "./helpers/images";

describe("sniffImageType", () => {
  it("recognizes PNG, JPEG, WebP and GIF from their contents", () => {
    expect(sniffImageType(PNG)).toEqual({ mime: "image/png", ext: "png" });
    expect(sniffImageType(JPEG)).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(sniffImageType(WEBP)).toEqual({ mime: "image/webp", ext: "webp" });
    expect(sniffImageType(GIF)).toEqual({ mime: "image/gif", ext: "gif" });
    expect(
      sniffImageType(Buffer.from("GIF87a" + "\0".repeat(8), "latin1")),
    ).toMatchObject({ ext: "gif" });
  });

  it("refuses SVG, executables, text and empty or truncated data", () => {
    expect(sniffImageType(SVG)).toBeNull();
    expect(sniffImageType(Buffer.from("MZ\x90\x00", "latin1"))).toBeNull();
    expect(sniffImageType(Buffer.from("just text.png"))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
    // Truncated: PNG signature without the IHDR chunk, RIFF without WEBP.
    expect(sniffImageType(PNG.subarray(0, 10))).toBeNull();
    expect(sniffImageType(Buffer.from("RIFF\0\0\0\0WAVE"))).toBeNull();
    expect(sniffImageType(JPEG.subarray(0, 2))).toBeNull();
  });
});
