import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getPlatformRole, getUser } from "@/lib/auth";
import { AccountMenu } from "./account-menu";
import { buttonClass } from "./ui";

export async function SiteHeader() {
  const t = await getTranslations("Nav");
  const locale = await getLocale();
  const otherLocale = locale === "es" ? "en" : "es";
  const { supabase, user } = await getUser();
  // Las cuentas de club no ven el ranking (es para jugadores) y no necesitan «Registrar mi club»
  let clubMember = false;
  let unread = 0;
  let isAdmin = false;
  if (user) {
    const [{ data: kind }, { count }, role] = await Promise.all([
      supabase.rpc("my_account_kind"),
      supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
      getPlatformRole(supabase, user.id),
    ]);
    isAdmin = Boolean(role);
    clubMember = Boolean(((kind ?? []) as { club_member: boolean }[])[0]?.club_member);
    unread = count ?? 0;
  }

  return (
    <header className="sticky top-0 z-30 border-b border-brand/15 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="shrink-0" aria-label="PLAYNEX">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático del logo */}
          <img src="/brand/playnex-logo-negativo.svg" alt="PLAYNEX" width={150} height={30} className="h-7 w-auto" />
        </Link>
        <nav className="flex min-w-0 items-center gap-3 text-sm">
          <div className="flex min-w-0 items-center gap-3 overflow-x-auto">
          <Link href="/clubs" className="shrink-0 font-semibold hover:text-petrol">
            {t("bookings")}
          </Link>
          <Link href="/play" className="shrink-0 font-semibold hover:text-petrol">
            {t("play")}
          </Link>
          <Link href="/competitions" className="shrink-0 font-semibold hover:text-petrol">
            {t("competitions")}
          </Link>
          {!clubMember ? (
            <Link href="/rankings" className="shrink-0 font-semibold hover:text-petrol">
              {t("rankings")}
            </Link>
          ) : null}
          {user ? (
            <Link href="/vision" className="shrink-0 font-semibold text-brand-dark hover:text-petrol">
              {t("vision")}
            </Link>
          ) : null}
          </div>
          <Link href="/" locale={otherLocale} className="font-medium text-muted hover:text-ink">
            {otherLocale.toUpperCase()}
          </Link>
          {!clubMember ? (
            <Link href="/clubs/new" className="shrink-0 rounded-full bg-mist px-3 py-1.5 font-bold text-brand-dark ring-1 ring-brand/40 hover:bg-brand/20" data-testid="register-club-link">
              {t("registerClub")}
            </Link>
          ) : null}
          {user ? (
            <Link href="/account/notifications" className="relative shrink-0 font-semibold hover:text-petrol" aria-label={t("notifications")}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M10 20a2 2 0 0 0 4 0" strokeLinecap="round" />
              </svg>
              {unread ? (
                <span className="absolute -right-2 -top-2 rounded-full bg-brand px-1.5 text-[10px] font-black text-brand-ink" data-testid="unread-count">
                  {unread > 9 ? "9+" : unread}
                </span>
              ) : null}
            </Link>
          ) : null}
          {user ? (
            <AccountMenu isAdmin={isAdmin} userId={user.id} />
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
