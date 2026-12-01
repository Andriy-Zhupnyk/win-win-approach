// @vitest-environment node
//
// Conversion of .docx files for spec 0019: structure, images through a mocked
// storage module, hostile content, and the content checks that guard the
// converter. No database needed.
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storeImage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/image-storage", () => ({ storeImage }));

import {
  DOCX_STYLE_MAP,
  DocxImportError,
  importDocx,
  isSafeDocx,
} from "@/lib/docx-import";
import { DOCX_MAX_BYTES } from "@/lib/docx-limits";
import { IMAGE_MAX_BYTES, IMAGES_PER_BODY_MAX } from "@/lib/image-limits";
import { sanitizeRichText } from "@/lib/rich-text";
import { RT_ALIGN_CLASSES } from "@/lib/rich-text-constants";
import {
  buildAlignedDocx,
  buildDocx,
  buildStyledDocx,
  buildZip,
} from "./helpers/docx";
import { GIF, PNG } from "./helpers/images";

const fixture = (name: string) =>
  readFileSync(path.join(__dirname, "fixtures", "docx", name));

const ALLOWED_TAGS = new Set([
  "p",
  "h2",
  "h3",
  "strong",
  "em",
  "u",
  "ul",
  "ol",
  "li",
  "blockquote",
  "a",
  "br",
  "span",
  "img",
]);

function tagsOf(html: string): string[] {
  return [...html.matchAll(/<([a-z0-9]+)[\s>/]/gi)].map((m) =>
    m[1].toLowerCase(),
  );
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DocxImportError) return error.code;
    throw error;
  }
  return "no error";
}

let counter = 0;
beforeEach(() => {
  counter = 0;
  storeImage.mockReset();
  storeImage.mockImplementation(
    async () =>
      `/api/dev-images/image-${String(++counter).padStart(24, "a")}.png`,
  );
});

describe("importDocx: a structured document", () => {
  it("keeps headings, emphasis, lists, links and images in order", async () => {
    const { html } = await importDocx(fixture("structured.docx"));
    const order = [
      "<h2>Economic Policy Overview</h2>",
      "<h3>Background</h3>",
      "<strong>bold</strong>",
      "<em>italic</em>",
      "<u>underline</u>",
      "<h3>Details</h3>",
      "<ul><li>First bullet</li><li>Second bullet</li></ul>",
      "<ol><li>Step one</li><li>Step two</li></ol>",
      'href="https://example.org/page?a=1&amp;b=2"',
      "Before the image.",
      "<img ",
      "After the image.",
      "Closing paragraph.",
    ];
    let position = -1;
    for (const needle of order) {
      const next = html.indexOf(needle, position + 1);
      expect(next, `${needle} after position ${position}`).toBeGreaterThan(
        position,
      );
      position = next;
    }
  });

  it("outputs only allowlisted tags, no style/class noise, no data: URLs", async () => {
    for (const name of ["structured.docx", "messy.docx", "one-image.docx"]) {
      const { html } = await importDocx(fixture(name));
      for (const tag of tagsOf(html)) expect(ALLOWED_TAGS.has(tag)).toBe(true);
      expect(html).not.toMatch(
        /style=|mso-|data:|blob:|<font|<s>|<sup|<sub|<table/i,
      );
      // The only classes are the alignment ones (spec 0021).
      for (const [, value] of html.matchAll(/class="([^"]*)"/g)) {
        expect(RT_ALIGN_CLASSES).toContain(value);
      }
      // Idempotent: the shared sanitizer finds nothing left to remove.
      expect(sanitizeRichText(html)).toBe(html);
      // No empty wrappers.
      expect(html).not.toMatch(/<(p|a|strong|em|u|li)>\s*<\/\1>/);
    }
  });

  it("flattens tables to paragraphs and drops the hostile link target", async () => {
    const { html } = await importDocx(fixture("structured.docx"));
    expect(html).not.toMatch(/<t(able|r|d)/);
    expect(html).toContain("<p>A1</p><p>B1</p><p>A2</p><p>B2</p>");
    expect(html).not.toMatch(/javascript:/i);
    expect(html).toContain("hostile link");
    expect(html).not.toMatch(/<a rel="noopener noreferrer">/);
  });

  it("stores each image through the storage module and uses its URL", async () => {
    const { html } = await importDocx(fixture("structured.docx"));
    expect(storeImage).toHaveBeenCalledTimes(1);
    const [bytes, type] = storeImage.mock.calls[0];
    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(type).toEqual({ mime: "image/png", ext: "png" });
    expect(html).toMatch(
      /<img alt="Alt red" src="\/api\/dev-images\/image-a{23}1\.png" loading="lazy" decoding="async" \/>/,
    );
  });
});

