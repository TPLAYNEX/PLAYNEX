import type { SetScore } from "@playnex/core";

export type TournamentMatch = {
  id: string;
  phase: "group" | "knockout";
  group_label: string | null;
  round: number;
  position: number;
  team1_id: string | null;
  team2_id: string | null;
  team1_source: string | null;
  team2_source: string | null;
  court_id: string | null;
  court_name: string | null;
  scheduled_at: string | null;
  sets: SetScore[] | null;
  winner_team_id: string | null;
  status: "pending" | "played" | "bye";
};

export type TournamentTeam = {
  id: string;
  player1_id: string;
  player2_id: string;
  name: string;
  level: number;
  created_at: string;
};

export type TournamentCategory = {
  id: string;
  name: string;
  level_min: number;
  level_max: number;
  /** Sin límite si es nulo. */
  max_teams: number | null;
  min_teams: number | null;
  /** Precio por jugador. */
  entry_fee_cents: number;
  /** Precio por jugador de una segunda inscripción en el mismo torneo. */
  second_entry_fee_cents: number | null;
  currency: string;
  /** Se elige al hacer el cuadro; nulo hasta entonces. */
  format: "groups_knockout" | "knockout" | "league" | null;
  group_size: number;
  qualifiers_per_group: number;
  draw_generated_at: string | null;
  teams: TournamentTeam[];
  matches: TournamentMatch[];
};

export type TournamentView = {
  id: string;
  name: string;
  description: string | null;
  starts_on: string;
  ends_on: string;
  registration_closes_at: string | null;
  status: "draft" | "published" | "in_progress" | "finished" | "cancelled";
  kind: "tournament" | "league";
  created_by: string | null;
  organization_id: string;
  club_name: string;
  club_slug: string;
  time_zone: string;
  categories: TournamentCategory[];
};

export type TournamentListItem = {
  id: string;
  name: string;
  kind: "tournament" | "league";
  registration_open: boolean;
  min_fee_cents: number | null;
  currency: string | null;
  starts_on: string;
  ends_on: string;
  status: TournamentView["status"];
  registration_closes_at: string | null;
  club_name: string;
  club_slug: string;
  city: string | null;
  categories: number;
  teams: number;
};

const KNOWN = [
  "registration_closed",
  "partner_not_found",
  "partner_is_you",
  "already_registered",
  "partner_no_level",
  "category_full",
  "draw_generated",
  "results_exist",
  "invalid_draw",
  "teams_not_set",
  "next_match_played",
  "no_level",
  "level_out_of_range",
  "invalid_score",
  "court_unavailable",
  "forbidden",
];

export function tournamentErrorKey(message: string | undefined): string {
  if (message?.includes("account_suspended")) return "accountSuspended";
  if (message?.includes("slots_required")) return "tournament.slots_required";
  const hit = KNOWN.find((k) => message?.includes(k));
  return hit ? `tournament.${hit}` : "generic";
}

/** «Octavos», «Cuartos», «Semifinal», «Final» según las rondas que faltan. */
export function roundName(round: number, totalRounds: number): "final" | "semi" | "quarter" | "r16" | "early" {
  const left = totalRounds - round;
  return left === 0 ? "final" : left === 1 ? "semi" : left === 2 ? "quarter" : left === 3 ? "r16" : "early";
}

/** ¿Está abierta la inscripción ahora? */
export function registrationOpen(t: TournamentView, c: TournamentCategory, now = new Date()): boolean {
  return (
    t.status === "published" &&
    !c.draw_generated_at &&
    (!t.registration_closes_at || new Date(t.registration_closes_at) > now) &&
    (c.max_teams === null || c.teams.length < c.max_teams)
  );
}

/** Datos para la línea de cada categoría: plazas (sin máximo si no hay) y precios por jugador. */
export function categoryLineValues(
  c: TournamentCategory,
  money: (cents: number) => string,
  t: (key: "free" | "perPlayer" | "secondFee", v?: Record<string, string>) => string,
) {
  return {
    teams: c.teams.length,
    max: c.max_teams ? `/${c.max_teams}` : "",
    fee: c.entry_fee_cents ? t("perPlayer", { fee: money(c.entry_fee_cents) }) : t("free"),
    second: c.second_entry_fee_cents !== null && c.entry_fee_cents ? t("secondFee", { fee: money(c.second_entry_fee_cents) }) : "",
  };
}

export type Slot = { id: string; label: string | null; starts_at: string; ends_at: string };

/** Texto de cada tramo horario en la hora del club: «sáb 26 dic · 17:00–21:00 · Tarde». */
export function slotText(slots: Slot[], locale: string, timeZone: string): { id: string; text: string }[] {
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone });
  const hour = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone });
  return slots.map((s) => ({
    id: s.id,
    text: `${day.format(new Date(s.starts_at))} · ${hour.format(new Date(s.starts_at))}–${hour.format(new Date(s.ends_at))}${s.label ? ` · ${s.label}` : ""}`,
  }));
}
