import { describe, expect, it } from "vitest";
import { computeLevelChanges, defaultLevelRange, expectedScore, freeSpots, matchWinner } from "./level";

describe("marcador", () => {
  it("acepta resultados normales de pádel", () => {
    expect(matchWinner([[6, 3], [6, 4]])).toBe(1);
    expect(matchWinner([[4, 6], [7, 6], [5, 7]])).toBe(2);
    expect(matchWinner([[7, 5]])).toBe(1);
  });
  it("rechaza sets imposibles, empates y sets de sobra", () => {
    expect(matchWinner([[6, 5]])).toBeNull();
    expect(matchWinner([[8, 6]])).toBeNull();
    expect(matchWinner([[6, 3], [3, 6]])).toBeNull();
    expect(matchWinner([[6, 3], [6, 4], [6, 2]])).toBeNull();
    expect(matchWinner([])).toBeNull();
  });
});

describe("nivel dinámico", () => {
  const four = (l1: number, l2: number, played = 0) => [
    { id: "a", team: 1 as const, level: l1, matchesPlayed: played },
    { id: "b", team: 1 as const, level: l1, matchesPlayed: played },
    { id: "c", team: 2 as const, level: l2, matchesPlayed: played },
    { id: "d", team: 2 as const, level: l2, matchesPlayed: played },
  ];

  it("igualados: sube quien gana y baja quien pierde lo mismo (como la prueba SQL)", () => {
    const ch = computeLevelChanges(four(3, 3), [[6, 3], [6, 4]]);
    expect(ch.map((c) => c.after)).toEqual([3.2, 3.2, 2.8, 2.8]);
  });

  it("ganar al favorito da más que ganar al débil", () => {
    const vsStrong = computeLevelChanges(four(3, 4), [[6, 4], [6, 4]])[0]!.delta;
    const vsWeak = computeLevelChanges(four(3, 2), [[6, 4], [6, 4]])[0]!.delta;
    expect(vsStrong).toBeGreaterThan(vsWeak);
  });

  it("los veteranos cambian menos y el nivel no sale de 0–7", () => {
    const rookie = computeLevelChanges(four(3, 3, 0), [[6, 0], [6, 0]])[0]!.delta;
    const vet = computeLevelChanges(four(3, 3, 30), [[6, 0], [6, 0]])[0]!.delta;
    expect(vet).toBeLessThan(rookie);
    expect(computeLevelChanges(four(6.95, 3), [[6, 0], [6, 0]])[0]!.after).toBeLessThanOrEqual(7);
  });

  it("probabilidad esperada", () => {
    expect(expectedScore(3, 3)).toBe(0.5);
    expect(expectedScore(4, 3)).toBeCloseTo(0.76, 2);
  });
});

describe("utilidades", () => {
  it("rango por defecto y plazas libres", () => {
    expect(defaultLevelRange(3.1)).toEqual({ min: 2.5, max: 3.5 });
    expect(defaultLevelRange(6.9)).toEqual({ min: 6.5, max: 7 });
    expect(freeSpots([{ team: 1 }, { team: 2 }, { team: 2 }])).toEqual({ 1: 1, 2: 0 });
  });
});
