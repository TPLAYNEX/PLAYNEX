export type AmericanoView = {
  id: string;
  name: string;
  starts_at: string;
  location_name: string;
  time_zone: string;
  max_players: number;
  points_per_match: number;
  rounds: number | null;
  status: "open" | "in_progress" | "finished" | "cancelled";
  created_by: string;
  organizer_name: string;
  players: { id: string; user_id: string | null; name: string }[];
  matches: { id: string; round: number; court: number; team1: [string, string]; team2: [string, string]; score1: number | null; score2: number | null }[];
};

export type AmericanoListItem = {
  id: string;
  name: string;
  starts_at: string;
  location_name: string;
  time_zone: string;
  max_players: number;
  status: AmericanoView["status"];
  players: number;
  mine: boolean;
};

const KNOWN = ["americano_closed", "already_joined", "americano_full", "invalid_score", "players_multiple_of_4"];
export const americanoErrorKey = (m?: string) => {
  if (m?.includes("account_suspended")) return "accountSuspended";
  const hit = KNOWN.find((k) => m?.includes(k));
  return hit ? `americano.${hit}` : "generic";
};
