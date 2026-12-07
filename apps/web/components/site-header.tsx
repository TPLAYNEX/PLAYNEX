import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { buttonClass } from "./ui";

export async function SiteHeader() {
  const t = await getTranslations("Nav");
  const locale = await getLocale();
  const otherLocale = locale === "es" ? "en" : "es";
  const { user } = await getUser();

  return (
    <header className="border-b border-ink/10 bg-paper">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="shrink-0" aria-label="PLAYNEX">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático del logo */}
          <img src="/brand/playnex-logo.svg" alt="PLAYNEX" width={150} height={30} className="h-7 w-auto" />
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          <Link href="/clubs" className="hidden font-semibold hover:text-petrol sm:inline">
            {t("clubs")}
          </Link>
          <Link href="/tournaments" className="font-semibold hover:text-petrol">
            {t("tournaments")}
          </Link>
          <Link href="/rankings" className="hidden font-semibold hover:text-petrol md:inline">
            {t("rankings")}
          </Link>
          {user ? (
            <Link href="/matches" className="font-semibold hover:text-petrol">
              {t("matches")}
            </Link>
          ) : null}
          {user ? (
            <Link href="/vision" className="font-semibold text-brand-dark hover:text-petrol">
              {t("vision")}
            </Link>
          ) : null}
          <Link href="/" locale={otherLocale} className="font-medium text-muted hover:text-ink">
            {otherLocale.toUpperCase()}
          </Link>
          {user ? (
            <Link href="/account" className={buttonClass.secondary}>
              {t("account")}
            </Link>
          ) : (
            <>
              <Link href="/login" className="font-semibold hover:underline">
                {t("login")}
              </Link>
              <Link href="/signup" className={buttonClass.primary}>
                {t("signup")}
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
