import { describe, expect, it } from "vitest";
import { isRichTextEmpty, sanitizeRichText } from "@/lib/rich-text";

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
