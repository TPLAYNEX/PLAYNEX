import { formatMoney } from "@playnex/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { canOrganize, TournamentTabs } from "@/components/tournament-tabs";
import { createClient } from "@/lib/supabase/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { withdrawTeam } from "@/app/actions/tournaments";
import { RegisterTeamForm } from "@/components/tournament-forms";
import { ReportLink } from "@/components/report-link";
import { CategoryDraw } from "@/components/tournament-view";
import { Badge, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { categoryLineValues, registrationOpen, slotText, type Slot, type TournamentView } from "@/lib/tournaments";

type Props = { params: Promise<{ locale: string; id: string }> };

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { tour: null, user: null };
  const { supabase, user } = await getUser();
  const { data } = await supabase.rpc("get_tournament", { p_tournament_id: id });
  return { tour: data as TournamentView | null, user };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { tour } = await load(id);
  return tour ? { title: `${tour.name} · ${tour.club_name} · PuntoLab` } : {};
}

export default async function TournamentPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { tour, user } = await load(id);
  if (!tour) notFound();
  const t = await getTranslations("Tournaments");
  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const df = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const supabase = await createClient();
  const organizer = await canOrganize(supabase, user?.id ?? null, tour.organization_id);
  const [{ data: imgRow }, { data: slotRows }] = await Promise.all([
    supabase.from("tournaments").select("image_path").eq("id", tour.id).maybeSingle(),
    supabase.from("tournament_time_slots").select("id, label, starts_at, ends_at").eq("tournament_id", tour.id).order("starts_at"),
  ]);
  const imageUrl = imgRow?.image_path ? supabase.storage.from("tournament-images").getPublicUrl(imgRow.image_path).data.publicUrl : null;
  const slots = slotText((slotRows ?? []) as Slot[], locale, tour.time_zone);
  const closes = tour.registration_closes_at
    ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: tour.time_zone }).format(new Date(tour.registration_closes_at))
    : null;

  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <Link href={{ pathname: "/competitions", query: { kind: tour.kind } }} className="text-sm font-semibold text-muted hover:text-ink">
        ← {t("backToCompetitions")}
      </Link>
      {organizer ? <TournamentTabs id={tour.id} clubSlug={tour.club_slug} active="info" kind={tour.kind} /> : null}
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagen pública subida por el club
        <img src={imageUrl} alt={tour.name} className="mt-4 max-h-80 w-full rounded-2xl object-cover" data-testid="tournament-image" />
      ) : null}
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-petrol">{tour.name}</h1>
          <p className="mt-1 text-muted">
            <Link href={`/clubs/${tour.club_slug}`} className="hover:underline">
              {tour.club_name}
            </Link>{" "}
            · <span className="capitalize">{df.format(new Date(`${tour.starts_on}T00:00:00Z`))}</span>
            {tour.ends_on !== tour.starts_on ? (
              <>
                {" "}
                – <span className="capitalize">{df.format(new Date(`${tour.ends_on}T00:00:00Z`))}</span>
              </>
            ) : null}
          </p>
        </div>
        <Badge tone={tour.status === "published" ? "success" : "neutral"}>{t(`status.${tour.status}`)}</Badge>
      </div>
      {tour.description ? <p className="mt-4 max-w-3xl whitespace-pre-line">{tour.description}</p> : null}
      {closes && tour.status === "published" ? <p className="mt-2 text-sm text-muted">{t("closesOn", { date: closes })}</p> : null}

      <div className="mt-8 space-y-6">
        {tour.categories.map((c) => {
          const myTeam = user ? c.teams.find((x) => x.player1_id === user.id || x.player2_id === user.id) : undefined;
          const open = registrationOpen(tour, c);
          return (
            <Card key={c.id} data-testid={`category-${c.name}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">{c.name}</h2>
                  <p className="text-sm text-muted">
                    {t("categoryLine", {
                      min: nf.format(Number(c.level_min)),
                      level_max: nf.format(Number(c.level_max)),
                      ...categoryLineValues(c, (x) => formatMoney(x, c.currency, locale), (k, v) => t(k, v)),
                    })}
                  </p>
                </div>
                {open ? <Badge tone="success">{t("registrationOpenBadge")}</Badge> : null}
              </div>

              {myTeam ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-mist p-3 text-sm">
                  <span>{t("registeredAs", { team: myTeam.name })}</span>
                  {!c.draw_generated_at ? (
                    <form action={withdrawTeam}>
                      <input type="hidden" name="id" value={myTeam.id} />
                      <button type="submit" className="font-semibold text-red-700 hover:underline">
                        {t("withdrawMine")}
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : open ? (
                <div className="mt-4 max-w-md">
                  {user ? (
                    <RegisterTeamForm categoryId={c.id} slots={slots} />
                  ) : (
                    <Link href={{ pathname: "/login", query: { next: `/${locale}/tournaments/${tour.id}` } }} className="font-bold text-petrol underline">
                      {t("loginToRegister")}
                    </Link>
                  )}
                  {c.entry_fee_cents ? <p className="mt-2 text-xs text-muted">{t("payAtClub")}</p> : null}
                </div>
              ) : null}

              {c.draw_generated_at ? (
                <div className="mt-6">
                  <CategoryDraw category={c} timeZone={tour.time_zone} />
                </div>
              ) : c.teams.length > 0 ? (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-semibold">{t("teamsTitle", { n: c.teams.length })}</summary>
                  <ul className="mt-2 space-y-1 text-sm">
                    {c.teams.map((x) => (
                      <li key={x.id}>{x.name}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </Card>
          );
        })}
        {tour.categories.length === 0 ? <p className="text-muted">{t("noCategories")}</p> : null}
      </div>
      <div className="mt-8">
        <ReportLink kind="tournament" targetId={tour.id} />
      </div>
    </main>
  );
}
