/**
 * Partidos: validación del marcador y ajuste dinámico de nivel.
 * Misma fórmula que la función SQL private.apply_match_levels (migración 0009):
 * la base de datos es la que guarda el nivel; esto sirve para mostrar
 * previsiones y para probar la fórmula.
 */

/** Un set: [juegos del equipo 1, juegos del equipo 2]. */
export type SetScore = [number, number];
export type Team = 1 | 2;

/** 6-0…6-4, 7-5 o 7-6. */
export function isValidSet([a, b]: SetScore): boolean {
  if (!Number.isInteger(a) || !Number.isInteger(b)) return false;
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi === 6 && lo >= 0 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6));
}

/** Equipo ganador de 1 a 3 sets, o null si el marcador no es válido. */
export function matchWinner(sets: SetScore[]): Team | null {
  if (sets.length < 1 || sets.length > 3) return null;
  let w1 = 0;
  let w2 = 0;
  for (const set of sets) {
    if (w1 === 2 || w2 === 2) return null;
    if (!isValidSet(set)) return null;
    if (set[0] > set[1]) w1++;
    else w2++;
  }
  if (w1 === w2) return null;
  return w1 > w2 ? 1 : 2;
}

/** Probabilidad de que gane el equipo con media `a` contra el de media `b`. */
export function expectedScore(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 2));
}

/** Cuánto pesa un partido según la experiencia del jugador. */
export function kFactor(matchesPlayed: number): number {
  if (matchesPlayed < 5) return 0.3;
  if (matchesPlayed < 15) return 0.2;
  return 0.12;
}

/** Multiplicador por la diferencia de juegos: de 1 (igualado) a 1,5 (paliza). */
export function marginFactor(sets: SetScore[]): number {
  const g1 = sets.reduce((s, x) => s + x[0], 0);
  const g2 = sets.reduce((s, x) => s + x[1], 0);
  return 1 + Math.min(Math.abs(g1 - g2), 8) / 16;
}

export type MatchPlayerLevel = { id: string; team: Team; level: number; matchesPlayed: number };
export type LevelChange = { id: string; before: number; after: number; delta: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Nuevo nivel de cada jugador tras un resultado válido. */
export function computeLevelChanges(players: MatchPlayerLevel[], sets: SetScore[]): LevelChange[] {
  const winner = matchWinner(sets);
  if (!winner) throw new Error("invalid_score");
  const avg = (team: Team) => {
    const ls = players.filter((p) => p.team === team).map((p) => p.level);
    return ls.reduce((s, x) => s + x, 0) / ls.length;
  };
  const e1 = expectedScore(avg(1), avg(2));
  const s1 = winner === 1 ? 1 : 0;
  const m = marginFactor(sets);
  return players.map((p) => {
    const delta = kFactor(p.matchesPlayed) * m * (p.team === 1 ? s1 - e1 : 1 - s1 - (1 - e1));
    const after = round2(Math.max(0, Math.min(7, p.level + delta)));
    return { id: p.id, before: p.level, after, delta: round2(after - p.level) };
  });
}

/** Rango de nivel por defecto al abrir un partido: ±0,5 alrededor del creador, en pasos de 0,25. */
export function defaultLevelRange(level: number): { min: number; max: number } {
  const q = (n: number) => Math.round(n * 4) / 4;
  return { min: Math.max(0, q(level - 0.5)), max: Math.min(7, q(level + 0.5)) };
}

/** Plazas libres por equipo en un partido de `maxPlayers`. */
export function freeSpots(players: { team: Team }[], maxPlayers = 4): Record<Team, number> {
  const per = maxPlayers / 2;
  return {
    1: per - players.filter((p) => p.team === 1).length,
    2: per - players.filter((p) => p.team === 2).length,
  };
}
