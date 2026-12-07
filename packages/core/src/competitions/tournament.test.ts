import { describe, expect, it } from "vitest";
import {
  autoSchedule,
  groupStandings,
  groupsKnockoutDraw,
  knockoutDraw,
  roundRobin,
  seedPositions,
  splitIntoGroups,
} from "./tournament";

const teams = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

describe("liguilla y grupos", () => {
  it("todos contra todos sin repetir", () => {
    const rounds = roundRobin(teams(4));
    const pairs = rounds.flat().map(([a, b]) => [a, b].sort().join("-"));
    expect(rounds).toHaveLength(3);
    expect(new Set(pairs).size).toBe(6);
    expect(roundRobin(teams(3)).flat()).toHaveLength(3);
  });
  it("reparte en serpiente y nunca deja grupos de menos de 3", () => {
    expect(splitIntoGroups(teams(8), 4)).toEqual([
      ["t1", "t4", "t5", "t8"],
      ["t2", "t3", "t6", "t7"],
    ]);
    expect(splitIntoGroups(teams(10), 4).map((g) => g.length)).toEqual([3, 3, 4]);
    expect(splitIntoGroups(teams(5), 4).map((g) => g.length)).toEqual([5]);
  });
});

describe("cuadro eliminatorio", () => {
  it("cabezas 1 y 2 solo en la final", () => {
    expect(seedPositions(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
  it("con 6 parejas, las 2 primeras pasan directas a semifinales", () => {
    const d = knockoutDraw(teams(6).map((team) => ({ team })));
    expect(d.filter((m) => m.round === 1)).toHaveLength(4);
    expect(d.filter((m) => m.status === "bye")).toHaveLength(2);
    const semis = d.filter((m) => m.round === 2);
    expect(semis.map((m) => m.team1_id)).toEqual(["t1", "t2"]);
    expect(d.filter((m) => m.round === 3)).toHaveLength(1);
  });
  it("grupos + cuadro: 1º y 2º del mismo grupo no se cruzan al empezar", () => {
    const d = groupsKnockoutDraw(teams(8));
    expect(d.filter((m) => m.phase === "group")).toHaveLength(12);
    const r1 = d.filter((m) => m.phase === "knockout" && m.round === 1);
    expect(r1.map((m) => `${m.team1_source}-${m.team2_source}`)).toEqual(["A1-B2", "B1-A2"]);
  });
});

describe("clasificación y horario", () => {
  it("ordena por victorias y desempata por sets y juegos", () => {
    const s = groupStandings(["a", "b", "c"], [
      { team1_id: "a", team2_id: "b", sets: [[6, 2], [6, 2]] },
      { team1_id: "b", team2_id: "c", sets: [[6, 4], [6, 4]] },
      { team1_id: "c", team2_id: "a", sets: [[6, 4], [3, 6], [7, 5]] },
    ]);
    expect(s.map((x) => x.team)).toEqual(["a", "b", "c"]);
    expect(s[0]).toMatchObject({ won: 1, lost: 1, setsFor: 3, setsAgainst: 2 });
  });
  it("nadie juega dos partidos a la vez y las rondas van en orden", () => {
    const d = groupsKnockoutDraw(teams(8)).map((m, i) => ({ ...m, id: `m${i}` }));
    const plan = autoSchedule(d, ["p1", "p2", "p3"], new Date("2026-12-26T09:00:00Z"), 90);
    expect(plan).toHaveLength(d.length);
    const at = (id: string) => plan.find((p) => p.id === id)!.scheduled_at;
    for (const t of plan) {
      const m = d.find((x) => x.id === t.id)!;
      const same = plan.filter((p) => p.scheduled_at === t.scheduled_at).map((p) => d.find((x) => x.id === p.id)!);
      for (const team of [m.team1_id, m.team2_id].filter(Boolean)) {
        expect(same.filter((o) => o.team1_id === team || o.team2_id === team)).toHaveLength(1);
      }
    }
    const lastGroup = Math.max(...d.filter((m) => m.phase === "group").map((m) => Date.parse(at(m.id))));
    const firstKo = Math.min(...d.filter((m) => m.phase === "knockout").map((m) => Date.parse(at(m.id))));
    expect(firstKo).toBeGreaterThan(lastGroup);
  });
});
