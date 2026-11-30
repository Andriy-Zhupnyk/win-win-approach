import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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

describe("RichTextEditor images (spec 0018)", () => {
  const src = "/api/dev-images/image-0123456789abcdef01234567.png";

  it("has an Insert image button and a hidden image file input", async () => {
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    expect(
      screen.getByRole("button", {
        name: enMessages.admin.editor.insertImage,
      }),
    ).toBeInTheDocument();
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    expect(input?.accept).toBe("image/png,image/jpeg,image/webp,image/gif");
  });

  it("keeps images from the allowed host and drops others", async () => {
    const { container } = renderEditor(
      `<p>a</p><img src="${src}" alt="Chart"><img src="https://evil.example/x.png" alt="x"><img src="data:image/png;base64,AAAA" alt="d">`,
    );
    await screen.findByRole("textbox", { name: "Body" });
    await waitFor(() =>
      expect(screen.getByRole("textbox").querySelectorAll("img")).toHaveLength(
        1,
      ),
    );
    expect(
      screen.getByRole("textbox").querySelector("img")?.getAttribute("alt"),
    ).toBe("Chart");
    expect(container).toBeTruthy();
  });

  it("requires alt text before uploading", async () => {
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array([1, 2, 3])], "photo.png", {
      type: "image/png",
    });
    fireEvent.change(input, { target: { files: [file] } });
    const group = await screen.findByRole("group", {
      name: enMessages.admin.editor.imageDialog,
    });
    fireEvent.click(
      within(group).getByRole("button", {
        name: enMessages.admin.editor.imageInsert,
      }),
    );
    expect(
      await screen.findByText(enMessages.admin.editor.imageAltRequired),
    ).toBeInTheDocument();
  });

  it("refuses a file over 3 MB without opening the dialog", async () => {
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const big = new File([new Uint8Array(3 * 1024 * 1024 + 1)], "big.png", {
      type: "image/png",
    });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/3 MB/);
    expect(
      screen.queryByRole("group", {
        name: enMessages.admin.editor.imageDialog,
      }),
    ).toBeNull();
  });
});
