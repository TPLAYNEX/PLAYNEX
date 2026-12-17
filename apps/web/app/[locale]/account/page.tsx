import type { MemberRole, OrganizationStatus } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { logout } from "@/app/actions/auth";
import { Alert, Badge, buttonClass, Card, PageShell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getPlatformRole, requireUser } from "@/lib/auth";
import { AvatarUpload } from "./avatar-upload";
import { ProfileForm, type ProfileValues } from "./profile-form";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ club?: string; level?: string }>;
};

type Membership = {
  role: MemberRole;
  organizations: { id: string; name: string; slug: string; status: OrganizationStatus } | null;
};

const statusTone = { pending: "warning", active: "success", suspended: "danger" } as const;

export default async function AccountPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { club, level: levelSaved } = await searchParams;
  const { supabase, user } = await requireUser(locale, "/account");
  const t = await getTranslations("Account");
  const tStatus = await getTranslations("Status");
  const tRole = await getTranslations("Roles");

  const [{ data: profile }, { data: memberships }, { data: level }, platformRole] = await Promise.all([
    supabase
      .from("profiles")
      .select("username, display_name, first_name, avatar_url, country_code, dominant_hand, preferred_side, city, province, region, suspended_at, suspended_reason")
      .eq("id", user.id)
      .single(),
    supabase
      .from("organization_members")
      .select("role, organizations(id, name, slug, status)")
      .eq("user_id", user.id),
    supabase
      .from("player_sport_profiles")
      .select("level, matches_played, sports!inner(code)")
      .eq("user_id", user.id)
      .eq("sports.code", "padel")
      .maybeSingle(),
    getPlatformRole(supabase, user.id),
  ]);

  const clubs = ((memberships ?? []) as unknown as Membership[]).filter((m) => m.organizations);
  const numberFormat = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <PageShell title={t("title", { name: profile?.first_name ?? profile?.display_name ?? "" })} wide>
      <div className="space-y-6">
        {profile?.suspended_at ? (
          <Alert tone="error">
            {t("suspended")}
            {profile.suspended_reason ? ` ${profile.suspended_reason}` : ""}
          </Alert>
        ) : null}
        {club === "created" ? <Alert tone="success">{t("clubCreated")}</Alert> : null}
        {levelSaved === "saved" ? <Alert tone="success">{t("levelSaved")}</Alert> : null}

        <div className="flex flex-wrap items-center gap-3" data-testid="account-shortcuts">
          {platformRole ? (
            <Link href="/admin" className={buttonClass.primary}>
              {t("admin")}
            </Link>
          ) : null}
          <Link href="/account/bookings" className={buttonClass.primary}>
            {t("myBookings")}
          </Link>
          <Link href="/account/competitions" className={buttonClass.secondary}>
            {t("myCompetitions")}
          </Link>
          <Link href="/account/tasks" className={buttonClass.secondary}>
            {t("myTasks")}
          </Link>
          <Link href={{ pathname: "/matches", query: { tab: "mine" } }} className={buttonClass.secondary}>
            {t("myMatches")}
          </Link>
          <Link href={`/players/${user.id}`} className={buttonClass.secondary}>
            {t("myPlayerCard")}
          </Link>
          <Link href="/account/password" className={buttonClass.secondary}>
            {t("changePassword")}
          </Link>
          <form action={logout}>
            <button type="submit" className={buttonClass.secondary}>
              {t("logout")}
            </button>
          </form>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <h2 className="text-lg font-bold">{t("levelTitle")}</h2>
            {level ? (
              <>
                <p className="mt-3 text-5xl font-black" data-testid="player-level">
                  {numberFormat.format(Number(level.level))}
                </p>
                <p className="mt-2 text-sm text-muted">
                  {level.matches_played > 0 ? t("levelFromMatches") : t("levelSelfAssessed")}
                </p>
                {level.matches_played === 0 ? (
                  <Link href="/account/level" className={`${buttonClass.secondary} mt-4`}>
                    {t("redoLevel")}
                  </Link>
                ) : null}
              </>
            ) : (
              <>
                <p className="mt-2 text-sm text-muted">{t("noLevel")}</p>
                <Link href="/account/level" className={`${buttonClass.primary} mt-4`}>
                  {t("setLevel")}
                </Link>
              </>
            )}
          </Card>

          <Card>
            <h2 className="text-lg font-bold">{t("clubsTitle")}</h2>
            {clubs.length === 0 ? (
              <p className="mt-2 text-sm text-muted">{t("noClubs")}</p>
            ) : (
              <ul className="mt-3 divide-y divide-ink/10">
                {clubs.map((m) => (
                  <li key={m.organizations!.id} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <Link href={`/club/${m.organizations!.slug}`} className="font-semibold underline-offset-4 hover:underline">
                        {m.organizations!.name}
                      </Link>
                      <p className="text-xs text-muted">{tRole(m.role)}</p>
                    </div>
                    <Badge tone={statusTone[m.organizations!.status]}>{tStatus(m.organizations!.status)}</Badge>
                  </li>
                ))}
              </ul>
            )}
            {clubs.some((m) => m.organizations!.status === "pending") ? (
              <p className="mt-3 text-xs text-muted">{t("pendingHelp")}</p>
            ) : null}
            <Link href="/clubs/new" className={`${buttonClass.brand} mt-4`}>
              {t("registerClub")}
            </Link>
          </Card>
        </div>

        <Card id="perfil">
          <h2 className="text-lg font-bold">{t("profileTitle")}</h2>
          <div className="mt-4">
            <AvatarUpload
              userId={user.id}
              url={profile?.avatar_url ? supabase.storage.from("avatars").getPublicUrl(profile.avatar_url as string).data.publicUrl : null}
              initials={(profile?.display_name ?? profile?.first_name ?? profile?.username ?? "?").trim().slice(0, 1).toUpperCase()}
            />
          </div>
          <div className="mt-6">
            <ProfileForm
              locale={locale}
              initial={(profile ?? {}) as ProfileValues}
            />
          </div>
        </Card>

      </div>
    </PageShell>
  );
}
