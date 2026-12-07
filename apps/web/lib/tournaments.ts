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
  max_teams: number;
  entry_fee_cents: number;
  currency: string;
  format: "groups_knockout" | "knockout" | "league";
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
  organization_id: string;
  club_name: string;
  club_slug: string;
  time_zone: string;
  categories: TournamentCategory[];
};

export type TournamentListItem = {
  id: string;
  name: string;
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
    c.teams.length < c.max_teams
  );
}
