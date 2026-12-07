import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MatchCard } from "@/components/match-card";
import { ReportLink } from "@/components/report-link";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import type { PlayerCard } from "@/lib/matches";

/** Ficha de un jugador en la comunidad: nivel, partidos y evolución. */
export default async function PlayerPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireUser(locale, `/players/${id}`);
  const t = await getTranslations("Player");

  const { data } = await supabase.rpc("get_player_card", { p_user_id: id });
  if (!data) notFound();
  const p = data as PlayerCard;
  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Evolución del nivel: puntos = nivel inicial + nivel tras cada partido
  const points = p.history.length > 0 ? [Number(p.history[0]!.before), ...p.history.map((h) => Number(h.after))] : [];
  const lo = Math.min(...points, 7);
  const hi = Math.max(...points, 0);
  const span = Math.max(hi - lo, 0.5);
  const W = 320;
  const H = 80;
  const path = points
    .map((v, i) => {
      const x = points.length === 1 ? W / 2 : (i / (points.length - 1)) * (W - 8) + 4;
      const y = H - 6 - ((v - lo) / span) * (H - 12);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight text-petrol">
        {p.name}
        {p.user_id === user.id ? <span className="ml-2 text-base font-semibold text-muted">({t("you")})</span> : null}
      </h1>

      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("level")}</p>
          <p className="mt-1 text-4xl font-black text-petrol" data-testid="player-card-level">
            {p.level !== null ? nf.format(Number(p.level)) : "—"}
          </p>
          <p className="mt-1 text-xs text-muted">
            {p.level_source === "computed" ? t("fromMatches") : p.level_source ? t("selfAssessed") : t("noLevel")}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("played")}</p>
          <p className="mt-1 text-4xl font-black" data-testid="player-card-played">
            {p.matches_played}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("wins")}</p>
          <p className="mt-1 text-4xl font-black" data-testid="player-card-wins">
            {p.wins}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("losses")}</p>
          <p className="mt-1 text-4xl font-black">{p.losses}</p>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("winRate")}</p>
          <p className="mt-1 text-3xl font-black">
            {p.wins + p.losses > 0 ? `${Math.round((p.wins / (p.wins + p.losses)) * 100)} %` : "—"}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("tournaments")}</p>
          <p className="mt-1 text-3xl font-black">
            {p.tournaments}
            {p.titles > 0 ? <span className="ml-2 text-base font-bold text-petrol">{t("titles", { n: p.titles })}</span> : null}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("rankingPoints")}</p>
          <p className="mt-1 text-3xl font-black">{Number(p.ranking_points)}</p>
        </Card>
      </div>

      {p.partners.length > 0 ? (
        <Card className="mt-4">
          <h2 className="font-bold">{t("partners")}</h2>
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            {p.partners.map((x) => (
              <li key={x.user_id} className="rounded-full bg-mist px-3 py-1">
                {x.name} · {t("partnerMatches", { n: x.matches })}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {points.length > 1 ? (
        <Card className="mt-4">
          <h2 className="font-bold">{t("evolution")}</h2>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-24 w-full" role="img" aria-label={t("evolution")}>
            <path d={path} fill="none" stroke="var(--color-petrol)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <p className="text-xs text-muted">
            {nf.format(points[0]!)} → {nf.format(points[points.length - 1]!)}
          </p>
        </Card>
      ) : null}

      <h2 className="mt-8 text-lg font-bold">{t("recent")}</h2>
      {p.recent.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t("noMatches")}</p>
      ) : (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          {p.recent.map((m) => (
            <MatchCard key={m.id} match={m} me={user.id} />
          ))}
        </div>
      )}
      <div className="mt-8">
        <ReportLink kind="player" targetId={p.user_id} />
      </div>
    </main>
  );
}
