import { describe, expect, it } from "vitest";
import { groupByPhase, parseExercises, trainingMinutes } from "./training";

describe("entrenamientos de academia", () => {
  it("valida y limpia los ejercicios", () => {
    const r = parseExercises([
      { phase: "warmup", kind: "live_ball", minutes: "10", text: " Peloteo " },
      { phase: "technical", kind: "attack", minutes: 0, text: "" }, // vacía: se ignora
      { phase: "tactical", kind: "defense", minutes: 20, text: "Defensa de globo" },
    ]);
    expect("exercises" in r && r.exercises.length).toBe(2);
    expect("exercises" in r && r.exercises[0]!.text).toBe("Peloteo");
    expect("exercises" in r && r.exercises[0]!.minutes).toBe(10);
  });
  it("rechaza tipos, partes o minutos que no existen", () => {
    expect(parseExercises([{ phase: "warmup", kind: "magia", minutes: 10, text: "x" }])).toEqual({ error: "invalid", row: 1 });
    expect(parseExercises([{ phase: "x", kind: "attack", minutes: 10, text: "x" }])).toEqual({ error: "invalid", row: 1 });
    expect(parseExercises([{ phase: "warmup", kind: "attack", minutes: 999, text: "x" }])).toEqual({ error: "invalid", row: 1 });
    // sin descripción no cuenta (fila a medio rellenar)
    expect(parseExercises([{ phase: "warmup", kind: "attack", minutes: 10, text: "" }])).toEqual({ exercises: [] });
  });
  it("suma los minutos y agrupa por partes en orden", () => {
    const ex = [
      { phase: "tactical" as const, kind: "transition" as const, minutes: 20, text: "a" },
      { phase: "warmup" as const, kind: "live_ball" as const, minutes: 10, text: "b" },
      { phase: "tactical" as const, kind: "attack" as const, minutes: 15, text: "c" },
    ];
    expect(trainingMinutes(ex).total).toBe(45);
    expect(trainingMinutes(ex).byPhase.tactical).toBe(35);
    expect(groupByPhase(ex).map((g) => g.phase)).toEqual(["warmup", "tactical"]);
  });
});
