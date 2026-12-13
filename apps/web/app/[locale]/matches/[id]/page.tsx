import { formatMoney, freeSpots, type Team } from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MatchActionButton, ResultForm } from "@/components/match-forms";
import { ReportLink } from "@/components/report-link";
import { Alert, Badge, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { matchPlace, type MatchView } from "@/lib/matches";

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ created?: string }>;
};

export default async function MatchPage({ params, searchParams }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireUser(locale, `/matches/${id}`);
  const t = await getTranslations("Matches");
  const tr = await getTranslations("Matches.result");

  const { data } = await supabase.rpc("get_match", { p_match_id: id });
  if (!data) notFound();
  const m = data as MatchView;

  const nf = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const when = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: m.time_zone,
  });
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: m.time_zone });

  const me = m.players.find((p) => p.user_id === user.id);
  const isCreator = m.created_by === user.id;
  const started = new Date(m.starts_at) <= new Date();
  const spots = freeSpots(m.players, m.max_players);
  const change = (uid: string) => m.level_changes.find((c) => c.user_id === uid);
  const teamName = (team: Team) =>
    m.players
      .filter((p) => p.team === team)
      .map((p) => p.name)
      .join(" / ") || t("pairOf", { a: team === 1 ? 1 : 3, b: team === 1 ? 2 : 4 });
  const res = m.result;

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <Link href="/matches" className="text-sm font-semibold text-muted hover:text-ink">
        ← {t("title")}
      </Link>
      {created ? (
        <div className="mt-4">
          <Alert tone="success">{t("created")}</Alert>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black capitalize tracking-tight text-petrol" data-testid="match-when">
            {when.format(new Date(m.starts_at))} – {time.format(new Date(m.ends_at))}
          </h1>
          <p className="mt-1 text-muted">
            {m.club_slug ? (
              <Link href={`/clubs/${m.club_slug}`} className="hover:underline">
                {matchPlace(m)}
              </Link>
            ) : (
              matchPlace(m)
            )}
            {m.city ? ` · ${m.city}` : ""}
          </p>
        </div>
        <Badge tone={m.status === "open" ? "success" : m.status === "cancelled" ? "danger" : "neutral"}>
          {t(`status.${m.status}`)}
        </Badge>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-mist px-2.5 py-1 text-petrol">
          {t("levelRange", { min: nf.format(Number(m.level_min)), max: nf.format(Number(m.level_max)) })}
        </span>
        <span className="rounded-full bg-mist px-2.5 py-1 text-petrol">{m.competitive ? t("competitive") : t("friendly")}</span>
        {m.price_per_player_cents !== null && m.currency ? (
          <span className="rounded-full bg-mist px-2.5 py-1 text-petrol">
            {t("perPlayer", { price: formatMoney(m.price_per_player_cents, m.currency, locale) })}
          </span>
        ) : null}
      </div>
      {m.note ? <p className="mt-4 rounded-xl bg-surface p-4 text-sm">{m.note}</p> : null}

      {/* Equipos */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {([1, 2] as const).map((team) => {
          const players = m.players.filter((p) => p.team === team);
          const canJoin = !me && m.status === "open" && !started && spots[team] > 0;
          return (
            <Card key={team} data-testid={`team-${team}`}>
              <h2 className="text-sm font-bold uppercase tracking-wider text-muted">
                {t("pairOf", { a: team === 1 ? 1 : 3, b: team === 1 ? 2 : 4 })}
                {res?.status === "confirmed" && res.winner_team === team ? (
                  <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-[10px] text-brand-ink">{tr("winner")}</span>
                ) : null}
              </h2>
              <ul className="mt-3 space-y-3">
                {players.map((p, i) => {
                  const ch = change(p.user_id);
                  return (
                    <li key={p.user_id} className="flex items-center justify-between gap-2">
                      <span className="w-20 shrink-0 text-xs font-bold uppercase text-muted">{t("playerN", { n: (team === 1 ? 1 : 3) + i })}</span>
                      <Link href={`/players/${p.user_id}`} className="font-semibold hover:underline">
                        {p.name}
                        {p.user_id === user.id ? <span className="font-normal text-muted"> ({t("you")})</span> : null}
                      </Link>
                      <span className="text-sm text-muted" data-testid={`level-${p.user_id}`}>
                        {ch
                          ? `${nf.format(Number(ch.before))} → ${nf.format(Number(ch.after))}`
                          : p.level !== null
                            ? nf.format(Number(p.level))
                            : "—"}
                      </span>
                    </li>
                  );
                })}
                {Array.from({ length: spots[team] }, (_, i) => (
                  <li key={`free-${i}`} className="flex items-center gap-2 rounded-lg border border-dashed border-ink/20 px-3 py-2 text-sm text-muted">
                    <span className="w-20 shrink-0 text-xs font-bold uppercase">{t("playerN", { n: (team === 1 ? 1 : 3) + players.length + i })}</span>
                    {t("freeSpot")}
                  </li>
                ))}
              </ul>
              {canJoin ? (
                <div className="mt-4">
                  <MatchActionButton kind="join" matchId={m.id} team={team} label={t("joinAs", { n: (team === 1 ? 1 : 3) + players.length })} />
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>

      {/* Acciones antes del partido */}
      {!started && (m.status === "open" || m.status === "full") && me ? (
        <div className="mt-6 max-w-xs">
          {isCreator ? (
            <MatchActionButton kind="cancel" matchId={m.id} label={t("cancel")} variant="secondary" />
          ) : (
            <MatchActionButton kind="leave" matchId={m.id} label={t("leave")} variant="secondary" />
          )}
          {isCreator && m.club_slug ? <p className="mt-2 text-xs text-muted">{t("cancelFreesCourt")}</p> : null}
        </div>
      ) : null}

      {/* Resultado */}
      {res ? (
        <Card className="mt-6" data-testid="match-result">
          <h2 className="text-lg font-bold">{tr("title")}</h2>
          <p className="mt-2 text-2xl font-black tracking-wide">
            {res.sets.map(([a, b]) => `${a}-${b}`).join("  ")}
          </p>
          <p className="mt-1 text-sm text-muted">
            {res.status === "confirmed"
              ? m.competitive
                ? tr("confirmedLevels")
                : tr("confirmed")
              : res.status === "disputed"
                ? tr("disputed")
                : tr("pending", { team: res.submitted_team })}
          </p>
          {res.status === "pending" && me && me.team !== res.submitted_team ? (
            <div className="mt-4 flex flex-wrap gap-3">
              <MatchActionButton kind="confirm" matchId={m.id} label={tr("confirm")} variant="brand" />
              <MatchActionButton kind="dispute" matchId={m.id} label={tr("dispute")} variant="secondary" />
            </div>
          ) : null}
        </Card>
      ) : null}

      {me && started && (m.status === "full" || m.status === "played") && res?.status !== "confirmed" && !(res?.status === "pending" && res.submitted_team !== me.team) ? (
        <Card className="mt-6">
          <h2 className="text-lg font-bold">{res ? tr("correct") : tr("add")}</h2>
          <div className="mt-4">
            <ResultForm matchId={m.id} team1={teamName(1)} team2={teamName(2)} />
          </div>
        </Card>
      ) : null}

      {me && started && m.status === "open" ? <p className="mt-6 text-sm text-muted">{tr("notFull")}</p> : null}
      <div className="mt-8">
        <ReportLink kind="match" targetId={m.id} />
      </div>
    </main>
  );
}
