import { getTranslations, setRequestLocale } from "next-intl/server";
import { deletePlayerMethodology, removeCoach } from "@/app/actions/vision";
import { Card, PageShell } from "@/components/ui";
import { CoachMethodologyForm } from "@/components/vision/coach-form";
import { requireUser } from "@/lib/auth";
import { canCoach, playerMethodology } from "@/lib/vision";

/** Panel del entrenador o club: sus jugadores vinculados y su metodología personalizada. */
export default async function CoachPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/coach");
  const t = await getTranslations("Vision.coach");
  const df = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  if (!(await canCoach(supabase, user.id))) {
    return (
      <PageShell title={t("title")} subtitle={t("subtitle")}>
        <Card>
          <p className="text-sm">{t("notCoach")}</p>
        </Card>
      </PageShell>
    );
  }
  const { data: links } = await supabase.rpc("vision_my_coaching");
  const players = ((links ?? []) as { player_id: string; coach_id: string; player_name: string }[]).filter((l) => l.coach_id === user.id);
  const entries = await Promise.all(players.map((p) => playerMethodology(supabase, p.player_id)));
  return (
    <PageShell title={t("title")} subtitle={t("subtitle")} wide>
      {players.length ? (
        <div className="space-y-4">
          {players.map((p, i) => (
            <details key={p.player_id} className="rounded-2xl bg-white p-5 shadow-sm" open={players.length === 1}>
              <summary className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-lg font-bold text-petrol">{p.player_name}</span>
                <span className="text-xs text-muted">{t("items", { n: entries[i]!.length })}</span>
              </summary>
              <div className="mt-4 grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="font-bold">{t("existing")}</h3>
                  {entries[i]!.length ? (
                    <ul className="mt-2 divide-y divide-ink/10 text-sm">
                      {entries[i]!.map((m) => (
                        <li key={m.id} className="py-2">
                          <div className="flex items-start justify-between gap-2">
                            <span>
                              <span className="font-semibold">{m.title}</span>
                              <span className="block text-xs text-muted">{df.format(new Date(m.created_at))}</span>
                            </span>
                            {m.author_id === user.id ? (
                              <form action={deletePlayerMethodology}>
                                <input type="hidden" name="id" value={m.id} />
                                <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                                  {t("delete")}
                                </button>
                              </form>
                            ) : null}
                          </div>
                          {m.body ? <p className="mt-1 whitespace-pre-line text-muted">{m.body}</p> : null}
                          {m.url ? (
                            <a href={m.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block font-bold text-petrol hover:underline">
                              {m.file_name ?? t("file")} ↗
                            </a>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-muted">{t("none")}</p>
                  )}
                  <form action={removeCoach} className="mt-4">
                    <input type="hidden" name="id" value={p.player_id} />
                    <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                      {t("unlink")}
                    </button>
                  </form>
                </div>
                <div>
                  <h3 className="font-bold">{t("new")}</h3>
                  <div className="mt-2">
                    <CoachMethodologyForm playerId={p.player_id} />
                  </div>
                </div>
              </div>
            </details>
          ))}
        </div>
      ) : (
        <Card>
          <p className="text-sm">{t("noPlayers")}</p>
        </Card>
      )}
    </PageShell>
  );
}
