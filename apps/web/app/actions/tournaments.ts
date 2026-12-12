"use server";

import {
  autoSchedule,
  groupStandings,
  groupsKnockoutDraw,
  knockoutDraw,
  leagueRoundDates,
  localToUtc,
  timeToMinutes,
  type GroupResult,
} from "@playnex/core";
import { categorySchema, drawSchema, fieldsWithErrors, parseSetsForm, registerTeamSchema, tournamentSchema } from "@playnex/validation";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getUser } from "@/lib/auth";
import { formToObject, keepValues, type FormState } from "@/lib/forms";
import { tournamentErrorKey, type TournamentView } from "@/lib/tournaments";

function refresh() {
  revalidatePath("/[locale]/club/[slug]", "layout");
  revalidatePath("/[locale]/tournaments", "page");
  revalidatePath("/[locale]/tournaments/[id]", "page");
}

async function session() {
  const { supabase, user } = await getUser();
  return user ? { supabase, user } : null;
}

async function loadTournament(supabase: NonNullable<Awaited<ReturnType<typeof session>>>["supabase"], id: string) {
  const { data } = await supabase.rpc("get_tournament", { p_tournament_id: id });
  return (data as TournamentView | null) ?? null;
}

// Torneo -------------------------------------------------------------------------

export async function createTournament(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  if (!s) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = tournamentSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const v = parsed.data;

  const { data: org } = await s.supabase.from("organizations").select("id, slug, time_zone").eq("id", raw.organizationId ?? "").maybeSingle();
  if (!org) return { error: "forbidden" };
  const { data: sport } = await s.supabase.from("sports").select("id").eq("code", "padel").single();
  const closes = v.registrationClosesOn ? localToUtc(v.registrationClosesOn, 24 * 60 - 1, org.time_zone) : null;

  const { data, error } = await s.supabase
    .from("tournaments")
    .insert({
      organization_id: org.id,
      sport_id: sport!.id,
      kind: v.kind,
      name: v.name,
      description: v.description ?? null,
      starts_on: v.startsOn,
      ends_on: v.endsOn,
      registration_closes_at: closes?.toISOString() ?? null,
    })
    .select("id")
    .single();
  if (error || !data) return { error: error?.code === "42501" ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  const locale = await getLocale();
  return redirect({ href: `/club/${org.slug}/tournaments/${data.id}`, locale });
}

export async function setTournamentStatus(formData: FormData) {
  const s = await session();
  if (!s) return;
  const status = String(formData.get("status"));
  if (!["draft", "published", "in_progress", "finished", "cancelled"].includes(status)) return;
  await s.supabase.from("tournaments").update({ status }).eq("id", String(formData.get("id")));
  refresh();
}

// Categorías -----------------------------------------------------------------------

export async function addCategory(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  if (!s) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = categorySchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldsWithErrors(parsed.error), values: keepValues(raw) };
  const v = parsed.data;
  const { data: tour } = await s.supabase
    .from("tournaments")
    .select("organization_id, organizations(currency)")
    .eq("id", raw.tournamentId ?? "")
    .maybeSingle();
  if (!tour) return { error: "forbidden" };
  const t = tour as unknown as { organization_id: string; organizations: { currency: string } };
  const { error } = await s.supabase.from("tournament_categories").insert({
    tournament_id: raw.tournamentId,
    organization_id: t.organization_id,
    name: v.name,
    level_min: v.levelMin,
    level_max: v.levelMax,
    max_teams: v.maxTeams ?? null,
    min_teams: v.minTeams ?? null,
    entry_fee_cents: v.entryFee,
    second_entry_fee_cents: v.secondEntryFee ?? null,
    currency: t.organizations.currency,
  });
  if (error) return { error: error.code === "42501" ? "forbidden" : "generic", values: keepValues(raw) };
  refresh();
  return { success: "added" };
}

export async function deleteCategory(formData: FormData) {
  const s = await session();
  if (!s) return;
  await s.supabase.from("tournament_categories").delete().eq("id", String(formData.get("id")));
  refresh();
}

// Inscripción (jugadores) ------------------------------------------------------------

export async function registerTeam(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  if (!s) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const parsed = registerTeamSchema.safeParse(raw);
  if (!parsed.success) return { fields: ["partner"], values: keepValues(raw) };
  // Tramos marcados = en los que la pareja NO puede jugar
  const slotIds = formData.getAll("slotId").map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x));
  const { error } = await s.supabase.rpc("register_tournament_team_v2", {
    p_category_id: raw.categoryId,
    p_partner: parsed.data.partner,
    p_unavailable_slot_ids: slotIds,
  });
  if (error?.message?.includes("partner_not_found")) return { fields: ["partnerNotFound"], values: keepValues(raw) };
  if (error) return { error: tournamentErrorKey(error.message), values: keepValues(raw) };
  refresh();
  return { success: "registered" };
}

export async function withdrawTeam(formData: FormData) {
  const s = await session();
  if (!s) return;
  await s.supabase.rpc("withdraw_tournament_team", { p_team_id: String(formData.get("id")) });
  refresh();
}

// Cuadro ---------------------------------------------------------------------------------

