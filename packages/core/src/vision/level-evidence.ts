/**
 * GNOHUB V3 · regla general de evidencia ESPECÍFICA para niveles altos (8, 9 y 10). Trazable y sin
 * restas: solo puede MANTENER o BAJAR un nivel hasta el que la evidencia demuestra.
 *
 *  - Nivel 8 exige una evidencia de nivel 8; nivel 9, una de nivel 9; nivel 10, una de nivel 9 y otra de 10
 *    (la escala define el 10 como «como 9 y …»).
 *  - Una evidencia cuenta solo si: (1) cita al menos una imagen; (2) no es genérica ni una ausencia de
 *    errores («sin fallos», «buena ejecución», «correcto»…); (3) coincide con el rasgo que la ESCALA
 *    describe para ese apartado y nivel (al menos una palabra significativa en común); (4) no repite una
 *    evidencia ya usada en otro criterio o en otro nivel.
 *  - Si falta, el criterio queda en el nivel inferior realmente demostrado: 9 si se demuestra el 9, 8 si
 *    se demuestra el 8, y 7 en otro caso (7 solo exige la evidencia general que ya se comprobó).
 *  - Lo no observable sigue siendo no observable: la invisibilidad no penaliza. No se lee la mano ni el
 *    lado del golpe, no hay restas constantes ni objetivos, y las deficiencias siguen bajando solo su
 *    criterio de origen (esta regla no vuelve a descontarlas).
 */
import type { CriterionV3, SectionV3 } from "./eval-v3";
import type { Rubric } from "./rubric-volea";

export const LEVEL_RULE_VERSION = "evidencia-especifica-8-10-v1";

export type LevelEvidence = { level: number; text: string; frames: string[] };
export type LevelTrace = { section: string; criterion: string; from: number; to: number; reasons: string[] };

/** Ausencias de error o fórmulas genéricas: no demuestran ningún nivel. */
const GENERIC = [
  /\bsin\s+(errores?|fallos?|defectos?|problemas?|nada\s+que\s+corregir)\b/,
  /\bno\s+(se\s+)?(aprecia|observa|ve|detecta)n?\s+(errores?|fallos?|defectos?|problemas?)\b/,
  /\bningun[ao]?\s+(error|fallo|defecto)\b/,
  /^(muy\s+)?(buen[ao]|correct[ao]|adecuad[ao]|bien|excelente|perfect[ao]|limpi[ao])(\s+(tecnica|ejecucion|golpe|movimiento))?$/,
  /^(buena|correcta|adecuada)\s+(tecnica|ejecucion)/,
];
/** Palabras sin valor para distinguir rasgos. */
const STOP = new Set(["como", "sobre", "durante", "entre", "hasta", "desde", "hacia", "visible", "toda", "todo", "fase", "algo", "poco", "pero", "porque", "tiene", "tras", "antes", "despues", "cuando", "donde", "nivel", "nota", "golpe"]);

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const stems = (s: string) => new Set(normalize(s).split(" ").filter((w) => w.length >= 5 && !STOP.has(w)).map((w) => w.slice(0, 5)));

export function isGenericEvidence(text: string): boolean {
  const n = normalize(text);
  return !n || GENERIC.some((re) => re.test(n));
}

/** Raíces significativas del rasgo de la escala para un apartado y nivel (en el 10, solo lo que añade al 9). */
export function levelStems(rubric: Rubric, section: string, level: 8 | 9 | 10): Set<string> {
  const s = rubric.sections.find((x) => x.key === section);
  const text = s?.levels.find(([n]) => n === String(level))?.[1] ?? "";
  return stems(text.replace(/^como\s+\d+\s+(y|con)\s+/i, ""));
}

/** Aplica la regla a todos los criterios. Devuelve los apartados ajustados y la traza de cada cambio. */
export function applyLevelEvidence(sections: SectionV3[], rubric: Rubric): { sections: SectionV3[]; trace: LevelTrace[] } {
  const used = new Set<string>();
  const trace: LevelTrace[] = [];
  const out = sections.map((s) => ({
    ...s,
    criteria: s.criteria.map((c): CriterionV3 => {
      if (c.level === null || c.status === "not_observable" || c.level < 8) return c;
      const reasons: string[] = [];
      const ok = (lv: 8 | 9 | 10) => {
        const keys = levelStems(rubric, s.key, lv);
        const items = (c.levelEvidence ?? []).filter((e) => Math.round(e.level) === lv);
        if (!items.length) return void reasons.push(`sin evidencia específica de nivel ${lv}`), false;
        for (const e of items) {
          const n = normalize(e.text);
          if (!e.frames?.length) reasons.push(`nivel ${lv}: evidencia sin imágenes`);
          else if (isGenericEvidence(e.text)) reasons.push(`nivel ${lv}: evidencia genérica o ausencia de errores`);
          else if (used.has(n)) reasons.push(`nivel ${lv}: evidencia repetida de otro criterio o nivel`);
          else if (![...stems(e.text)].some((w) => keys.has(w))) reasons.push(`nivel ${lv}: no coincide con el rasgo de la escala`);
          else {
            used.add(n);
            return true;
          }
        }
        return false;
      };
      // Se comprueba de arriba abajo y se queda en el nivel más alto realmente demostrado
      let to: number = c.level;
      if (c.level >= 10) {
        const p9 = ok(9);
        const p10 = p9 && ok(10);
        if (!p10) to = p9 ? 9 : ok(8) ? 8 : 7;
      } else if (c.level >= 9) {
        if (!ok(9)) to = ok(8) ? 8 : 7;
      } else if (!ok(8)) to = 7;
      if (to === c.level) return c;
      trace.push({ section: s.key, criterion: c.id, from: c.level, to, reasons: [...new Set(reasons)].slice(0, 4) });
      return { ...c, level: to };
    }),
  }));
  return { sections: out, trace };
}
