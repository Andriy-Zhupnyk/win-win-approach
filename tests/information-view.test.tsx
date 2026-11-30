import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { BodyFormat, InformationStatus } from "@prisma/client";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import { InformationView } from "@/components/information-view";
import type { LocalizedVersion } from "@/lib/information";

// The locale-aware Link pulls in next/navigation, which can't load outside
// Next; a plain anchor is enough for these assertions.
vi.mock("@/i18n/navigation", () => ({
  Link: (props: ComponentProps<"a"> & { href: string }) => <a {...props} />,
}));

const version: LocalizedVersion = {
  id: "v1",
  versionLabel: "GS 0.1",
  title: "General Statement",
  body: "First paragraph.\n\nSecond paragraph.",
  bodyFormat: BodyFormat.PLAIN,
  status: InformationStatus.ARCHIVED,
  publishedAt: new Date("2026-08-15T12:00:00Z"),
};

function renderView(
  isCurrent: boolean,
  overrides: Partial<LocalizedVersion> = {},
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <InformationView
        version={{ ...version, ...overrides }}
        isCurrent={isCurrent}
      />
    </NextIntlClientProvider>,
  );
}

describe("InformationView", () => {
  it("renders the title, paragraphs, label and publish date for current content", () => {
    renderView(true);
    expect(
      screen.getByRole("heading", { name: "General Statement" }),
    ).toBeInTheDocument();
    expect(screen.getByText("First paragraph.")).toBeInTheDocument();
    expect(screen.getByText("Second paragraph.")).toBeInTheDocument();
    expect(screen.getByText(/GS 0\.1/)).toHaveTextContent("August 15, 2026");
    expect(screen.queryByTestId("archived-banner")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Version history" }),
    ).toBeInTheDocument();
  });

  it("flags non-current content as archived", () => {
    renderView(false);
    expect(screen.getByTestId("archived-banner")).toHaveTextContent(
      "archived version (GS 0.1)",
    );
    expect(
      screen.getByRole("link", { name: "View the current version" }),
    ).toBeInTheDocument();
  });

  it("renders PLAIN bodies as text, never as HTML", () => {
    renderView(true, { body: "<b>not bold</b>\n\n<script>x</script>" });
    expect(screen.getByText("<b>not bold</b>")).toBeInTheDocument();
    expect(screen.queryByTestId("rich-content")).not.toBeInTheDocument();
  });

  it("renders HTML bodies inside the rich content scope", () => {
    renderView(true, {
      bodyFormat: BodyFormat.HTML,
      body: '<h2>Sub</h2><p class="rt-align-center">Hi <strong>there</strong></p>',
    });
    const scope = screen.getByTestId("rich-content");
    expect(scope).toHaveClass("rich-content");
    expect(scope.querySelector("h2")).toHaveTextContent("Sub");
    expect(scope.querySelector("p.rt-align-center strong")).toHaveTextContent(
      "there",
    );
  });

  it("sanitizes HTML bodies again on render (rows written by other paths)", () => {
    renderView(true, {
      bodyFormat: BodyFormat.HTML,
      body: '<p onclick="x()" style="color:red">ok</p><script>window.__x=1</script><iframe src="https://e.com"></iframe><a href="javascript:alert(1)">l</a><img src=x onerror="window.__x=1">',
    });
    const scope = screen.getByTestId("rich-content");
    expect(scope.innerHTML).toBe('<p>ok</p><a rel="noopener noreferrer">l</a>');
    expect(scope.querySelector("script, iframe, img")).toBeNull();
  });
});
