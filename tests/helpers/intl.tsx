import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";

// Renders a client component with the real message files (spec 0024 tests).
const MESSAGES = { en, uk } as const;

export function renderWithIntl(
  ui: ReactElement,
  locale: keyof typeof MESSAGES = "en",
  messages: Record<string, unknown> = MESSAGES[locale],
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}
