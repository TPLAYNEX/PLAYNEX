import { formatMoney, todayIn } from "@playnex/core";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { deleteCategory, setTournamentStatus, withdrawTeam } from "@/app/actions/tournaments";
import { CategoryForm, DrawButton, DrawForm, ScheduleForm } from "@/components/tournament-forms";
import { TournamentTabs } from "@/components/tournament-tabs";
import { CategoryDraw } from "@/components/tournament-view";
import { Badge, buttonClass, Card } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { getClubContext } from "@/lib/club";
import { categoryLineValues, slotText, type Slot, type TournamentView } from "@/lib/tournaments";
import { deleteTournamentSlot } from "@/app/actions/team";
import { TournamentImageForm, TournamentNotifyForm, TournamentSlotForm } from "@/components/team-forms";

const NEXT_STATUS: Record<string, string[]> = {
  draft: ["published", "cancelled"],
  published: ["draft", "in_progress", "cancelled"],
  in_progress: ["finished", "cancelled"],
  finished: ["in_progress"],
  cancelled: ["draft"],
};

export default async function ManageTournamentPage({ params }: { params: Promise<{ locale: string; slug: string; id: string }> }) {
  const { locale, slug, id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, org, canManage } = await getClubContext(locale, slug, `/tournaments/${id}`);
  const t = await getTranslations("Tournaments");
  const loc = await getLocale();
  const nf = new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const { data } = await supabase.rpc("get_tournament", { p_tournament_id: id });
  const tour = data as TournamentView | null;
  if (!tour || tour.organization_id !== org.id) notFound();

  const { data: courts } = await supabase
    .from("courts")
    .select("id, name")
    .eq("organization_id", org.id)
    .eq("is_active", true)
    .order("sort_order")
    .order("name");
  const [{ data: imgRow }, { data: slotRows }, { data: teamSlotRows }] = await Promise.all([
    supabase.from("tournaments").select("image_path").eq("id", tour.id).maybeSingle(),
    supabase.from("tournament_time_slots").select("id, label, starts_at, ends_at").eq("tournament_id", tour.id).order("starts_at"),
    supabase.from("tournament_team_slots").select("team_id, slot_id"),
  ]);
  const imageUrl = imgRow?.image_path ? supabase.storage.from("tournament-images").getPublicUrl(imgRow.image_path).data.publicUrl : null;
  const slots = slotText((slotRows ?? []) as Slot[], loc, tour.time_zone);
  const slotById = new Map(slots.map((s) => [s.id, s.text]));
  const teamSlots = new Map<string, string[]>();
  for (const r of (teamSlotRows ?? []) as { team_id: string; slot_id: string }[]) {
    const txt = slotById.get(r.slot_id);
    if (txt) teamSlots.set(r.team_id, [...(teamSlots.get(r.team_id) ?? []), txt]);
  }
  const ta = await getTranslations("TournamentAdmin");
  const pendingWithTeams = tour.categories.some((c) => c.matches.some((m) => m.status === "pending"));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={`/club/${slug}/tournaments`} className="text-sm font-semibold text-muted hover:text-ink">
            ← {t("clubTitle")}
          </Link>
          <h2 className="mt-1 text-2xl font-black text-petrol">{tour.name}</h2>
          {canManage ? <TournamentTabs id={tour.id} clubSlug={slug} active="manage" kind={tour.kind} /> : null}
          <div className="mt-1 flex items-center gap-2">
            <Badge tone={tour.status === "published" || tour.status === "in_progress" ? "success" : "neutral"}>{t(`status.${tour.status}`)}</Badge>
            {tour.status !== "draft" ? (
              <Link href={`/tournaments/${tour.id}`} className="text-sm font-semibold text-petrol hover:underline">
                {t("publicPage")} →
              </Link>
            ) : null}
          </div>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            {NEXT_STATUS[tour.status]!.map((s) => (
              <form key={s} action={setTournamentStatus}>
                <input type="hidden" name="id" value={tour.id} />
                <input type="hidden" name="status" value={s} />
                <button type="submit" className={s === "published" ? buttonClass.brand : buttonClass.secondary}>
                  {t(`setStatus.${s}`)}
                </button>
              </form>
            ))}
          </div>
        ) : null}
      </div>
      {tour.status === "draft" ? <p className="rounded-xl bg-mist p-3 text-sm">{t("draftHelp")}</p> : null}

      {canManage ? (
        <Card data-testid="tournament-admin">
          <h3 className="text-lg font-bold">{ta("title")}</h3>
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            <section>
              <h4 className="font-semibold">{ta("imageTitle")}</h4>
              <p className="mb-2 text-xs text-muted">{ta("imageHelp")}</p>
              {imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- imagen pública subida por el club
                <img src={imageUrl} alt={tour.name} className="mb-2 max-h-40 rounded-xl object-cover" />
              ) : null}
              <TournamentImageForm tournamentId={tour.id} organizationId={org.id} hasImage={Boolean(imageUrl)} />
            </section>
            <section>
              <h4 className="font-semibold">{ta("notifyTitle")}</h4>
              {tour.status === "published" ? <TournamentNotifyForm tournamentId={tour.id} /> : <p className="text-sm text-muted">{ta("notifyNeedsPublished")}</p>}
            </section>
          </div>
          <section className="mt-6">
            <h4 className="font-semibold">{ta("slotsTitle")}</h4>
            <p className="mb-2 text-xs text-muted">{ta("slotsHelp")}</p>
            {slots.length ? (
              <ul className="mb-3 divide-y divide-ink/10 text-sm" data-testid="tournament-slots">
                {slots.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                    <span>{s.text}</span>
                    <form action={deleteTournamentSlot}>
                      <input type="hidden" name="id" value={s.id} />
                      <button type="submit" className="text-sm font-semibold text-red-700 hover:underline">{ta("delete")}</button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : null}
            <TournamentSlotForm tournamentId={tour.id} timeZone={tour.time_zone} defaultDate={tour.starts_on} />
          </section>
        </Card>
      ) : null}

      {tour.categories.map((c) => (
        <Card key={c.id} data-testid={`category-${c.name}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold">{c.name}</h3>
              <p className="text-sm text-muted">
                {t("categoryLine", {
                  min: nf.format(Number(c.level_min)),
                  level_max: nf.format(Number(c.level_max)),
                  ...categoryLineValues(c, (x) => formatMoney(x, c.currency, loc), (k, v) => t(k, v)),
                })}{" "}
                · {c.format === "knockout" ? t("category.formatKnockout") : c.format === "league" ? t("category.formatLeague") : c.format === "groups_knockout" ? t("category.formatGroups") : t("formatPending")}
              </p>
            </div>
            {canManage && !c.draw_generated_at && c.teams.length === 0 ? (
              <form action={deleteCategory}>
                <input type="hidden" name="id" value={c.id} />
                <button type="submit" className="text-sm font-semibold text-red-700 hover:underline">
                  {t("deleteCategory")}
                </button>
              </form>
            ) : null}
          </div>

          <details className="mt-3" open={!c.draw_generated_at}>
            <summary className="cursor-pointer text-sm font-semibold">{t("teamsTitle", { n: c.teams.length })}</summary>
            <ul className="mt-2 divide-y divide-ink/10">
              {c.teams.map((team, i) => (
                <li key={team.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="mr-2 text-muted">{i + 1}.</span>
                    {team.name} <span className="text-muted">({nf.format(Number(team.level))})</span>
                    {teamSlots.get(team.id)?.length ? (
                      <span className="block text-xs text-muted">{ta("cannotPlay")}: {teamSlots.get(team.id)!.join(" | ")}</span>
                    ) : null}
                  </span>
                  {canManage && !c.draw_generated_at ? (
                    <form action={withdrawTeam}>
                      <input type="hidden" name="id" value={team.id} />
                      <button type="submit" className="font-semibold text-red-700 hover:underline">
                        {t("withdraw")}
                      </button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>

          {canManage ? (
            <div className="mt-4 flex flex-wrap gap-3">
              {!c.matches.some((m) => m.status === "played") ? (
                <DrawForm
                  tournamentId={tour.id}
                  categoryId={c.id}
                  teams={c.teams.length}
                  defaultFormat={c.format ?? (tour.kind === "league" ? "league" : "groups_knockout")}
                  label={c.draw_generated_at ? t("redraw") : t("generateDraw")}
                />
              ) : null}
              {c.matches.some((m) => m.phase === "group") &&
              c.matches.some((m) => m.phase === "knockout") &&
              !c.matches.some((m) => m.phase === "knockout" && m.status === "played") ? (
                <DrawButton kind="knockout" tournamentId={tour.id} categoryId={c.id} label={t("fillKnockout")} />
              ) : null}
            </div>
          ) : null}

          {c.draw_generated_at ? (
            <div className="mt-6">
              <CategoryDraw category={c} timeZone={tour.time_zone} manage />
            </div>
          ) : null}
        </Card>
      ))}

      {canManage ? (
        <Card>
          <h3 className="text-lg font-bold">{t("addCategory")}</h3>
          <div className="mt-4">
            <CategoryForm tournamentId={tour.id} />
          </div>
        </Card>
      ) : null}

      {canManage && pendingWithTeams && (courts ?? []).length > 0 ? (
        <Card>
          <h3 className="text-lg font-bold">{t("schedule.title")}</h3>
          <div className="mt-4">
            <ScheduleForm
              tournamentId={tour.id}
              courts={courts ?? []}
              defaultDate={tour.starts_on >= todayIn(org.time_zone) ? tour.starts_on : todayIn(org.time_zone)}
            />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
