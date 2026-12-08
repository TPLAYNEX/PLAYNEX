import { STROKE_CATEGORIES, type StrokeGuide } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { resetPlayerStrokeGuide } from "@/app/actions/vision";
import { Badge, Card, PageShell } from "@/components/ui";
import { InvitePlayerForm, PlayerStrokeGuideForm } from "@/components/vision/forms";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth";
import { canCoach, strokeGuides } from "@/lib/vision";

/**
 * Área entrenador (solo entrenadores y clubes): invitar jugadores y personalizar, golpe a golpe,
 * su metodología. Los golpes que no se personalizan siguen la metodología base.
 */
export default async function CoachArea({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ player?: string }> }) {
  const { locale } = await params;
  const { player: selectedId } = await searchParams;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale, "/vision/coach");
  const t = await getTranslations("Vision.coach");
  const tc = await getTranslations("Vision.categories");
  const ts = await getTranslations("Vision.admin.strokes");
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
  const players = ((links ?? []) as { player_id: string; coach_id: string; player_name: string; status: string }[]).filter((l) => l.coach_id === user.id);
  const active = players.filter((p) => p.status === "active");
  const selected = active.find((p) => p.player_id === selectedId) ?? (active.length === 1 ? active[0] : undefined);

  let guides: StrokeGuide[] = [];
  let overrides = new Map<string, Pick<StrokeGuide, "steps" | "positions">>();
  if (selected) {
    guides = (await strokeGuides(supabase)).filter((g) => g.active && g.category !== "other");
    const { data } = await supabase.from("vision_player_stroke_guides").select("stroke, steps, positions").eq("player_id", selected.player_id);
    overrides = new Map(((data ?? []) as { stroke: string; steps: StrokeGuide["steps"]; positions: StrokeGuide["positions"] }[]).map((o) => [o.stroke, o]));
  }

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")} wide>
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="space-y-4">
          <Card>
            <h2 className="font-bold">{t("invite")}</h2>
            <div className="mt-3">
              <InvitePlayerForm />
            </div>
          </Card>
          <Card data-testid="coach-players">
            <h2 className="font-bold">{t("players")}</h2>
            {players.length ? (
              <ul className="mt-2 divide-y divide-ink/10 text-sm">
                {players.map((p) => (
                  <li key={p.player_id} className="flex items-center justify-between gap-2 py-2">
                    {p.status === "active" ? (
                      <Link href={`/vision/coach?player=${p.player_id}`} className={selected?.player_id === p.player_id ? "font-bold text-petrol" : "font-semibold hover:underline"}>
                        {p.player_name}
                      </Link>
                    ) : (
                      <span className="text-muted">{p.player_name}</span>
                    )}
                    {p.status === "pending" ? <Badge tone="warning">{t("pending")}</Badge> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">{t("noPlayers")}</p>
            )}
          </Card>
        </section>

        <section className="space-y-4 lg:col-span-2">
          {selected ? (
            <>
              <h2 className="text-xl font-black text-petrol">{t("methodologyOf", { name: selected.player_name })}</h2>
              <p className="text-sm text-muted">{t("methodologyHelp")}</p>
              {STROKE_CATEGORIES.map((c) => (
                <details key={c} className="rounded-2xl bg-white p-5 shadow-sm">
                  <summary className="flex cursor-pointer items-center justify-between">
                    <span className="text-lg font-bold">{tc(c)}</span>
                    <span className="text-xs text-muted">
                      {t("customCount", { n: guides.filter((g) => g.category === c && overrides.has(g.stroke)).length })}
                    </span>
                  </summary>
                  <ul className="mt-2 divide-y divide-ink/10">
                    {guides
                      .filter((g) => g.category === c)
                      .map((g) => {
                        const o = overrides.get(g.stroke);
                        return (
                          <li key={g.stroke} className="py-2">
                            <details>
                              <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm">
                                <span className="font-semibold">{ts(g.stroke as "derecha")}</span>
                                <Badge tone={o ? "success" : "neutral"}>{o ? t("custom") : t("base")}</Badge>
                              </summary>
                              <div className="mt-3 space-y-2">
                                <PlayerStrokeGuideForm playerId={selected.player_id} guide={{ stroke: g.stroke, steps: o?.steps ?? g.steps, positions: o?.positions ?? g.positions }} />
                                {o ? (
                                  <form action={resetPlayerStrokeGuide}>
                                    <input type="hidden" name="playerId" value={selected.player_id} />
                                    <input type="hidden" name="stroke" value={g.stroke} />
                                    <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                                      {t("backToBase")}
                                    </button>
                                  </form>
                                ) : null}
                              </div>
                            </details>
                          </li>
                        );
                      })}
                  </ul>
                </details>
              ))}
            </>
          ) : (
            <Card>
              <p className="text-sm text-muted">{active.length ? t("pickPlayer") : t("noActive")}</p>
            </Card>
          )}
        </section>
      </div>
    </PageShell>
  );
}
