import type { SetScore, Team } from "@playnex/core";

/** Partido tal como lo devuelven las funciones get_match / list_open_matches. */
export type MatchView = {
  id: string;
  status: "open" | "full" | "played" | "cancelled";
  starts_at: string;
  ends_at: string;
  level_min: number;
  level_max: number;
  competitive: boolean;
  max_players: number;
  price_per_player_cents: number | null;
  currency: string | null;
  note: string | null;
  created_by: string;
  location_name: string | null;
  club_name: string | null;
  club_slug: string | null;
  city: string | null;
  court_name: string | null;
  time_zone: string;
  players: { user_id: string; name: string; level: number | null; team: Team }[];
  result: { sets: SetScore[]; winner_team: Team; status: "pending" | "confirmed" | "disputed"; submitted_team: Team } | null;
  level_changes: { user_id: string; before: number; after: number }[];
};

export type PlayerCard = {
  user_id: string;
  name: string;
  level: number | null;
  level_source: "self_assessment" | "club" | "computed" | null;
  reliability: number | null;
  matches_played: number;
  wins: number;
  losses: number;
  titles: number;
  tournaments: number;
  ranking_points: number;
  partners: { user_id: string; name: string; matches: number }[];
  history: { at: string; before: number; after: number; match_id: string | null }[];
  recent: MatchView[];
};

const KNOWN = [
  "no_level",
  "invalid_level_range",
  "level_out_of_range",
  "location_required",
  "invalid_team",
  "match_not_open",
  "already_joined",
  "team_full",
  "not_a_player",
  "creator_cannot_leave",
  "match_not_full",
  "not_started",
  "invalid_score",
  "result_confirmed",
  "result_awaiting_you",
  "no_pending_result",
  "other_team_must_confirm",
];

/** Traduce el error de la base de datos a una clave de Errors.match.* o Errors.booking.* */
export function matchErrorKey(message: string | undefined, fallback: (m: string | undefined) => string): string {
  const hit = KNOWN.find((k) => message?.includes(k));
  return hit ? `match.${hit}` : fallback(message);
}

/** Lugar del partido en una línea. */
export function matchPlace(m: MatchView): string {
  if (m.club_name) return [m.club_name, m.court_name].filter(Boolean).join(" · ");
  return m.location_name ?? "";
}
