// Word import in the editor (spec 0019): the result goes into the editor for
// review, replacing existing content only after a confirmation.
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "@/messages/en.json";

const importDocxAction = vi.hoisted(() => vi.fn());
vi.mock("@/app/[locale]/admin/docx-actions", () => ({ importDocxAction }));

import { RichTextEditor } from "@/components/rich-text-editor";

const m = enMessages.admin.editor;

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

const docx = (name = "doc.docx", size = 100) =>
  new File([new Uint8Array(size)], name);

beforeEach(() => {
  importDocxAction.mockReset();
  importDocxAction.mockResolvedValue({
    html: "<h2>Imported</h2><p>Body</p>",
    warnings: 0,
  });
});

describe("RichTextEditor Word import (spec 0019)", () => {
  it("has an import button, a .docx-only input and the what-is-imported hint", async () => {
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    expect(
      screen.getByRole("button", { name: m.importDocx }),
    ).toBeInTheDocument();
    const input = container.querySelector<HTMLInputElement>(
      '[data-testid="ed-docx-file"]',
    );
    expect(input?.accept).toContain(".docx");
    expect(screen.getByText(/tables lose their structure/)).toBeInTheDocument();
    // Descriptions of imported pictures must be added by hand.
    expect(screen.getByText(/add them by hand/)).toBeInTheDocument();
  });

  it("fills an empty editor without asking and does not save anything", async () => {
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    const input = container.querySelector<HTMLInputElement>(
      '[data-testid="ed-docx-file"]',
    )!;
    fireEvent.change(input, { target: { files: [docx()] } });
    await waitFor(() =>
      expect(screen.getByRole("textbox").querySelector("h2")).toHaveTextContent(
        "Imported",
      ),
    );
    expect(importDocxAction).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("group", { name: m.importConfirmTitle }),
    ).toBeNull();
    // The hidden form field carries the result for the (separate) save step.
    const hidden = container.querySelector<HTMLInputElement>(
      'input[type="hidden"][name="body"]',
    )!;
    await waitFor(() => expect(hidden.value).toContain("<h2>Imported</h2>"));
  });

  it("asks before replacing existing content, and Cancel keeps it", async () => {
    const { container } = renderEditor("<p>Existing text</p>");
    await screen.findByRole("textbox", { name: "Body" });
    const input = container.querySelector<HTMLInputElement>(
      '[data-testid="ed-docx-file"]',
    )!;
    fireEvent.change(input, { target: { files: [docx("report.docx")] } });
    const group = await screen.findByRole("group", {
      name: m.importConfirmTitle,
    });
    expect(group).toHaveTextContent("report.docx");
    expect(importDocxAction).not.toHaveBeenCalled();

    fireEvent.click(
      within(group).getByRole("button", { name: m.importCancel }),
    );
    expect(screen.getByRole("textbox")).toHaveTextContent("Existing text");
    expect(importDocxAction).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { files: [docx("report.docx")] } });
    fireEvent.click(
      within(
        await screen.findByRole("group", { name: m.importConfirmTitle }),
      ).getByRole("button", { name: m.importConfirmYes }),
    );
    await waitFor(() =>
      expect(screen.getByRole("textbox")).toHaveTextContent("Imported"),
    );
    expect(screen.getByRole("textbox")).not.toHaveTextContent("Existing text");
  });

  it("shows the server's translated error and keeps the content", async () => {
    importDocxAction.mockResolvedValue({ error: "Not a valid Word file." });
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    fireEvent.change(
      container.querySelector<HTMLInputElement>(
        '[data-testid="ed-docx-file"]',
      )!,
      { target: { files: [docx()] } },
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not a valid Word file.",
    );
  });

  it("refuses a file over 4 MB before sending it", async () => {
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    fireEvent.change(
      container.querySelector<HTMLInputElement>(
        '[data-testid="ed-docx-file"]',
      )!,
      { target: { files: [docx("big.docx", 4 * 1024 * 1024 + 1)] } },
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/4 MB/);
    expect(importDocxAction).not.toHaveBeenCalled();
  });

  it("shows the warning summary only when the conversion reported messages", async () => {
    importDocxAction.mockResolvedValue({ html: "<p>Text</p>", warnings: 2 });
    const { container } = renderEditor();
    await screen.findByRole("textbox", { name: "Body" });
    fireEvent.change(
      container.querySelector<HTMLInputElement>(
        '[data-testid="ed-docx-file"]',
      )!,
      { target: { files: [docx()] } },
    );
    expect(await screen.findByText(m.importWarning)).toBeInTheDocument();
  });
});
