/**
 * GNOHUB · V2 Essential (SOLO laboratorio, en validación).
 *
 * Misma evaluación que la V2 (mismos criterios, 6 apartados, pesos, suma del SERVIDOR, errores
 * trazables, control de penalizaciones duplicadas y separación entre error e incertidumbre); solo
 * cambia la EXTENSIÓN de lo que OpenAI escribe:
 *  - fases y segmentos: estado y confianza siempre; nota solo si no es «ok»;
 *  - errores: todos los campos de trazabilidad; «why» reúne causa, repercusión y justificación;
 *    sin ejercicio (se pide después en el chat);
 *  - apartados: puntos, confianza, evidencias positivas, deficiencias, evidencias, lo que falta
 *    para subir y una justificación breve (sin «observed» ni «limitations» por apartado);
 *  - limitaciones relevantes una sola vez; checks solo de mediciones dudosas o incorrectas.
 * expandEssential() lo convierte al formato V2 completo: el control de calidad, la suma y las
 * pantallas funcionan exactamente igual.
 */
import { GNO_PHASES, GNO_SEGMENTS } from "./gnohub";
import { POINTS_KEYS, type PointsKey } from "./openai-eval";
import { BASES, ERROR_KINDS, SEVERITIES, toStoredReviewV2, type ErrorV2, type OpenAiEvalV2, type SectionV2 } from "./openai-eval-v2";

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const nullableNum = { type: ["number", "null"] } as const;
const nullableStr = { type: ["string", "null"] } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const STATUS = { type: "string", enum: ["ok", "improve", "error", "not_evaluable"] } as const;
const SECTION = { type: "string", enum: POINTS_KEYS } as const;

/** JSON Schema estricto de la V2 Essential. */
export const EVAL_SCHEMA_V2_ESSENTIAL = obj({
  stroke_check: obj({ verdict: { type: "string", enum: ["compatible", "incompatible", "unclear"] }, evidence: strArr }),
  laterality_seen: { type: "string", enum: ["right", "left", "unclear"] },
  perspective_seen: { type: "string", enum: ["0", "45", "90", "135", "180", "unclear"] },
  capture: obj({ quality: { type: "string", enum: ["good", "limited", "invalid"] }, optimal: { type: ["boolean", "null"] }, issues: strArr }),
  ball_visible: { type: "boolean" },
  phases: obj(Object.fromEntries(GNO_PHASES.map((p) => [p, obj({ status: STATUS, note: str, confidence: num })]))),
  segments: obj(Object.fromEntries(GNO_SEGMENTS.map((s) => [s, obj({ status: STATUS, note: str, confidence: num })]))),
  errors: {
    type: "array",
    items: obj({
      id: str,
      name: str,
      kind: { type: "string", enum: ERROR_KINDS },
      basis: { type: "string", enum: BASES },
      phase: { type: "string", enum: [...GNO_PHASES, "none"] },
      segment: { type: "string", enum: [...GNO_SEGMENTS, "none"] },
      observed: str,
      frames: strArr,
      at: nullableNum,
      severity: { type: "string", enum: SEVERITIES },
      confidence: num,
      primary: SECTION,
      deducted: nullableNum,
      secondary: { type: "array", items: obj({ section: SECTION, deducted: nullableNum, justification: str }) },
      why: str,
      correction: str,
    }),
  },
  points: obj(
    Object.fromEntries(
      POINTS_KEYS.map((k) => [
        k,
        obj({
          points: nullableNum,
          confidence: num,
          positives: strArr,
          deficiencies: strArr,
          evidence: { type: "array", items: obj({ t: nullableNum, observation: str, basis: { type: "string", enum: BASES } }) },
          missing_for_higher: str,
          justification: str,
        }),
      ]),
    ),
  ),
  checks: { type: "array", items: obj({ code: str, verdict: { type: "string", enum: ["ok", "wrong", "unclear"] }, note: str }) },
  not_evaluable: strArr,
  limitations: strArr,
  card: obj({
    objective: str,
    strengths: strArr,
    improvements: { type: "array", items: obj({ text: str, error_id: nullableStr }) },
    coach_tip: str,
  }),
  summary: str,
  overall_confidence: num,
});

export type OpenAiEvalEssential = Omit<OpenAiEvalV2, "errors" | "points" | "strengths"> & {
  errors: (Omit<ErrorV2, "cause" | "consequence" | "justification" | "exercise"> & { why: string })[];
  points: Record<PointsKey, Omit<SectionV2, "observed" | "limitations">>;
  limitations: string[];
};

/** Convierte la V2 Essential al formato V2 completo (sin inventar nada: lo no escrito queda vacío). */
export function expandEssential(e: OpenAiEvalEssential): OpenAiEvalV2 {
  const issues = [...e.capture.issues, ...e.limitations.filter((l) => !e.capture.issues.includes(l))];
  return {
    ...e,
    capture: { ...e.capture, issues },
    errors: e.errors.map(({ why, ...x }) => ({ ...x, cause: why, consequence: "", justification: why, exercise: "" })),
    points: Object.fromEntries(POINTS_KEYS.map((k) => [k, { ...e.points[k], observed: "", limitations: "" }])) as Record<PointsKey, SectionV2>,
    strengths: e.card.strengths.map((note) => ({ note, at: null, confidence: e.overall_confidence })),
  };
}

/** Formato guardado de la V2 Essential: el de la V2, marcado como «essential». */
export function toStoredReviewEssential(e: OpenAiEvalEssential) {
  return { ...toStoredReviewV2(expandEssential(e)), variant: "essential" as const, limitations: e.limitations };
}
