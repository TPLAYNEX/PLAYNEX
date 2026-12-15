import { describe, expect, it } from "vitest";
import { computeInitialLevel, LEVEL_QUESTIONS, MAX_INITIAL_LEVEL, MIN_INITIAL_LEVEL } from "./level";

const lowest = Object.fromEntries(LEVEL_QUESTIONS.map((q) => [q.id, q.options[0]!.id]));
const highest = Object.fromEntries(LEVEL_QUESTIONS.map((q) => [q.id, q.options.at(-1)!.id]));

describe("nivel inicial", () => {
  it("un principiante absoluto empieza en el mínimo", () => {
    expect(computeInitialLevel(lowest)).toBe(MIN_INITIAL_LEVEL);
  });

  it("las respuestas máximas no pasan de 6,5", () => {
    expect(computeInitialLevel(highest)).toBe(MAX_INITIAL_LEVEL);
  });

  it("un jugador intermedio queda en la zona media", () => {
    const level = computeInitialLevel({
      experience: "2y5y",
      frequency: "weekly",
      competition: "local",
      rivals: "intermediate",
      coaching: "some",
      otherSport: "other",
    });
    expect(level).not.toBeNull();
    expect(level!).toBeGreaterThanOrEqual(2.5);
    expect(level!).toBeLessThanOrEqual(3.5);
  });

  it("redondea a cuartos de punto", () => {
    const level = computeInitialLevel({ ...lowest, experience: "6m2y" })!;
    expect((level * 4) % 1).toBe(0);
  });

  it("si falta una respuesta o es inventada, no calcula", () => {
    const { otherSport: _omit, ...incomplete } = highest;
    expect(computeInitialLevel(incomplete)).toBeNull();
    expect(computeInitialLevel({ ...highest, otherSport: "pro" })).toBeNull();
  });
});
