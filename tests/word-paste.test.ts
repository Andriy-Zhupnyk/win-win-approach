import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeRichText } from "@/lib/rich-text";
import { RT_ALL_CLASSES } from "@/lib/rich-text-constants";
import {
  convertPastedHtml,
  mapAlign,
  mapColor,
  mapIndent,
  mapSize,
} from "@/lib/word-paste";

const fixture = readFileSync(
  path.resolve(import.meta.dirname, "fixtures/word-clipboard.html"),
  "utf8",
);

describe("mapColor", () => {
  it("maps to the nearest palette color", () => {
    expect(mapColor("#C00000")).toBe("red");
    expect(mapColor("rgb(255, 0, 0)")).toBe("red");
    expect(mapColor("#00B050")).toBe("green");
    expect(mapColor("#0070C0")).toBe("blue");
    expect(mapColor("#7030A0")).toBe("purple");
    expect(mapColor("#ED7D31")).toBe("orange");
    expect(mapColor("#808080")).toBe("gray");
  });

  it("maps near-black, near-white, automatic and junk to the default", () => {
    for (const v of [
      "#000000",
      "black",
      "#0D0D0D",
      "#FFFFFF",
      "white",
      "windowtext",
      "auto",
      "",
      null,
      undefined,
    ]) {
      expect(mapColor(v)).toBeNull();
    }
  });
});

describe("mapSize", () => {
  it("maps point sizes to the nearest step", () => {
    expect(mapSize("8pt")).toBe("sm");
    expect(mapSize("9pt")).toBe("sm");
    expect(mapSize("11pt")).toBeNull();
    expect(mapSize("12pt")).toBeNull();
    expect(mapSize("16pt")).toBe("lg");
    expect(mapSize("18pt")).toBe("lg");
    expect(mapSize("20pt")).toBe("xl");
    expect(mapSize("36pt")).toBe("xl");
    expect(mapSize("16px")).toBeNull();
    expect(mapSize("garbage")).toBeNull();
  });
});

describe("mapIndent and mapAlign", () => {
  it("caps the indent at 3 levels", () => {
    expect(mapIndent("0pt")).toBe(0);
    expect(mapIndent("36pt")).toBe(1);
    expect(mapIndent("72pt")).toBe(2);
    expect(mapIndent("500pt")).toBe(3);
    expect(mapIndent(undefined)).toBe(0);
  });

  it("keeps only the non-default alignments", () => {
    expect(mapAlign("center")).toBe("center");
    expect(mapAlign("justify")).toBe("justify");
    expect(mapAlign("left")).toBeNull();
    expect(mapAlign("start")).toBeNull();
  });
});

describe("convertPastedHtml with a Word clipboard fragment", () => {
  const converted = convertPastedHtml(fixture);
  const sanitized = sanitizeRichText(converted);

  it("keeps meaningful structure", () => {
    expect(converted).toContain("<h2>Main <strong>heading</strong></h2>");
    expect(converted).toContain("<strong>bold</strong>");
    expect(converted).toContain("<em>italic</em>");
    expect(converted).toContain("<u>underline</u>");
    expect(converted).toContain(
      "<ul><li>First bullet</li><li>Second bullet</li></ul>",
    );
    expect(converted).toContain('<a href="https://example.org/page">link</a>');
    expect(converted).toContain("Cell A");
  });

  it("maps colors, sizes, alignment and indent to fixed classes", () => {
    expect(converted).toContain("rt-color-red");
    expect(converted).toContain("rt-size-lg");
    expect(converted).toContain("rt-size-sm");
    expect(converted).toContain("rt-color-blue");
    expect(converted).toContain("rt-color-green");
    expect(converted).toContain("rt-color-purple");
    expect(converted).toContain("rt-align-justify");
    expect(converted).toContain("rt-align-center");
    expect(converted).toContain("rt-indent-1");
    // near-white and near-black fall back to the default color
    expect(converted).toContain("Near white");
    expect(converted).not.toMatch(/<span[^>]*>Near (white|black)/);
  });

  it("leaves no style, mso, fonts, Word classes, h1 or tables", () => {
    expect(converted).not.toMatch(
      /style=|mso-|font-family|Calibri|Times|Consolas|MsoNormal|MsoList|<h1|<o:p|<!--|<table|<td|yellow/i,
    );
  });

  it("only yields allowlisted classes and survives the sanitizer unchanged", () => {
    const classes = [...sanitized.matchAll(/class="([^"]+)"/g)].flatMap((m) =>
      m[1].split(" "),
    );
    expect(classes.length).toBeGreaterThan(5);
    for (const c of classes) expect(RT_ALL_CLASSES).toContain(c);
    // The sanitizer only adds the forced rel on links.
    expect(sanitized.replaceAll(' rel="noopener noreferrer"', "")).toBe(
      converted,
    );
  });

  it("drops javascript: links but keeps their text", () => {
    expect(sanitized).toContain("bad link");
    expect(sanitized).not.toContain("javascript:");
  });

  it("drops scripts and iframes from hostile pastes", () => {
    const out = sanitizeRichText(
      convertPastedHtml(
        '<p>a</p><script>alert(1)</script><iframe src="x"></iframe><p onclick="x()">b</p>',
      ),
    );
    expect(out).toBe("<p>a</p><p>b</p>");
  });
});

describe("convertPastedHtml with images (spec 0018)", () => {
  it("drops Word's data:, blob:, file: and external images", () => {
    for (const src of [
      "data:image/png;base64,AAAA",
      "blob:https://example.org/1",
      "file:///C:/Users/x/image001.png",
      "https://evil.example/a.png",
    ]) {
      expect(convertPastedHtml(`<p>a<img src="${src}">b</p>`), src).toBe(
        "<p>ab</p>",
      );
    }
  });

  it("keeps an image already on this project's image host", () => {
    const src = "/api/dev-images/image-0123456789abcdef01234567.png";
    expect(
      convertPastedHtml(
        `<img src="${src}" alt="A" class="rt-img-sm x" style="a:b">`,
      ),
    ).toBe(`<img src="${src}" alt="A" class="rt-img-sm">`);
  });
});
