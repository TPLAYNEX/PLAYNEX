import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getPlatformRole, getUser } from "@/lib/auth";
import { AccountMenu } from "./account-menu";
import { PlayMenu } from "./play-menu";
import { buttonClass } from "./ui";

export async function SiteHeader() {
  const t = await getTranslations("Nav");
  const { supabase, user } = await getUser();
  // Las cuentas de club no ven el ranking (es para jugadores) y no necesitan «Registrar mi club»
  let clubMember = false;
  let unread = 0;
  let isAdmin = false;
  let avatarUrl: string | null = null;
  if (user) {
    // Foto de perfil opcional en el botón de la cuenta
    const { data: me } = await supabase.from("profiles").select("avatar_url").eq("id", user.id).maybeSingle();
    if (me?.avatar_url) avatarUrl = supabase.storage.from("avatars").getPublicUrl(me.avatar_url as string).data.publicUrl;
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
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 sm:px-6 sm:py-4">
        <Link href="/" className="shrink-0" aria-label="GNOHUB">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático del logo */}
          <img src="/brand/gnohub-logo-negativo.svg" alt="GNOHUB" width={150} height={30} className="h-7 w-auto" />
        </Link>
        {/* Menú: Jugar (desplegable), Buscar, Vision, Registrar club y Mi cuenta. En el móvil, casi todo pasa a la barra inferior */}
        <nav className="flex min-w-0 flex-wrap items-center justify-end gap-3 text-sm sm:gap-4">
          <div className="hidden md:block">
            <PlayMenu showRanking={!clubMember} />
          </div>
          <Link href="/search" className="inline-flex shrink-0 items-center gap-1 font-semibold hover:text-petrol" data-testid="search-link">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <span className="hidden md:inline">{t("search")}</span>
          </Link>
          {user ? (
            <Link href="/vision" className="hidden shrink-0 font-semibold text-brand-dark hover:text-petrol md:inline">
              {t("vision")}
            </Link>
          ) : null}
          {user ? (
            <Link href="/academy" className="hidden shrink-0 font-semibold hover:text-petrol md:inline" data-testid="academy-link">
              {t("academy")}
            </Link>
          ) : null}
          {!clubMember ? (
            <Link href="/clubs/new" className="hidden shrink-0 rounded-full md:inline bg-mist px-3 py-1.5 font-bold text-brand-dark ring-1 ring-brand/40 hover:bg-brand/20" data-testid="register-club-link">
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
            <AccountMenu isAdmin={isAdmin} userId={user.id} avatarUrl={avatarUrl} />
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
