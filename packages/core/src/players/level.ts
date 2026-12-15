/**
 * Cuestionario de nivel inicial (escala PuntoLab 0–7).
 * Solo sirve para el primer emparejamiento: a partir de la fase 6 el nivel
 * lo ajustan los resultados de los partidos.
 */

export const LEVEL_QUESTIONS = [
  {
    id: "experience",
    options: [
      { id: "lt6m", points: 0 },
      { id: "6m2y", points: 1 },
      { id: "2y5y", points: 2 },
      { id: "gt5y", points: 3 },
    ],
  },
  {
    id: "frequency",
    options: [
      { id: "occasional", points: 0 },
      { id: "weekly", points: 1 },
      { id: "several", points: 2 },
    ],
  },
  {
    id: "competition",
    options: [
      { id: "never", points: 0 },
      { id: "local", points: 1 },
      { id: "national", points: 3 },
      { id: "pro", points: 4 },
    ],
  },
  {
    id: "rivals",
    options: [
      { id: "beginners", points: 0 },
      { id: "intermediate", points: 1 },
      { id: "advanced", points: 2 },
      { id: "competitive", points: 3 },
    ],
  },
  {
    id: "coaching",
    options: [
      { id: "never", points: 0 },
      { id: "some", points: 1 },
      { id: "regular", points: 2 },
    ],
  },
  {
    id: "otherSport",
    options: [
      { id: "none", points: 0 },
      { id: "other", points: 1 },
      { id: "racket", points: 2 },
    ],
  },
] as const;

export type LevelQuestion = (typeof LEVEL_QUESTIONS)[number];
export type LevelQuestionId = LevelQuestion["id"];
export type LevelAnswers = Record<LevelQuestionId, string>;

export const MIN_INITIAL_LEVEL = 0.5;
/** El cuestionario nunca da más de 6,5: el 7 se reserva a niveles verificados. */
export const MAX_INITIAL_LEVEL = 6.5;

const MAX_POINTS = LEVEL_QUESTIONS.reduce(
  (sum, q) => sum + Math.max(...q.options.map((o) => o.points)),
  0,
);

/** Devuelve el nivel inicial redondeado a 0,25, o null si falta alguna respuesta válida. */
export function computeInitialLevel(answers: Partial<Record<string, string>>): number | null {
  let points = 0;
  for (const question of LEVEL_QUESTIONS) {
    const answer = answers[question.id];
    const option = question.options.find((o) => o.id === answer);
    if (!option) return null;
    points += option.points;
  }
  const raw = MIN_INITIAL_LEVEL + (points / MAX_POINTS) * (MAX_INITIAL_LEVEL - MIN_INITIAL_LEVEL);
  return Math.round(raw * 4) / 4;
}

/** Formato visible del nivel: 3,25 → "3.25" (la interfaz lo localiza). */
export function formatLevel(level: number): string {
  return level.toFixed(2);
}
