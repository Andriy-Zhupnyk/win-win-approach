import { describe, expect, it } from "vitest";
import {
  countImages,
  isRichTextEmpty,
  sanitizeRichText,
} from "@/lib/rich-text";

describe("sanitizeRichText", () => {
  it("keeps the allowlisted tags and classes", () => {
    const html =
      '<h2 class="rt-align-center">T</h2><p class="rt-indent-2 rt-align-right">a <strong>b</strong> <em>c</em> <u>d</u> <span class="rt-color-red rt-size-lg">e</span></p><ul><li>x</li></ul><ol><li>y</li></ol><blockquote><p>q</p></blockquote><p>l<br />m</p>';
    expect(sanitizeRichText(html)).toBe(html);
  });

  it("removes scripts, handlers, iframes, styles and unknown tags", () => {
    const out = sanitizeRichText(
      '<p onclick="x()" style="color:red">hi</p><script>alert(1)</script><iframe src="https://e.com"></iframe><style>p{}</style><img src=x onerror=alert(1)><object data="x"></object><div>d</div>',
    );
    expect(out).toBe("<p>hi</p>d");
    expect(out).not.toMatch(/script|onclick|onerror|style|iframe|<img/i);
  });

  it("allows only http, https and mailto links and forces rel", () => {
    expect(
      sanitizeRichText('<a href="https://e.com" target="_blank">x</a>'),
    ).toBe('<a href="https://e.com" rel="noopener noreferrer">x</a>');
    expect(sanitizeRichText('<a href="mailto:a@b.c" rel="opener">x</a>')).toBe(
      '<a href="mailto:a@b.c" rel="noopener noreferrer">x</a>',
    );
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "//evil.example",
    ]) {
      const out = sanitizeRichText(`<a href="${href}">x</a>`);
      expect(out).not.toMatch(/href=/);
    }
  });

  it("drops unknown classes but keeps fixed ones", () => {
    expect(
      sanitizeRichText('<p class="MsoNormal rt-align-center evil">x</p>'),
    ).toBe('<p class="rt-align-center">x</p>');
    expect(sanitizeRichText('<span class="rt-color-pink">x</span>')).toBe(
      "<span>x</span>",
    );
    expect(sanitizeRichText('<strong class="rt-color-red">x</strong>')).toBe(
      "<strong>x</strong>",
    );
  });

  it("is idempotent", () => {
    const hostile =
      '<p class="rt-align-center x" style="a:b"><a href="javascript:1">l</a><script>1</script><b>b</b></p>';
    const once = sanitizeRichText(hostile);
    expect(sanitizeRichText(once)).toBe(once);
  });
});

describe("isRichTextEmpty", () => {
  it("treats markup-only bodies as empty", () => {
    expect(isRichTextEmpty("")).toBe(true);
    expect(isRichTextEmpty("<p></p>")).toBe(true);
    expect(isRichTextEmpty("<p>&nbsp;</p><p><br></p>")).toBe(true);
    expect(isRichTextEmpty("<p>x</p>")).toBe(false);
  });
});

describe("sanitizeRichText images (spec 0018)", () => {
  const local = "/api/dev-images/image-0123456789abcdef01234567.png";

  it("keeps an img from the allowed host with alt, lazy loading and a size class", () => {
    expect(
      sanitizeRichText(`<img src="${local}" alt="A chart" class="rt-img-md">`),
    ).toBe(
      `<img src="${local}" alt="A chart" class="rt-img-md" loading="lazy" decoding="async" />`,
    );
  });

  it("strips external, data:, blob:, javascript: and protocol-relative sources", () => {
    for (const src of [
      "https://evil.example/a.png",
      "http://evil.example/a.png",
      "//evil.example/a.png",
      "data:image/png;base64,AAAA",
      "blob:https://example.org/1",
      "javascript:alert(1)",
      "file:///C:/x.png",
      "/some/other/path.png",
      "",
    ]) {
      expect(sanitizeRichText(`<p>a</p><img src="${src}" alt="x">`), src).toBe(
        "<p>a</p>",
      );
    }
    expect(sanitizeRichText('<img alt="no source">')).toBe("");
  });

  it("drops unknown attributes and classes and caps the alt text", () => {
    const out = sanitizeRichText(
      `<img src="${local}" alt="${"x".repeat(300)}" class="evil rt-img-sm" style="x:y" onerror="a()" width="9999" srcset="https://e.com/a.png 2x" title="t">`,
    );
    expect(out).toContain('class="rt-img-sm"');
    expect(out).not.toMatch(/evil|style|onerror|width|srcset|title/);
    expect(out.match(/alt="(x+)"/)?.[1]).toHaveLength(200);
  });

  it("keeps text and images in order and is idempotent", () => {
    const html = `<p>one</p><img src="${local}" alt="a"><p>two</p><img src="${local}" alt="b">`;
    const once = sanitizeRichText(html);
    expect(once.indexOf("one")).toBeLessThan(once.indexOf('alt="a"'));
    expect(once.indexOf('alt="a"')).toBeLessThan(once.indexOf("two"));
    expect(once.indexOf("two")).toBeLessThan(once.indexOf('alt="b"'));
    expect(sanitizeRichText(once)).toBe(once);
  });

  it("counts images in sanitized html", () => {
    expect(countImages("<p>x</p>")).toBe(0);
    expect(
      countImages(sanitizeRichText(`<img src="${local}" alt="a">`.repeat(3))),
    ).toBe(3);
  });
});

describe("sanitizeRichText images with a configured Blob host", () => {
  it("allows only that host", async () => {
    const { isAllowedImageSrc } = await import("@/lib/image-url");
    const host = "abc.public.blob.vercel-storage.com";
    expect(isAllowedImageSrc(`https://${host}/information/a.png`, host)).toBe(
      true,
    );
    expect(isAllowedImageSrc("https://evil.example/a.png", host)).toBe(false);
  });
});
