/**
 * PuntoLab Vision · motor de entrenamiento personalizado.
 * 1) Prioriza los errores (impacto × distancia a la referencia × confianza).
 * 2) Elige ejercicios de la biblioteca para los focos, según nivel y edad.
 * 3) Reparte sesiones semanales según la disponibilidad del jugador.
 * 4) Al reevaluar, decide por foco: conseguido, progresar, cambiar variante o bajar dificultad.
 * Todo son reglas explícitas y explicadas; no hay «aprendizaje» hasta la Fase 8.
 */
import type { Evaluation, MethodologyConfig, Scale } from "./methodology";

export type Exercise = {
  id: string;
  code: string;
  name: string;
  targets: string[];
  level_min: number;
  level_max: number;
  min_age: number;
  minutes: number;
  difficulty: number;
};

export type FocusDecision = "new" | "achieved" | "progress" | "change_variant" | "easier";
export type Focus = {
  indicator: string;
  label: string;
  priority: number;
  current: number | null; // puntuación actual 0–10
  targetScore: number; // puntuación objetivo
  targetValue: string; // objetivo medible en la unidad de la métrica
  decision: FocusDecision;
  reason: string;
};
export type PlannedSession = { week: number; position: number; exercises: { exercise_id: string; code: string; name: string; minutes: number }[] };
export type Plan = { focus: Focus[]; sessions: PlannedSession[]; reevaluateAfterDays: number };

/** Objetivo medible a partir de la escala: llegar a «bueno» o, si ya se está, a «excelente». */
export function targetFor(scale: Scale, unit: string, currentValue: number | null): string {
  const u = unit ? ` ${unit}` : "";
  if (scale.type === "range") return `entre ${scale.min} y ${scale.max}${u}`;
  if (scale.type === "higher") return `${currentValue !== null && currentValue >= scale.good ? scale.excellent : scale.good}${u} o más`;
  return `${currentValue !== null && currentValue <= scale.good ? scale.excellent : scale.good}${u} o menos`;
}

/**
 * Elige ejercicios para un foco: los que trabajan ese indicador y encajan con
 * el nivel y la edad. `shift` mueve la dificultad (+1 más difícil, −1 más fácil);
 * `avoid` evita repetir los del plan anterior cuando toca cambiar de variante.
 */
export function pickExercises(
  library: Exercise[],
  indicator: string,
  player: { level: number; age: number | null },
  shift = 0,
  avoid: string[] = [],
  max = 2,
): Exercise[] {
  const fits = library.filter(
    (e) => e.targets.includes(indicator) && player.level >= e.level_min && player.level <= e.level_max && (player.age === null || player.age >= e.min_age),
  );
  const ideal = Math.min(5, Math.max(1, Math.round(1 + player.level / 2) + shift));
  return [...fits]
    .sort((a, b) => Number(avoid.includes(a.id)) - Number(avoid.includes(b.id)) || Math.abs(a.difficulty - ideal) - Math.abs(b.difficulty - ideal) || a.code.localeCompare(b.code))
    .slice(0, max);
}

/** Decide qué hacer con cada foco del plan anterior a la vista de la nueva evaluación. */
export function adaptFocus(previous: Focus[], current: Evaluation, previousAdherence: number | null): Map<string, { decision: FocusDecision; reason: string }> {
  const out = new Map<string, { decision: FocusDecision; reason: string }>();
  for (const f of previous) {
    const now = current.indicators.find((i) => i.code === f.indicator)?.score ?? null;
    if (now === null) {
      out.set(f.indicator, { decision: "change_variant", reason: "No se pudo volver a medir con este vídeo; se mantiene el foco con otros ejercicios" });
      continue;
    }
    const delta = f.current === null ? 0 : now - f.current;
    if (now >= f.targetScore) out.set(f.indicator, { decision: "achieved", reason: `Objetivo conseguido (${now.toFixed(1)} sobre 10)` });
    else if (delta >= 1) out.set(f.indicator, { decision: "progress", reason: `Mejora de ${delta.toFixed(1)} puntos: se sube la dificultad` });
    else if (delta <= -1) out.set(f.indicator, { decision: "easier", reason: `Baja ${Math.abs(delta).toFixed(1)} puntos: se vuelve a ejercicios más sencillos` });
    else
      out.set(f.indicator, {
        decision: "change_variant",
        reason:
          previousAdherence !== null && previousAdherence < 0.5
            ? "Sin cambios y menos de la mitad de las sesiones hechas: se mantiene el foco y se ajusta la carga"
            : "Sin cambios claros: se prueba con otros ejercicios",
      });
  }
  return out;
}

/** Construye el plan: focos priorizados, ejercicios y sesiones de las próximas semanas. */
export function buildPlan(input: {
  evaluation: Evaluation;
  config: MethodologyConfig;
  library: Exercise[];
  player: { level: number; age: number | null; sessionsPerWeek: number; sessionMinutes: number };
  previous?: { focus: Focus[]; exerciseIds: string[]; adherence: number | null } | null;
}): Plan {
  const { evaluation, config, library, player } = input;
  const decisions = input.previous ? adaptFocus(input.previous.focus, evaluation, input.previous.adherence) : new Map();
  const def = (code: string) => config.indicators.find((i) => i.code === code)!;

  // Focos que siguen (no conseguidos) + nuevos errores por prioridad, hasta focusCount
  const kept = (input.previous?.focus ?? []).filter((f) => decisions.get(f.indicator)?.decision !== "achieved").map((f) => f.indicator);
  const ordered = [...kept, ...evaluation.issues.map((i) => i.indicator).filter((c) => !kept.includes(c))].slice(0, config.rules.focusCount);

  const focus: Focus[] = ordered.map((code) => {
    const ind = evaluation.indicators.find((i) => i.code === code)!;
    const issue = evaluation.issues.find((i) => i.indicator === code);
    const d = decisions.get(code);
    return {
      indicator: code,
      label: def(code).issue,
      priority: issue?.priority ?? 0,
      current: ind.score,
      targetScore: ind.score !== null && ind.score >= 7 ? 9 : 7,
      targetValue: targetFor(def(code).scale, ind.unit, ind.value),
      decision: d?.decision ?? "new",
      reason: d?.reason ?? `Error prioritario: impacto ${def(code).impact}/5 y puntuación ${ind.score?.toFixed(1) ?? "—"}`,
    };
  });

  const chosen = focus.map((f) =>
    pickExercises(
      library,
      f.indicator,
      player,
      f.decision === "progress" ? 1 : f.decision === "easier" ? -1 : 0,
      f.decision === "change_variant" ? input.previous?.exerciseIds ?? [] : [],
    ),
  );

  // Sesiones: se alternan los ejercicios de los focos hasta llenar los minutos de cada sesión
  const pool = chosen.flat();
  const sessions: PlannedSession[] = [];
  if (pool.length) {
    let k = 0;
    for (let week = 1; week <= config.rules.weeks; week++) {
      for (let position = 1; position <= player.sessionsPerWeek; position++) {
        const exercises: PlannedSession["exercises"] = [];
        let minutes = 0;
        const used = new Set<string>();
        while (minutes < player.sessionMinutes && used.size < pool.length) {
          const e = pool[k % pool.length]!;
          k++;
          if (used.has(e.id)) continue;
          used.add(e.id);
          const m = Math.min(e.minutes, player.sessionMinutes - minutes);
          exercises.push({ exercise_id: e.id, code: e.code, name: e.name, minutes: m });
          minutes += m;
        }
        sessions.push({ week, position, exercises });
      }
    }
  }
  return { focus, sessions, reevaluateAfterDays: config.rules.reevaluateAfterDays };
}