export async function generateDraw(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  if (!s) return { error: "notLoggedIn" };
  const t = await loadTournament(s.supabase, String(formData.get("tournamentId")));
  const cat = t?.categories.find((c) => c.id === formData.get("categoryId"));
  if (!t || !cat) return { error: "generic" };
  if (cat.teams.length < 2) return { error: "tournament.not_enough_teams" };
  if (cat.min_teams !== null && cat.teams.length < cat.min_teams) return { error: "tournament.not_enough_teams" };

  // El organizador elige el formato ahora, con las parejas ya inscritas
  const parsedDraw = drawSchema.safeParse(formToObject(formData));
  if (!parsedDraw.success) return { fields: fieldsWithErrors(parsedDraw.error) };
  const d = parsedDraw.data;
  const groupSize = d.format === "groups_knockout" ? Math.min(d.groupSize!, cat.teams.length) : cat.group_size;
  const qualifiers = d.format === "groups_knockout" ? Math.min(d.qualifiers!, groupSize - 1) : Math.min(cat.qualifiers_per_group, cat.group_size - 1);
  const { error: fErr } = await s.supabase
    .from("tournament_categories")
    .update({ format: d.format, group_size: Math.max(2, groupSize), qualifiers_per_group: Math.max(1, qualifiers) })
    .eq("id", cat.id);
  if (fErr) return { error: fErr.code === "42501" ? "forbidden" : "generic" };

  // Cabezas de serie: por nivel medio de la pareja (y antigüedad de la inscripción)
  const seeded = [...cat.teams].sort((a, b) => b.level - a.level || a.created_at.localeCompare(b.created_at)).map((x) => x.id);
  const draw =
    d.format === "league"
      ? groupsKnockoutDraw(seeded, seeded.length, 0) // liga: un único grupo, todos contra todos
      : d.format === "knockout" || seeded.length < 3
        ? knockoutDraw(seeded.map((team) => ({ team })))
        : groupsKnockoutDraw(seeded, Math.max(2, groupSize), Math.max(1, qualifiers));

  const { error } = await s.supabase.rpc("save_tournament_draw", { p_category_id: cat.id, p_matches: draw });
  if (error) return { error: tournamentErrorKey(error.message) };
  refresh();
  return { success: "drawGenerated" };
}

export async function fillKnockout(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  if (!s) return { error: "notLoggedIn" };
  const t = await loadTournament(s.supabase, String(formData.get("tournamentId")));
  const cat = t?.categories.find((c) => c.id === formData.get("categoryId"));
  if (!t || !cat) return { error: "generic" };

  const groupMatches = cat.matches.filter((m) => m.phase === "group");
  if (groupMatches.some((m) => m.status !== "played")) return { error: "tournament.groups_unfinished" };
  const labels = [...new Set(groupMatches.map((m) => m.group_label!))].sort();
  const slots: { source: string; team_id: string }[] = [];
  for (const label of labels) {
    const ms = groupMatches.filter((m) => m.group_label === label);
    const teams = [...new Set(ms.flatMap((m) => [m.team1_id!, m.team2_id!]))];
    const results: GroupResult[] = ms.map((m) => ({ team1_id: m.team1_id!, team2_id: m.team2_id!, sets: m.sets! }));
    groupStandings(teams, results).forEach((row, i) => slots.push({ source: `${label}${i + 1}`, team_id: row.team }));
  }
  const { error } = await s.supabase.rpc("fill_tournament_knockout", { p_category_id: cat.id, p_slots: slots });
  if (error) return { error: tournamentErrorKey(error.message) };
  refresh();
  return { success: "knockoutFilled" };
}

// Resultados y horario ---------------------------------------------------------------------

export async function recordTournamentResult(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  if (!s) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const sets = parseSetsForm(raw);
  if (!sets) return { error: "match.invalid_score", values: raw };
  const { error } = await s.supabase.rpc("record_tournament_result", { p_match_id: raw.matchId, p_sets: sets });
  if (error) return { error: tournamentErrorKey(error.message), values: raw };
  refresh();
  return { success: "saved" };
}

export async function scheduleTournament(_prev: FormState, formData: FormData): Promise<FormState> {
  const s = await session();
  if (!s) return { error: "notLoggedIn" };
  const raw = formToObject(formData);
  const courtIds = formData.getAll("courtIds").map(String).filter(Boolean);
  const slot = Number(raw.slotMinutes);
  if (courtIds.length === 0) return { fields: ["courtIds"], values: raw };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date ?? "") || !/^\d{2}:\d{2}$/.test(raw.time ?? "") || ![45, 60, 75, 90, 120].includes(slot)) {
    return { fields: ["time"], values: raw };
  }
  const t = await loadTournament(s.supabase, raw.tournamentId ?? "");
  if (!t) return { error: "generic" };
  const start = localToUtc(raw.date!, timeToMinutes(raw.time!), t.time_zone);
  if (!start) return { fields: ["time"], values: raw };

  const cats = t.categories.filter((c) => !raw.categoryId || c.id === raw.categoryId);
  // Torneo: todo seguido. Liga: cada jornada, una semana después de la anterior.
  const plan = autoSchedule(
    cats.filter((c) => c.format !== "league").flatMap((c) => c.matches.filter((m) => m.status === "pending")),
    courtIds,
    start,
    slot,
  );
  for (const c of cats.filter((x) => x.format === "league")) {
    const rounds = [...new Set(c.matches.map((m) => m.round))].sort((a, b) => a - b);
    const dates = leagueRoundDates(rounds.length, start);
    rounds.forEach((r, i) =>
      plan.push(...autoSchedule(c.matches.filter((m) => m.round === r && m.status === "pending"), courtIds, dates[i]!, slot)),
    );
  }
  const { error } = await s.supabase.rpc("schedule_tournament_matches", { p_tournament_id: t.id, p_items: plan });
  if (error) return { error: tournamentErrorKey(error.message), values: raw };
  refresh();
  return { success: "scheduled" };
}
