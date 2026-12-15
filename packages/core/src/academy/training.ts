/**
 * Entrenamientos de academia: una lista de ejercicios, cada uno con la parte del entrenamiento
 * en la que va, el tipo de ejercicio, su duración y la descripción del entrenador.
 */

/** Partes del entrenamiento, en el orden en que se hacen. */
export const TRAINING_PHASES = ["warmup", "activation", "technical", "tactical", "dynamic"] as const;
export type TrainingPhase = (typeof TRAINING_PHASES)[number];

/** Tipo de ejercicio. */
export const EXERCISE_KINDS = ["attack", "transition", "defense", "tactical", "live_ball"] as const;
export type ExerciseKind = (typeof EXERCISE_KINDS)[number];

export type TrainingExercise = { phase: TrainingPhase; kind: ExerciseKind; minutes: number; text: string };

export const MAX_EXERCISES = 60;
export const MAX_MINUTES = 240;

/**
 * Limpia y valida los ejercicios que llegan del formulario. Devuelve los válidos (las filas sin
 * descripción no cuentan) o un error con la posición (empezando en 1) del primero que esté mal.
 */
export function parseExercises(input: unknown): { exercises: TrainingExercise[] } | { error: "invalid"; row: number } {
  if (!Array.isArray(input)) return { error: "invalid", row: 0 };
  const out: TrainingExercise[] = [];
  for (const [i, raw] of input.entries()) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const text = String(r.text ?? "").trim().slice(0, 2000);
    const minutes = Number(r.minutes);
    if (!text) continue; // fila sin descripción: no cuenta
    if (
      !(TRAINING_PHASES as readonly string[]).includes(String(r.phase)) ||
      !(EXERCISE_KINDS as readonly string[]).includes(String(r.kind)) ||
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > MAX_MINUTES
    ) {
      return { error: "invalid", row: i + 1 };
    }
    out.push({ phase: r.phase as TrainingPhase, kind: r.kind as ExerciseKind, minutes, text });
    if (out.length > MAX_EXERCISES) return { error: "invalid", row: i + 1 };
  }
  return { exercises: out };
}

/** Minutos totales y por parte del entrenamiento. */
export function trainingMinutes(exercises: TrainingExercise[]): { total: number; byPhase: Record<TrainingPhase, number> } {
  const byPhase = Object.fromEntries(TRAINING_PHASES.map((p) => [p, 0])) as Record<TrainingPhase, number>;
  for (const e of exercises) byPhase[e.phase] += e.minutes;
  return { total: exercises.reduce((s, e) => s + e.minutes, 0), byPhase };
}

/** Ejercicios agrupados por parte, en el orden del entrenamiento (sin partes vacías). */
export function groupByPhase(exercises: TrainingExercise[]): { phase: TrainingPhase; exercises: TrainingExercise[] }[] {
  return TRAINING_PHASES.map((phase) => ({ phase, exercises: exercises.filter((e) => e.phase === phase) })).filter((g) => g.exercises.length);
}
