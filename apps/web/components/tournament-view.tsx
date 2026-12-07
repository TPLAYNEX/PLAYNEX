import { groupStandings, type GroupResult } from "@playnex/core";
import { getLocale, getTranslations } from "next-intl/server";
import { TournamentResultForm } from "@/components/tournament-forms";
import { Card, cn } from "@/components/ui";
import { roundName, type TournamentCategory, type TournamentMatch } from "@/lib/tournaments";

/** Grupos (clasificación y partidos) y cuadro final de una categoría. */
export async function CategoryDraw({
  category,
  timeZone,
  manage = false,
}: {
  category: TournamentCategory;
  timeZone: string;
  manage?: boolean;
}) {
  const t = await getTranslations("Tournaments.draw");
  const locale = await getLocale();
  const when = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
  const teamName = (id: string | null) => category.teams.find((x) => x.id === id)?.name ?? null;
  const sourceName = (src: string | null) => {
    if (!src) return t("tbd");
    const g = /^([A-Z])(\d)$/.exec(src);
    if (g) return t("groupPlace", { pos: g[2]!, group: g[1]! });
    const w = /^W(\d+)-(\d+)$/.exec(src);
    if (w) return t("winnerOf", { n: Number(w[2]) + 1 });
    return src;
  };
  const side = (m: TournamentMatch, n: 1 | 2) =>
    teamName(n === 1 ? m.team1_id : m.team2_id) ?? (m.status === "bye" && !(n === 1 ? m.team1_source : m.team2_source) ? t("bye") : sourceName(n === 1 ? m.team1_source : m.team2_source));

  const groups = [...new Set(category.matches.filter((m) => m.phase === "group").map((m) => m.group_label!))].sort();
  const ko = category.matches.filter((m) => m.phase === "knockout");
  const totalRounds = ko.length ? Math.max(...ko.map((m) => m.round)) : 0;

  const MatchRow = ({ m }: { m: TournamentMatch }) => (
    <li className="py-2 text-sm" data-testid={`tmatch-${m.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className={cn("truncate", m.winner_team_id && m.winner_team_id === m.team1_id && "font-bold")}>{side(m, 1)}</p>
          <p className={cn("truncate", m.winner_team_id && m.winner_team_id === m.team2_id && "font-bold")}>{side(m, 2)}</p>
        </div>
        <div className="text-right">
          {m.sets ? <p className="font-bold tracking-wide">{m.sets.map(([a, b]) => `${a}-${b}`).join(" ")}</p> : null}
          {m.scheduled_at ? (
            <p className="text-xs capitalize text-muted">
              {when.format(new Date(m.scheduled_at))}
              {m.court_name ? ` · ${m.court_name}` : ""}
            </p>
          ) : null}
        </div>
      </div>
      {manage && m.status !== "bye" && m.team1_id && m.team2_id ? (
        <div className="mt-2">
          <TournamentResultForm matchId={m.id} label={`${side(m, 1)} – ${side(m, 2)}`} />
        </div>
      ) : null}
    </li>
  );

  return (
    <div className="space-y-6">
      {groups.length > 0 ? (
        <div className={cn("grid gap-4", category.format !== "league" && "lg:grid-cols-2")}>
          {groups.map((g) => {
            const ms = category.matches.filter((m) => m.phase === "group" && m.group_label === g);
            const teams = [...new Set(ms.flatMap((m) => [m.team1_id!, m.team2_id!]))];
            const results: GroupResult[] = ms
              .filter((m) => m.status === "played" && m.sets)
              .map((m) => ({ team1_id: m.team1_id!, team2_id: m.team2_id!, sets: m.sets! }));
            const table = groupStandings(teams, results);
            return (
              <Card key={g} data-testid={`group-${g}`}>
                <h3 className="font-bold">{category.format === "league" ? t("standings") : t("group", { g })}</h3>
                <table className="mt-3 w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="py-1">{t("team")}</th>
                      <th className="w-8 text-center">{t("played")}</th>
                      <th className="w-8 text-center">{t("won")}</th>
                      <th className="w-12 text-center">{t("sets")}</th>
                      <th className="w-12 text-center">{t("games")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.map((r, i) => (
                      <tr key={r.team} className={cn("border-t border-ink/10", i < category.qualifiers_per_group && "bg-mist/60")}>
                        <td className="py-1.5 pr-2">
                          <span className="mr-1 text-muted">{i + 1}.</span>
                          {teamName(r.team)}
                        </td>
                        <td className="text-center">{r.played}</td>
                        <td className="text-center font-bold">{r.won}</td>
                        <td className="text-center">{r.setsFor - r.setsAgainst}</td>
                        <td className="text-center">{r.gamesFor - r.gamesAgainst}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {category.format === "league" ? (
                  [...new Set(ms.map((m) => m.round))].map((r) => (
                    <div key={r} className="mt-4">
                      <p className="text-xs font-bold uppercase tracking-wider text-muted">{t("matchday", { n: r })}</p>
                      <ul className="divide-y divide-ink/10">
                        {ms
                          .filter((m) => m.round === r)
                          .map((m) => (
                            <MatchRow key={m.id} m={m} />
                          ))}
                      </ul>
                    </div>
                  ))
                ) : (
                  <ul className="mt-3 divide-y divide-ink/10 border-t border-ink/10">
                    {ms.map((m) => (
                      <MatchRow key={m.id} m={m} />
                    ))}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      ) : null}

      {ko.length > 0 ? (
        <div>
          <h3 className="text-lg font-bold">{t("knockout")}</h3>
          <div className="mt-3 overflow-x-auto">
            <div className="flex min-w-max gap-4">
              {Array.from({ length: totalRounds }, (_, i) => i + 1).map((r) => (
                <div key={r} className="w-64 shrink-0">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">
                    {t(`round.${roundName(r, totalRounds)}`, { n: r })}
                  </p>
                  <ul className="space-y-3">
                    {ko
                      .filter((m) => m.round === r)
                      .sort((a, b) => a.position - b.position)
                      .map((m) => (
                        <li key={m.id}>
                          <Card className={cn("p-3", m.status === "bye" && "opacity-60")}>
                            <ul>
                              <MatchRow m={m} />
                            </ul>
                          </Card>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {totalRounds > 0 ? null : groups.length === 0 ? <p className="text-sm text-muted">{t("noDraw")}</p> : null}
    </div>
  );
}

