/**
 * Torneos: reparto en grupos, liguilla, cuadro eliminatorio con cabezas de
 * serie y byes, clasificación de grupo y horario automático.
 * Todo es lógica pura: la web la usa para generar el cuadro y la base de
 * datos lo guarda y valida (migración 0010).
 */
import { matchWinner, type SetScore } from "../matches/level";

export type DrawMatch = {
  phase: "group" | "knockout";
  group_label: string | null;
  round: number;
  position: number;
  team1_id: string | null;
  team2_id: string | null;
  /** Origen de la plaza cuando aún no se conoce el equipo: «A1» = 1º del grupo A; «W1-0» = ganador del partido ronda 1, posición 0. */
  team1_source: string | null;
  team2_source: string | null;
  status: "pending" | "bye";
};

export const groupLabel = (i: number) => String.fromCharCode(65 + i);

/** Liguilla todos contra todos (método del círculo). Devuelve jornadas de parejas. */
export function roundRobin<T>(teams: T[]): [T, T][][] {
  const list: (T | null)[] = [...teams];
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  const rounds: [T, T][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [T, T][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a !== null && b !== null && a !== undefined && b !== undefined) pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    // rota todos menos el primero
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

/**
 * Reparte equipos ordenados por cabeza de serie en grupos «en serpiente»
 * (A B C C B A…), con grupos de `size` y nunca de menos de 3.
 */
export function splitIntoGroups<T>(seeded: T[], size = 4): T[][] {
  if (seeded.length < 3) return [seeded];
  let count = Math.ceil(seeded.length / size);
  while (count > 1 && seeded.length / count < 3) count--;
  const groups: T[][] = Array.from({ length: count }, () => []);
  seeded.forEach((t, i) => {
    const lap = Math.floor(i / count);
    const idx = lap % 2 === 0 ? i % count : count - 1 - (i % count);
    groups[idx]!.push(t);
  });
  return groups;
}

export const nextPowerOfTwo = (n: number) => (n <= 1 ? 1 : 2 ** Math.ceil(Math.log2(n)));

/** Posiciones de las cabezas de serie en un cuadro (1 y 2 solo se cruzan en la final). */
export function seedPositions(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const next = order.length * 2 + 1;
    order = order.flatMap((s) => [s, next - s]);
  }
  return order;
}

/** Número de rondas de un cuadro de `size` plazas. */
export const roundsFor = (size: number) => Math.max(1, Math.log2(size));

/**
 * Cuadro eliminatorio. `entries` en orden de cabeza de serie: cada uno es un
 * equipo ({ team }) o un origen pendiente ({ source: "A1" }). Los huecos
 * sobrantes son byes: el favorito pasa directo a la ronda 2.
 */
export function knockoutDraw(entries: ({ team: string } | { source: string })[]): DrawMatch[] {
  const size = Math.max(2, nextPowerOfTwo(entries.length));
  const rounds = roundsFor(size);
  const slots = seedPositions(size).map((seed) => entries[seed - 1] ?? null);
  const matches: DrawMatch[] = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let p = 0; p < count; p++) {
      matches.push({
        phase: "knockout",
        group_label: null,
        round: r,
        position: p,
        team1_id: null,
        team2_id: null,
        team1_source: r === 1 ? null : `W${r - 1}-${p * 2}`,
        team2_source: r === 1 ? null : `W${r - 1}-${p * 2 + 1}`,
        status: "pending",
      });
    }
  }
  const find = (r: number, p: number) => matches.find((m) => m.round === r && m.position === p)!;
  for (let p = 0; p < size / 2; p++) {
    const m = find(1, p);
    const [a, b] = [slots[p * 2] ?? null, slots[p * 2 + 1] ?? null];
    for (const [entry, side] of [[a, 1], [b, 2]] as const) {
      if (!entry) continue;
      if ("team" in entry) m[side === 1 ? "team1_id" : "team2_id"] = entry.team;
      else m[side === 1 ? "team1_source" : "team2_source"] = entry.source;
    }
    if (!a || !b) {
      m.status = "bye";
      const through = a ?? b;
      if (through && rounds > 1) {
        const next = find(2, Math.floor(p / 2));
        const side = p % 2 === 0 ? 1 : 2;
        if ("team" in through) {
          next[side === 1 ? "team1_id" : "team2_id"] = through.team;
          next[side === 1 ? "team1_source" : "team2_source"] = null;
        } else {
          next[side === 1 ? "team1_source" : "team2_source"] = through.source;
        }
      }
    }
  }
  return matches;
}

