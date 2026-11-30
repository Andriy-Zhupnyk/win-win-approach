import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import enMessages from "@/messages/en.json";
import { RichTextEditor } from "@/components/rich-text-editor";

function renderEditor(defaultValue?: string) {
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

describe("RichTextEditor", () => {
  it("renders an accessible textbox with a translated toolbar", async () => {
    renderEditor();
    const textbox = await screen.findByRole("textbox", { name: "Body" });
    expect(textbox).toHaveAttribute("data-testid", "ed");
    expect(
      screen.getByRole("toolbar", { name: enMessages.admin.editor.toolbar }),
    ).toBeInTheDocument();
    for (const key of [
      "bold",
      "italic",
      "underline",
      "bulletList",
      "orderedList",
      "blockquote",
      "link",
      "alignLeft",
      "alignCenter",
      "alignRight",
      "alignJustify",
      "indent",
      "outdent",
      "clearFormatting",
      "undo",
      "redo",
    ] as const) {
      expect(
        screen.getByRole("button", { name: enMessages.admin.editor[key] }),
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("combobox", { name: enMessages.admin.editor.size }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: enMessages.admin.editor.color }),
    ).toBeInTheDocument();
  });

  it("loads sanitized content into the hidden field", async () => {
    const { container } = renderEditor(
      "<p>Hello <strong>there</strong></p><script>alert(1)</script>",
    );
    await screen.findByRole("textbox", { name: "Body" });
    await waitFor(() =>
      expect(screen.getByRole("textbox")).toHaveTextContent("Hello there"),
    );
    expect(screen.getByRole("textbox").querySelector("script")).toBeNull();
    const hidden = container.querySelector<HTMLInputElement>(
      'input[type="hidden"][name="body"]',
    );
    expect(hidden).not.toBeNull();
  });
});
