/**
 * Americano: los jugadores rotan de pareja en cada ronda y cada uno suma
 * los puntos que hace su pareja. Gana quien más puntos acumula.
 */
import { roundRobin } from "./tournament";

export type AmericanoMatch = { round: number; court: number; team1: [string, string]; team2: [string, string] };

/**
 * Rondas de un americano para `players` (múltiplo de 4, de 4 a 32).
 * Las parejas salen del todos-contra-todos (cada jugador forma pareja con
 * cada otro una sola vez); en cada ronda se enfrentan parejas consecutivas.
 * `rounds` limita el número de rondas (por defecto, todas: n − 1).
 */
export function americanoSchedule(players: string[], rounds?: number): AmericanoMatch[] {
  if (players.length < 4 || players.length % 4 !== 0) throw new Error("players_multiple_of_4");
  const all = roundRobin(players);
  const take = Math.min(rounds ?? all.length, all.length);
  const out: AmericanoMatch[] = [];
  for (let r = 0; r < take; r++) {
    // Alterna el orden para variar los rivales entre rondas
    const pairs = all[r]!;
    const ordered = r % 2 === 0 ? pairs : [...pairs.filter((_, i) => i % 2 === 0), ...pairs.filter((_, i) => i % 2 === 1)];
    for (let c = 0; c < ordered.length / 2; c++) {
      out.push({ round: r + 1, court: c + 1, team1: ordered[c * 2]!, team2: ordered[c * 2 + 1]! });
    }
  }
  return out;
}

export type AmericanoScore = { team1: [string, string]; team2: [string, string]; score1: number | null; score2: number | null };
export type AmericanoStanding = { player: string; points: number; played: number; won: number; diff: number };

/** Clasificación: puntos totales, luego partidos ganados y diferencia de puntos. */
export function americanoStandings(players: string[], matches: AmericanoScore[]): AmericanoStanding[] {
  const t = new Map(players.map((p) => [p, { player: p, points: 0, played: 0, won: 0, diff: 0 }]));
  for (const m of matches) {
    if (m.score1 === null || m.score2 === null) continue;
    for (const [team, mine, theirs] of [
      [m.team1, m.score1, m.score2],
      [m.team2, m.score2, m.score1],
    ] as const) {
      for (const p of team) {
        const row = t.get(p);
        if (!row) continue;
        row.points += mine;
        row.played++;
        row.diff += mine - theirs;
        if (mine > theirs) row.won++;
      }
    }
  }
  return [...t.values()].sort((a, b) => b.points - a.points || b.won - a.won || b.diff - a.diff);
}

/** Marcador válido: enteros no negativos que suman como mucho los puntos del partido. */
export function isValidAmericanoScore(score1: number, score2: number, pointsPerMatch: number): boolean {
  return Number.isInteger(score1) && Number.isInteger(score2) && score1 >= 0 && score2 >= 0 && score1 + score2 <= pointsPerMatch && score1 + score2 > 0;
}

/** Liga por jornadas: una jornada por semana desde `start`. */
export function leagueRoundDates(rounds: number, start: Date, everyDays = 7): Date[] {
  return Array.from({ length: rounds }, (_, i) => new Date(start.getTime() + i * everyDays * 86400000));
}

/** Puntos de ranking según hasta dónde llegó una pareja en la fase final (igual que en SQL). */
export function rankingPoints(stage: "champion" | "final" | "semi" | "quarter" | "r16" | "played"): number {
  return { champion: 100, final: 60, semi: 36, quarter: 20, r16: 10, played: 5 }[stage];
}
