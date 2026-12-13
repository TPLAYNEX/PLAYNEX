import { STROKE_CATEGORIES, type StrokeGuide } from "@playnex/core";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { resetCoachStrokeGuide, respondPlayer, saveCoachSettings } from "@/app/actions/vision";
import { Badge, Card, PageShell } from "@/components/ui";
import { InvitePlayerForm, MethodologyNameForm } from "@/components/vision/forms";
import { CoachStrokeEditor } from "@/components/vision/stroke-editor";
import { requireUser } from "@/lib/auth";
import { canCoach, strokeGuides } from "@/lib/vision";

/**
 * Área entrenador (solo entrenadores y clubes):
 * - Metodología personalizada: su versión de los golpes (parte de la base). Se aplica a todos sus alumnos.
 * - Mis alumnos: invitarlos; al aceptar, sus análisis usan esta metodología.
 */
export default async function CoachArea({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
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
  const players = ((links ?? []) as { player_id: string; coach_id: string; player_name: string; player_username: string | null; status: string }[]).filter((l) => l.coach_id === user.id);
  const requests = players.filter((p) => p.status === "requested");
  const { data: methodology } = await supabase.from("vision_coach_methodologies").select("name").eq("coach_id", user.id).maybeSingle();
  const { data: me } = await supabase.from("profiles").select("username").eq("id", user.id).single();
  const tm = await getTranslations("Vision.methodology");
  const guides = (await strokeGuides(supabase)).filter((g) => g.active && g.category !== "other");
  const { data } = await supabase.from("vision_coach_stroke_guides").select("stroke, steps, positions, objective").eq("coach_id", user.id);
  const { data: settings } = await supabase.from("vision_coach_settings").select("include_position").eq("coach_id", user.id).maybeSingle();
  const includePosition = settings?.include_position ?? true;
  const mine = new Map(((data ?? []) as { stroke: string; steps: StrokeGuide["steps"]; positions: StrokeGuide["positions"]; objective: string | null }[]).map((o) => [o.stroke, o]));

  return (
    <PageShell title={t("title")} subtitle={t("subtitle")} wide>
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="space-y-4 lg:col-span-2" data-testid="coach-methodology">
          <h2 className="text-xl font-black text-petrol">{t("methodologyTitle")}</h2>
          <p className="text-sm text-muted">{t("methodologyHelp")}</p>
          <Card>
            <MethodologyNameForm initial={methodology?.name ?? ""} />
            <p className="mt-2 text-xs text-muted">{tm("shareUsername", { username: me?.username ?? "" })}</p>
          </Card>
          <Card data-testid="coach-settings">
            <form action={saveCoachSettings} className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="include" defaultChecked={includePosition} className="mt-1 h-4 w-4 accent-petrol" />
                <span>
                  <span className="block font-semibold">{t("includePosition")}</span>
                  <span className="block text-xs text-muted">{t("includePositionHelp")}</span>
                </span>
              </label>
              <button type="submit" className="rounded-xl bg-petrol px-4 py-2 text-sm font-bold text-brand-ink hover:bg-petrol/90">
                {t("saveSettings")}
              </button>
            </form>
          </Card>
          {STROKE_CATEGORIES.map((c) => (
            <details key={c} className="rounded-2xl bg-surface p-5 shadow-sm">
              <summary className="flex cursor-pointer items-center justify-between">
                <span className="text-lg font-bold">{tc(c)}</span>
                <span className="text-xs text-muted">{t("customCount", { n: guides.filter((g) => g.category === c && mine.has(g.stroke)).length })}</span>
              </summary>
              <ul className="mt-2 divide-y divide-ink/10">
                {guides
                  .filter((g) => g.category === c)
                  .map((g) => {
                    const o = mine.get(g.stroke);
                    return (
                      <li key={g.stroke} className="py-2">
                        <details>
                          <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm">
                            <span className="font-semibold">{ts(g.stroke as "derecha")}</span>
                            <Badge tone={o ? "success" : "neutral"}>{o ? t("custom") : t("base")}</Badge>
                          </summary>
                          <div className="mt-3 space-y-2">
                            <CoachStrokeEditor stroke={g.stroke} steps={o?.steps ?? g.steps} positions={o?.positions ?? g.positions} objective={o?.objective ?? g.objective ?? ""} />
                            {o ? (
                              <form action={resetCoachStrokeGuide}>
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
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-black text-petrol">{t("players")}</h2>
          <Card>
            <h3 className="font-bold">{t("invite")}</h3>
            <div className="mt-3">
              <InvitePlayerForm />
            </div>
          </Card>
          {requests.length ? (
            <Card data-testid="coach-requests">
              <h3 className="font-bold">{tm("requestsTitle")}</h3>
              <ul className="mt-2 divide-y divide-ink/10 text-sm">
                {requests.map((p) => (
                  <li key={p.player_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="font-semibold">
                      {p.player_name} {p.player_username ? <span className="font-normal text-muted">@{p.player_username}</span> : null}
                    </span>
                    <form action={respondPlayer} className="flex gap-2">
                      <input type="hidden" name="player" value={p.player_id} />
                      <button type="submit" name="accept" value="1" className="rounded-lg bg-petrol px-3 py-1 text-xs font-bold text-brand-ink">{tm("accept")}</button>
                      <button type="submit" name="accept" value="0" className="rounded-lg border border-ink/20 px-3 py-1 text-xs font-bold">{tm("reject")}</button>
                    </form>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card data-testid="coach-players">
            {players.filter((p) => p.status !== "requested").length ? (
              <ul className="divide-y divide-ink/10 text-sm">
                {players.filter((p) => p.status !== "requested").map((p) => (
                  <li key={p.player_id} className="flex items-center justify-between gap-2 py-2">
                    <span className={p.status === "active" ? "font-semibold" : "text-muted"}>
                      {p.player_name} {p.player_username ? <span className="font-normal text-muted">@{p.player_username}</span> : null}
                    </span>
                    <Badge tone={p.status === "active" ? "success" : "warning"}>{p.status === "active" ? t("linked") : t("pending")}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">{t("noPlayers")}</p>
            )}
            <p className="mt-3 text-xs text-muted">{t("linkedHelp")}</p>
          </Card>
        </section>
      </div>
    </PageShell>
  );
}
