import { describe, expect, it } from "vitest";
import { americanoSchedule, americanoStandings, isValidAmericanoScore, leagueRoundDates } from "./americano";

const ps = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe("americano", () => {
  it("con 8 jugadores: 7 rondas, 2 pistas, cada uno con cada compañero una vez", () => {
    const s = americanoSchedule(ps(8));
    expect(Math.max(...s.map((m) => m.round))).toBe(7);
    expect(s.every((m) => m.court <= 2)).toBe(true);
    const partners = s.flatMap((m) => [m.team1, m.team2]).map((t) => [...t].sort().join("-"));
    expect(new Set(partners).size).toBe(28);
    for (let r = 1; r <= 7; r++) {
      const inRound = s.filter((m) => m.round === r).flatMap((m) => [...m.team1, ...m.team2]);
      expect(new Set(inRound).size).toBe(8);
    }
  });
  it("se puede limitar el número de rondas y exige múltiplos de 4", () => {
    expect(americanoSchedule(ps(12), 4).filter((m) => m.round === 4)).toHaveLength(3);
    expect(() => americanoSchedule(ps(6))).toThrow();
  });
  it("clasificación por puntos", () => {
    const st = americanoStandings(ps(4), [
      { team1: ["p1", "p2"], team2: ["p3", "p4"], score1: 15, score2: 9 },
      { team1: ["p1", "p3"], team2: ["p2", "p4"], score1: 10, score2: 14 },
    ]);
    expect(st.map((x) => x.player)).toEqual(["p2", "p1", "p4", "p3"]);
    expect(st[0]!.points).toBe(29);
  });
  it("valida marcadores y fechas de liga", () => {
    expect(isValidAmericanoScore(13, 11, 24)).toBe(true);
    expect(isValidAmericanoScore(20, 10, 24)).toBe(false);
    expect(isValidAmericanoScore(0, 0, 24)).toBe(false);
    expect(leagueRoundDates(3, new Date("2027-01-04T18:00:00Z")).map((d) => d.toISOString().slice(0, 10))).toEqual([
      "2027-01-04",
      "2027-01-11",
      "2027-01-18",
    ]);
  });
});
