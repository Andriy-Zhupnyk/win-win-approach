// Editing the description (alt) of an image already in the editor, and the
// editor-only "no description" flag (spec 0019).
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { RichTextEditor } from "@/components/rich-text-editor";
import { IMAGE_ALT_MAX_LENGTH } from "@/lib/image-limits";
import enMessages from "@/messages/en.json";

const m = enMessages.admin.editor;
const src = "/api/dev-images/image-0123456789abcdef01234567.png";

function renderEditor(defaultValue: string) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <RichTextEditor
        name="body"
        label="Body"
        defaultValue={defaultValue}
        testId="ed"
      />
    </NextIntlClientProvider>,
  );
}

async function ready() {
  const textbox = await screen.findByRole("textbox", { name: "Body" });
  await waitFor(() => expect(textbox.querySelector("img")).not.toBeNull());
  return textbox as HTMLElement & { editor: Editor };
}

function selectFirstImage(textbox: HTMLElement & { editor: Editor }) {
  let imagePos = -1;
  textbox.editor.state.doc.descendants((node, pos) => {
    if (imagePos < 0 && node.type.name === "image") imagePos = pos;
  });
  act(() => {
    textbox.editor.commands.setNodeSelection(imagePos);
  });
}

const hiddenValue = (container: HTMLElement) =>
  container.querySelector<HTMLInputElement>(
    'input[type="hidden"][name="body"]',
  )!.value;

describe("RichTextEditor image description (spec 0019)", () => {
  it("shows no description panel until an image is selected", async () => {
    renderEditor(`<p>a</p><img src="${src}" alt="Chart">`);
    const textbox = await ready();
    expect(screen.queryByRole("group", { name: m.imageEditDialog })).toBeNull();
    selectFirstImage(textbox);
    expect(
      await screen.findByRole("group", { name: m.imageEditDialog }),
    ).toBeInTheDocument();
  });

  it("adds a description to an image with an empty alt and stores it", async () => {
    const { container } = renderEditor(`<p>a</p><img src="${src}" alt="">`);
    const textbox = await ready();
    selectFirstImage(textbox);
    const input = await screen.findByLabelText(m.imageEditAlt);
    expect(input).toHaveValue("");
    fireEvent.change(input, { target: { value: "  A red square " } });
    fireEvent.click(screen.getByRole("button", { name: m.imageEditApply }));
    await waitFor(() =>
      expect(hiddenValue(container)).toContain('alt="A red square"'),
    );
    expect(textbox.querySelector("img")?.getAttribute("alt")).toBe(
      "A red square",
    );
  });

  it("edits an existing description and applies it with Enter without submitting the form", async () => {
    const { container } = renderEditor(`<p>a</p><img src="${src}" alt="Old">`);
    const textbox = await ready();
    selectFirstImage(textbox);
    const input = await screen.findByLabelText(m.imageEditAlt);
    expect(input).toHaveValue("Old");
    fireEvent.change(input, { target: { value: "New description" } });
    const notPrevented = fireEvent.keyDown(input, { key: "Enter" });
    expect(notPrevented).toBe(false);
    await waitFor(() =>
      expect(hiddenValue(container)).toContain('alt="New description"'),
    );
    expect(hiddenValue(container)).not.toContain("Old");
  });

  it("limits the description to the same length as the insert dialog", async () => {
    renderEditor(`<p>a</p><img src="${src}" alt="">`);
    const textbox = await ready();
    selectFirstImage(textbox);
    const input = await screen.findByLabelText(m.imageEditAlt);
    expect(input).toHaveAttribute("maxlength", String(IMAGE_ALT_MAX_LENGTH));
    expect(IMAGE_ALT_MAX_LENGTH).toBe(200);
    // A longer value (e.g. set programmatically) is cut on apply.
    fireEvent.change(input, { target: { value: "x".repeat(260) } });
    fireEvent.click(screen.getByRole("button", { name: m.imageEditApply }));
    await waitFor(() =>
      expect(
        textbox.editor.getJSON().content?.find((n) => n.type === "image")?.attrs
          ?.alt,
      ).toBe("x".repeat(IMAGE_ALT_MAX_LENGTH)),
    );
  });

  it("flags an image without a description in the editor only", async () => {
    const { container } = renderEditor(
      `<p>a</p><img src="${src}" alt=""><img src="${src}" alt="Described">`,
    );
    const textbox = await ready();
    const images = textbox.querySelectorAll("img");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveClass("rt-img-no-alt");
    expect(images[1]).not.toHaveClass("rt-img-no-alt");
    expect(textbox.querySelectorAll(".rt-img-no-alt-label")).toHaveLength(1);
    expect(textbox.querySelector(".rt-img-no-alt-label")).toHaveTextContent(
      m.imageNoAlt,
    );

    // Neither the stored field nor getHTML() carries the flag.
    const html = textbox.editor.getHTML();
    for (const output of [html, hiddenValue(container)]) {
      expect(output).not.toContain("rt-img-no-alt");
      expect(output).not.toContain(m.imageNoAlt);
    }
    expect(html).toContain('alt=""');
    expect(html).toMatch(/<img src="[^"]+" alt="">/);
  });

  it("removes the flag once a description is added", async () => {
    renderEditor(`<p>a</p><img src="${src}" alt="">`);
    const textbox = await ready();
    selectFirstImage(textbox);
    fireEvent.change(await screen.findByLabelText(m.imageEditAlt), {
      target: { value: "Now described" },
    });
    fireEvent.click(screen.getByRole("button", { name: m.imageEditApply }));
    await waitFor(() =>
      expect(textbox.querySelector("img")).not.toHaveClass("rt-img-no-alt"),
    );
    expect(textbox.querySelector(".rt-img-no-alt-label")).toBeNull();
  });
});