describe("importDocx: a messy document", () => {
  it("drops direct formatting, empty paragraphs and footnote artifacts", async () => {
    const { html } = await importDocx(fixture("messy.docx"));
    expect(html).toContain("<strong>FAKE TITLE (no heading style)</strong>");
    expect(html).toContain(
      "<strong>Text split into many runs with identical bold.</strong>",
    );
    expect(html).toContain("Line one<br />Line two after break");
    // Nested lists survive.
    expect(html).toContain(
      "<ul><li>Level 1 item<ul><li>Level 2 item<ul><li>Level 3 item</li></ul></li>",
    );
    // Headings from the style map: Title/H1 -> h2, H2-H4 -> h3.
    expect(html).toContain("<h3>Heading 2 used</h3>");
    expect(html).toContain("<h3>Heading 4 and deeper</h3>");
    expect(html).toContain("<h2>Title style</h2>");
    // Empty paragraphs, "[1]" reference and the footnote list are gone.
    expect(html).not.toMatch(/<p>(\s|&nbsp;)*<\/p>/);
    expect(html).not.toContain("[1]");
    expect(html).not.toContain("The footnote text");
    // Mail link keeps its href.
    expect(html).toContain('<a href="mailto:a@example.org"');
    // Inline images stay inside their paragraph, in order.
    expect(html).toMatch(/<img alt="Alt green"[^>]*><\/p>/);
    expect(html).toMatch(
      /Heading by style override <\/strong><img alt="Alt blue"[^>]*> inline image in text\./,
    );
    expect(storeImage).toHaveBeenCalledTimes(2);
  });
});