/** Grupos + fase final: los `qualifiers` primeros de cada grupo pasan al cuadro. */
export function groupsKnockoutDraw(seededTeams: string[], groupSize = 4, qualifiers = 2): DrawMatch[] {
  const groups = splitIntoGroups(seededTeams, groupSize);
  const out: DrawMatch[] = [];
  groups.forEach((g, gi) => {
    roundRobin(g).forEach((pairs, ri) =>
      pairs.forEach(([a, b], pi) =>
        out.push({
          phase: "group",
          group_label: groupLabel(gi),
          round: ri + 1,
          position: pi,
          team1_id: a,
          team2_id: b,
          team1_source: null,
          team2_source: null,
          status: "pending",
        }),
      ),
    );
  });
  // Cabezas: todos los 1º, luego los 2º… (así 1º y 2º del mismo grupo no se cruzan en la primera ronda)
  const q = Math.min(qualifiers, Math.min(...groups.map((g) => g.length)));
  const entries: { source: string }[] = [];
  for (let pos = 1; pos <= q; pos++) groups.forEach((_, gi) => entries.push({ source: `${groupLabel(gi)}${pos}` }));
  if (entries.length >= 2) out.push(...knockoutDraw(entries));
  return out;
}

export type GroupResult = { team1_id: string; team2_id: string; sets: SetScore[] };
export type Standing = {
  team: string;
  played: number;
  won: number;
  lost: number;
  setsFor: number;
  setsAgainst: number;
  gamesFor: number;
  gamesAgainst: number;
};

/** Clasificación: victorias, diferencia de sets, diferencia de juegos y enfrentamiento directo. */
export function groupStandings(teams: string[], results: GroupResult[]): Standing[] {
  const table = new Map<string, Standing>(
    teams.map((t) => [t, { team: t, played: 0, won: 0, lost: 0, setsFor: 0, setsAgainst: 0, gamesFor: 0, gamesAgainst: 0 }]),
  );
  for (const r of results) {
    const w = matchWinner(r.sets);
    const a = table.get(r.team1_id);
    const b = table.get(r.team2_id);
    if (!w || !a || !b) continue;
    a.played++;
    b.played++;
    (w === 1 ? a : b).won++;
    (w === 1 ? b : a).lost++;
    for (const [g1, g2] of r.sets) {
      a.gamesFor += g1;
      a.gamesAgainst += g2;
      b.gamesFor += g2;
      b.gamesAgainst += g1;
      if (g1 > g2) {
        a.setsFor++;
        b.setsAgainst++;
      } else {
        b.setsFor++;
        a.setsAgainst++;
      }
    }
  }
  const headToHead = (x: string, y: string) => {
    const r = results.find((m) => (m.team1_id === x && m.team2_id === y) || (m.team1_id === y && m.team2_id === x));
    if (!r) return 0;
    const w = matchWinner(r.sets);
    const winner = w === 1 ? r.team1_id : r.team2_id;
    return winner === x ? -1 : 1;
  };
  return [...table.values()].sort(
    (x, y) =>
      y.won - x.won ||
      y.setsFor - y.setsAgainst - (x.setsFor - x.setsAgainst) ||
      y.gamesFor - y.gamesAgainst - (x.gamesFor - x.gamesAgainst) ||
      headToHead(x.team, y.team),
  );
}

export type ScheduleItem = { id: string; phase: "group" | "knockout"; round: number; position: number; group_label: string | null };
export type ScheduledSlot = { id: string; court_id: string; scheduled_at: string };

/**
 * Horario automático: primero todos los partidos de grupos y después cada
 * ronda eliminatoria, en turnos de `slotMinutes` desde `start` y repartidos
 * por las pistas. Un equipo nunca juega dos partidos en el mismo turno, y
 * una ronda eliminatoria empieza en el turno siguiente al final de la anterior.
 */
export function autoSchedule(
  items: (ScheduleItem & { team1_id?: string | null; team2_id?: string | null })[],
  courtIds: string[],
  start: Date,
  slotMinutes: number,
): ScheduledSlot[] {
  if (courtIds.length === 0) return [];
  const stages: (typeof items)[] = [];
  const groups = items.filter((m) => m.phase === "group");
  if (groups.length) stages.push(groups.sort((a, b) => a.round - b.round || (a.group_label ?? "").localeCompare(b.group_label ?? "") || a.position - b.position));
  const rounds = [...new Set(items.filter((m) => m.phase === "knockout").map((m) => m.round))].sort((a, b) => a - b);
  for (const r of rounds) stages.push(items.filter((m) => m.phase === "knockout" && m.round === r).sort((a, b) => a.position - b.position));

  const out: ScheduledSlot[] = [];
  let turn = 0;
  for (const stage of stages) {
    const pending = [...stage];
    while (pending.length > 0) {
      const busy = new Set<string>();
      const at = new Date(start.getTime() + turn * slotMinutes * 60000).toISOString();
      let court = 0;
      for (let i = 0; i < pending.length && court < courtIds.length; ) {
        const m = pending[i]!;
        const teams = [m.team1_id, m.team2_id].filter(Boolean) as string[];
        if (teams.some((t) => busy.has(t))) {
          i++;
          continue;
        }
        teams.forEach((t) => busy.add(t));
        out.push({ id: m.id, court_id: courtIds[court++]!, scheduled_at: at });
        pending.splice(i, 1);
      }
      turn++;
    }
  }
  return out;
}
