import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  RT_ALL_CLASSES,
  RT_COLORS,
  RT_PALETTE,
  rtColorClass,
} from "@/lib/rich-text-constants";

const css = readFileSync(
  path.resolve(import.meta.dirname, "../app/globals.css"),
  "utf8",
);

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("rich content CSS (spec 0017)", () => {
  it("defines every stored class under .rich-content", () => {
    for (const c of RT_ALL_CLASSES) {
      expect(css, c).toContain(`.rich-content .${c}`);
    }
  });

  it("makes images responsive and centered (spec 0018)", () => {
    const start = css.indexOf(".rich-content img {");
    expect(start).toBeGreaterThan(0);
    const rule = css.slice(start, css.indexOf("}", start));
    for (const declaration of [
      "max-width: 100%;",
      "height: auto;",
      "margin-left: auto;",
      "margin-right: auto;",
    ]) {
      expect(rule).toContain(declaration);
    }
  });

  it("defines each palette color for light and dark with the same values", () => {
    const darkStart = css.indexOf(
      "@media (prefers-color-scheme: dark) {\n  .rich-content h2",
    );
    expect(darkStart).toBeGreaterThan(0);
    const dark = css.slice(darkStart);
    for (const color of RT_COLORS) {
      const rule = (v: string) =>
        new RegExp(
          `\\.rich-content \\.${rtColorClass(color)} \\{\\s*color: ${v};`,
        );
      expect(css).toMatch(rule(RT_PALETTE[color].light));
      expect(dark).toMatch(rule(RT_PALETTE[color].dark));
    }
  });

  it("keeps a 4.5:1 contrast against the page background in both themes", () => {
    for (const color of RT_COLORS) {
      const { light, dark } = RT_PALETTE[color];
      expect(
        contrast(light, "#ffffff"),
        `${color} light`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark, "#0a0a0a"), `${color} dark`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