describe("importDocx: refusals", () => {
  it("accepts a real minimal document; nothing is stored without images", async () => {
    const { html } = await importDocx(buildDocx([]));
    expect(html).toBe("<p>Generated text</p>");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("refuses anything that is not a real .docx, whatever its name", async () => {
    const cases: Buffer[] = [
      Buffer.from("just some text, named .docx"),
      Buffer.from("%PDF-1.7 fake"),
      PNG,
      // A ZIP without the Word parts (e.g. a plain archive or an .xlsx).
      buildZip([{ name: "hello.txt", data: Buffer.from("hi") }]),
      buildZip([
        { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
        { name: "xl/workbook.xml", data: Buffer.from("<workbook/>") },
      ]),
      // Truncated real document.
      fixture("structured.docx").subarray(0, 4000),
    ];
    for (const bytes of cases) {
      expect(await codeOf(importDocx(bytes))).toBe("notDocx");
    }
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("refuses an empty buffer and a file over 4 MB", async () => {
    expect(await codeOf(importDocx(Buffer.alloc(0)))).toBe("missing");
    expect(await codeOf(importDocx(Buffer.alloc(DOCX_MAX_BYTES + 1)))).toBe(
      "tooLarge",
    );
  });

  it("refuses a zip bomb before converting: huge declared or real expansion", async () => {
    const bomb = Buffer.alloc(60 * 1024 * 1024); // compresses to ~60 KB
    const declaredHuge = buildDocx([], [{ name: "word/big.bin", data: bomb }]);
    expect(declaredHuge.length).toBeLessThan(DOCX_MAX_BYTES);
    expect(isSafeDocx(declaredHuge)).toBe(false);
    expect(await codeOf(importDocx(declaredHuge))).toBe("notDocx");

    // The header lies about the size: the real stream is much larger.
    const lying = buildDocx(
      [],
      [
        {
          name: "word/big.bin",
          data: Buffer.alloc(5_000_000),
          declaredSize: 10,
        },
      ],
    );
    expect(isSafeDocx(lying)).toBe(false);
    expect(await codeOf(importDocx(lying))).toBe("notDocx");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("refuses an image over 3 MB and a non-image picture, uploading nothing", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(IMAGE_MAX_BYTES)]);
    expect(await codeOf(importDocx(buildDocx([PNG, big])))).toBe(
      "imageTooLarge",
    );
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect(await codeOf(importDocx(buildDocx([PNG, svg])))).toBe("imageType");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("allows exactly 20 images and refuses 21 before uploading any", async () => {
    const twenty = await importDocx(
      buildDocx(Array.from({ length: IMAGES_PER_BODY_MAX }, () => GIF)),
    );
    expect(twenty.html.match(/<img /g)).toHaveLength(IMAGES_PER_BODY_MAX);
    expect(storeImage).toHaveBeenCalledTimes(IMAGES_PER_BODY_MAX);

    storeImage.mockClear();
    expect(
      await codeOf(
        importDocx(
          buildDocx(Array.from({ length: IMAGES_PER_BODY_MAX + 1 }, () => GIF)),
        ),
      ),
    ).toBe("tooManyImages");
    expect(storeImage).not.toHaveBeenCalled();
  });

  it("reports a storage failure as uploadFailed", async () => {
    storeImage.mockRejectedValue(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await codeOf(importDocx(buildDocx([PNG])))).toBe("uploadFailed");
    spy.mockRestore();
  });

  it("never leaks a hostile URL even if storage returned one", async () => {
    storeImage.mockResolvedValue('data:image/png;base64,AAAA" onerror="x');
    const { html } = await importDocx(buildDocx([PNG, PNG]));
    expect(html).not.toMatch(/<img|data:|onerror/);
  });
});

describe("importDocx: custom paragraph styles", () => {
  it("keeps a custom style that is bold by definition only, without a warning", async () => {
    const styles =
      '<w:style w:type="paragraph" w:styleId="Question"><w:name w:val="Question"/>' +
      '<w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style>';
    const body =
      '<w:p><w:pPr><w:pStyle w:val="Question"/></w:pPr><w:r><w:t>Why?</w:t></w:r></w:p>' +
      "<w:p><w:r><w:t>Because.</w:t></w:r></w:p>";
    const { html, warnings } = await importDocx(buildStyledDocx(body, styles));
    expect(html).toBe("<p><strong>Why?</strong></p><p>Because.</p>");
    expect(warnings).toBe(0);
  });
});

describe("importDocx: paragraph alignment (spec 0021)", () => {
  it("turns justified, centered and right paragraphs into the existing classes", async () => {
    const { html } = await importDocx(
      buildAlignedDocx([
        { text: "Both", jc: "both" },
        { text: "Distributed", jc: "distribute" },
        { text: "Middle", jc: "center" },
        { text: "Right", jc: "right" },
        { text: "End", jc: "end" },
      ]),
    );
    expect(html).toBe(
      '<p class="rt-align-justify">Both</p>' +
        '<p class="rt-align-justify">Distributed</p>' +
        '<p class="rt-align-center">Middle</p>' +
        '<p class="rt-align-right">Right</p>' +
        '<p class="rt-align-right">End</p>',
    );
  });

  it("adds no class for left, start or unspecified alignment", async () => {
    const { html } = await importDocx(
      buildAlignedDocx([
        { text: "Left", jc: "left" },
        { text: "Start", jc: "start" },
        { text: "Plain" },
        { text: "Unknown", jc: "thaiDistribute" },
      ]),
    );
    expect(html).toBe("<p>Left</p><p>Start</p><p>Plain</p><p>Unknown</p>");
  });

  it("keeps an explicit alignment on headings", async () => {
    const { html } = await importDocx(
      buildAlignedDocx([
        { text: "Title", style: "Heading1", jc: "center" },
        { text: "Sub", style: "Heading2", jc: "both" },
        { text: "Plain heading", style: "Heading2" },
        { text: "Next", style: "Heading1", jc: "right" },
      ]),
    );
    expect(html).toBe(
      '<h2 class="rt-align-center">Title</h2>' +
        '<h3 class="rt-align-justify">Sub</h3>' +
        "<h3>Plain heading</h3>" +
        '<h2 class="rt-align-right">Next</h2>',
    );
  });

  it("keeps the Question style bold together with its alignment", async () => {
    const { html, warnings } = await importDocx(
      buildAlignedDocx([
        { text: "Why?", style: "Question", jc: "both" },
        { text: "Centered?", style: "Question", jc: "center" },
        { text: "Plain?", style: "Question" },
        { text: "Because.", jc: "both", bold: true },
      ]),
    );
    expect(html).toBe(
      '<p class="rt-align-justify"><strong>Why?</strong></p>' +
        '<p class="rt-align-center"><strong>Centered?</strong></p>' +
        "<p><strong>Plain?</strong></p>" +
        '<p class="rt-align-justify"><strong>Because.</strong></p>',
    );
    expect(warnings).toBe(0);
  });

  it("emits only allowlisted alignment classes and no inline styles", async () => {
    const { html } = await importDocx(
      buildAlignedDocx([
        { text: "A", jc: "both" },
        { text: "B", style: "Heading1", jc: "center" },
        { text: "C", style: "Question", jc: "right" },
      ]),
    );
    expect(html).not.toMatch(/style=/);
    expect(html).not.toContain("::");
    expect(sanitizeRichText(html)).toBe(html);
  });

  it("drops an aligned whitespace-only paragraph like any other empty one", async () => {
    const { html } = await importDocx(
      buildAlignedDocx([{ text: "   ", jc: "both" }, { text: "x" }]),
    );
    expect(html).toBe("<p>x</p>");
  });
});

describe("style map", () => {
  it("maps English and Ukrainian heading styles and keeps underline", () => {
    const map = DOCX_STYLE_MAP.join("\n");
    for (const name of [
      "Title",
      "Heading 1",
      "Heading 4",
      "Назва",
      "Заголовок 1",
      "Заголовок 3",
    ]) {
      expect(map).toContain(`style-name='${name}'`);
    }
    expect(DOCX_STYLE_MAP).toContain("u => u");
  });
});
