import { americanoStandings } from "@playnex/core";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { removeAmericanoPlayer, setAmericanoStatus } from "@/app/actions/americanos";
import { AmericanoButton, AmericanoScoreForm, GuestForm } from "@/components/americano-forms";
import { ReportLink } from "@/components/report-link";
import { Badge, buttonClass, Card, cn } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import type { AmericanoView } from "@/lib/americanos";
import { getUser } from "@/lib/auth";

export default async function AmericanoPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await getUser();
  const { data } = await supabase.rpc("get_americano", { p_americano_id: id });
  const a = data as AmericanoView | null;
  if (!a) notFound();
  const t = await getTranslations("Americanos");

  const isOrganizer = user?.id === a.created_by;
  const joined = user ? a.players.some((p) => p.user_id === user.id) : false;
  const name = (pid: string) => a.players.find((p) => p.id === pid)?.name ?? "?";
  const standings = americanoStandings(
    a.players.map((p) => p.id),
    a.matches.map((m) => ({ team1: m.team1, team2: m.team2, score1: m.score1, score2: m.score2 })),
  );
  const when = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: a.time_zone,
  }).format(new Date(a.starts_at));
  const rounds = [...new Set(a.matches.map((m) => m.round))].sort((x, y) => x - y);
  const started = a.matches.length > 0;
  const canGenerate = isOrganizer && a.players.length >= 4 && a.players.length % 4 === 0 && !a.matches.some((m) => m.score1 !== null);

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <Link href="/americanos" className="text-sm font-semibold text-muted hover:text-ink">
        ← {t("title")}
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-petrol">{a.name}</h1>
          <p className="mt-1 capitalize text-muted">{when}</p>
          <p className="text-muted">
            {a.location_name} · {t("organizedBy", { name: a.organizer_name })}
          </p>
        </div>
        <Badge tone={a.status === "open" ? "success" : "neutral"}>{t(`status.${a.status}`)}</Badge>
      </div>
      <p className="mt-3 text-sm">{t("rules", { points: a.points_per_match })}</p>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-bold">{t("playersCount", { n: a.players.length, max: a.max_players })}</h2>
          <ul className="mt-3 divide-y divide-ink/10" data-testid="americano-players">
            {a.players.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2 text-sm">
                <span>
                  {p.user_id ? (
                    <Link href={`/players/${p.user_id}`} className="hover:underline">
                      {p.name}
                    </Link>
                  ) : (
                    <>
                      {p.name} <span className="text-muted">({t("guest")})</span>
                    </>
                  )}
                </span>
                {!started && (isOrganizer || p.user_id === user?.id) ? (
                  <form action={removeAmericanoPlayer}>
                    <input type="hidden" name="id" value={p.id} />
                    <button type="submit" className="font-semibold text-red-700 hover:underline">
                      {p.user_id === user?.id ? t("leave") : t("remove")}
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          {!started && a.status === "open" && a.players.length < a.max_players ? (
            <div className="mt-4 space-y-4">
              {user && !joined ? <AmericanoButton kind="join" id={a.id} label={t("join")} /> : null}
              {!user ? (
                <Link href={{ pathname: "/login", query: { next: `/${locale}/americanos/${a.id}` } }} className="font-bold text-petrol underline">
                  {t("loginToJoin")}
                </Link>
              ) : null}
              {isOrganizer ? <GuestForm americanoId={a.id} /> : null}
            </div>
          ) : null}
          {canGenerate ? (
            <div className="mt-4">
              <AmericanoButton kind="generate" id={a.id} label={started ? t("regenerate") : t("generate")} />
            </div>
          ) : isOrganizer && !started ? (
            <p className="mt-4 text-xs text-muted">{t("needMultipleOf4")}</p>
          ) : null}
        </Card>

        <Card>
          <h2 className="font-bold">{t("standings")}</h2>
          <table className="mt-3 w-full text-sm" data-testid="americano-standings">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-1">#</th>
                <th>{t("player")}</th>
                <th className="text-center">{t("pts")}</th>
                <th className="text-center">{t("won")}</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((s, i) => (
                <tr key={s.player} className={cn("border-t border-ink/10", i === 0 && s.points > 0 && "bg-brand/20 font-bold")}>
                  <td className="py-1.5">{i + 1}</td>
                  <td>{name(s.player)}</td>
                  <td className="text-center font-bold">{s.points}</td>
                  <td className="text-center">{s.won}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      {rounds.map((r) => (
        <Card key={r} className="mt-4" data-testid={`americano-round-${r}`}>
          <h2 className="font-bold">{t("round", { n: r })}</h2>
          <ul className="mt-2 divide-y divide-ink/10">
            {a.matches
              .filter((m) => m.round === r)
              .map((m) => {
                const label = `${name(m.team1[0])} / ${name(m.team1[1])} – ${name(m.team2[0])} / ${name(m.team2[1])}`;
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                    <span>
                      <span className="mr-2 text-xs font-bold text-muted">{t("court", { n: m.court })}</span>
                      {name(m.team1[0])} / {name(m.team1[1])} <span className="text-muted">vs</span> {name(m.team2[0])} / {name(m.team2[1])}
                    </span>
                    {isOrganizer && a.status !== "finished" ? (
                      <AmericanoScoreForm matchId={m.id} points={a.points_per_match} score1={m.score1} score2={m.score2} label={label} />
                    ) : m.score1 !== null ? (
                      <span className="font-bold">
                        {m.score1}–{m.score2}
                      </span>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        </Card>
      ))}

      {isOrganizer && started && a.status !== "finished" ? (
        <form action={setAmericanoStatus} className="mt-6">
          <input type="hidden" name="id" value={a.id} />
          <input type="hidden" name="status" value="finished" />
          <button type="submit" className={buttonClass.secondary}>
            {t("finish")}
          </button>
        </form>
      ) : null}
      <div className="mt-8">
        <ReportLink kind="americano" targetId={a.id} />
      </div>
    </main>
  );
}
