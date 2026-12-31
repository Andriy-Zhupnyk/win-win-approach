import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { logoutAction } from "@/lib/actions/session-actions";
import { LocaleSwitcher } from "@/components/locale-switcher";

// Role-appropriate navigation (spec 0003): visitors see login/register,
// logged-in users see their account + logout, and only admins see the
// "Admin" link. This is a convenience/UX concern only — it is not a
// security boundary; `/admin` and `/account` are enforced by
// middleware.ts + lib/rbac.ts regardless of what this nav renders.
//
// Spec 0004: every label is translated, and the locale switcher is
// rendered here so it's visible on every page. Uses the awaitable
// `getTranslations`/`getLocale` (not the `useTranslations`/`useLocale`
// hooks) because this is an `async function` component — `eslint-
// plugin-react-hooks` flags hook calls there even though next-intl
// supports it, so the async APIs sidestep that without disabling the rule.
// Spec 0016: the links wrap onto a second row on narrow screens (CSS only),
// and every interactive item is at least 40px tall below the `sm` breakpoint.
const TAP = "inline-flex min-h-10 items-center sm:min-h-0";

export async function SiteNav() {
  const session = await auth();
  const user = session?.user;
  const common = await getTranslations("common");
  const t = await getTranslations("nav");
  const locale = await getLocale();

  return (
    <nav className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-zinc-200 px-4 py-2 text-sm sm:px-6 sm:py-3 dark:border-zinc-800">
      <Link
        href="/"
        className={`${TAP} font-semibold text-zinc-900 dark:text-zinc-50`}
      >
        {common("siteName")}
      </Link>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-0">
        <Link href="/discussion" className={TAP}>
          {t("discussion")}
        </Link>
        <Link href="/simulation" className={TAP}>
          {t("simulation")}
        </Link>
        {user ? (
          <>
            <span className="min-w-0 text-zinc-500 [overflow-wrap:anywhere] dark:text-zinc-400">
              {user.name ?? user.email}
            </span>
            {can(session, ["MEMBER", "EXPERT"]) ? (
              <Link href="/proposals" className={TAP}>
                {t("proposals")}
              </Link>
            ) : null}
            <Link href="/account" className={TAP}>
              {t("account")}
            </Link>
            {can(session, ["ADMIN"]) ? (
              <Link href="/admin" className={TAP}>
                {t("admin")}
              </Link>
            ) : null}
            <form action={logoutAction}>
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className={`${TAP} underline`}>
                {t("logout")}
              </button>
            </form>
          </>
        ) : (
          <>
            <Link href="/login" className={TAP}>
              {t("login")}
            </Link>
            <Link href="/register" className={TAP}>
              {t("register")}
            </Link>
          </>
        )}
        <LocaleSwitcher />
      </div>
    </nav>
  );
}
