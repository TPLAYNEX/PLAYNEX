/**
 * GNOHUB V3 · ADAPTADOR REAL (laboratorio, sin publicar). Convierte las tres fases de la V3
 * (observación, evaluación con escala, revisión de evidencias) en peticiones al modelo a través de
 * un TRANSPORTE inyectado: el núcleo no hace red ni conoce claves. En pruebas se usa un transporte
 * falso; el real (servidor, clave como secreto) queda para el entorno autorizado.
 *
 * Bloqueado por defecto. Solo llama si se cumple TODO:
 *  1. Autorización explícita de José vigente, para este modelo, con tarifas que coinciden con la tabla.
 *  2. Tarifa registrada del modelo (entrada y salida).
 *  3. Límite superior VERIFICABLE de la entrada de cada fase, imágenes incluidas: lo cuenta el propio
 *     proveedor (countInputTokens) antes de enviar; si no se puede contar, no se llama.
 *  4. Peor caso de las fases (entrada contada × tarifa + salida máxima × tarifa) ≤ tope por golpe
 *     (como máximo 0,19 USD y nunca más que la autorización), comprobado ANTES de la primera llamada y de nuevo antes de cada una.
 * Sin reintentos de pago: un error cobrado o dudoso se apunta por su peor caso y detiene el golpe.
 * Sin caché explícita (sin recargo de escritura); si el proveedor informa escritura en caché, se para.
 * Nunca se envían notas de referencia: el evaluador solo recibe prompt, escala, observación e imágenes.
 */
import { OPENAI_PRICES } from "./cost-guard";
import type { CriterionV3, DeficiencyV3, ReviewDecision, ReviewRequest, SectionV3, UnobservableReason } from "./eval-v3";
import type { ImagePlan } from "./image-plan";
import { imageTokens } from "./image-plan";
import type { Rubric } from "./rubric-volea";
import type { CallUsage, V3Evaluator } from "./v3-pipeline";

/** Tope absoluto del ensayo autorizable por golpe (todas las fases sumadas). */
/** Máximo por EJECUCIÓN del laboratorio (0,19 USD desde el 18-12-2026, migración 063). Una autorización antigua conserva su importe. */
export const V3_TRIAL_CAP_USD = 0.19;
/** Salida máxima por fase (incluye razonamiento): es la parte GARANTIZADA por el proveedor. */
export const V3_MAX_OUTPUT = { observe: 2000, evaluate: 3200, review: 900 } as const;
/**
 * La evaluación tiene GARANTIZADOS 3.200 tokens de salida (incluye razonamiento) y, si el saldo de la
 * ejecución lo permite tras la observación, se amplía hasta este máximo (reservando antes la revisión).
 */
export const V3_EVAL_OUTPUT_MAX = 8000;
/** Bytes máximos del texto de la revisión si no hay escala (respaldo). Con escala se calcula el máximo exacto. */
const REVIEW_TEXT_MAX_BYTES = 3000;

/**
 * Texto COMPACTO de la revisión, generado por el servidor con un vocabulario fijo (sin perder información):
 * una línea por criterio «apartado.criterio nivel: códigos». La leyenda va en las instrucciones.
 */
const MISSING_CODES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^fotogramas ≥ (\d+)/, (m) => `F${m[1]}`],
  [/^claridad ≥ ([\d.]+)/, (m) => `C${m[1]}`],
  [/^secuencia ≥ (\d+)/, (m) => `S${m[1]}`],
  [/^qué falta/, () => "N"],
  [/^evidencias positivas ≥ (\d+)/, (m) => `P${m[1]}`],
  [/^fase completa/, () => "FA"],
  [/^todos los criterios clave/, () => "K"],
];
const codeOf = (m: string) => {
  for (const [re, f] of MISSING_CODES) {
    const x = m.match(re);
    if (x) return f(x);
  }
  return m;
};
export const reviewLine = (q: { section: string; criterion: string; level: number; missing: string[] }) => `${q.section}.${q.criterion} ${q.level}: ${q.missing.map(codeOf).join(" ")}`;
/** Máximo EXACTO del texto de revisión con esta escala: todos los criterios a revisar, nivel máximo y todos los códigos. */
export function reviewTextMaxBytes(r: Rubric): number {
  const worst = r.sections.flatMap((s) => s.criteria.map((c) => reviewLine({ section: s.key, criterion: c.id, level: 10.0, missing: ["fotogramas ≥ 22", "claridad ≥ 0.85", "secuencia ≥ 33", "qué falta", "evidencias positivas ≥ 22", "fase completa", "todos los criterios clave"] }).replace(" 10:", " 10.0:")));
  return new TextEncoder().encode(worst.join("\n")).length;
}

export type V3Authorization = { approved: boolean; approvedBy: string; until: string; model: string; maxUsdPerStroke: number; prices: { input: number; output: number } };
export type RenderedImage = { label: string; w: number; h: number; dataUrl: string };
export type V3Request = { model: string; phase: "observe" | "evaluate" | "review"; instructions: string; text: string[]; images: RenderedImage[]; schema: { name: string; schema: Record<string, unknown> } | null; maxOutputTokens: number; store: false };
export type V3Response = { status: "completed" | "incomplete"; text: string; usage: CallUsage };
/** Errores del transporte: billed=false SOLO si el proveedor no aceptó la petición (rechazo previo). */
export type V3Transport = { countInputTokens(r: V3Request): Promise<number>; create(r: V3Request): Promise<V3Response> };
/** Imágenes ya recortadas (hojas generales primero, después recortes y ampliaciones del plan). */
export type V3ImageSource = { render(plan: ImagePlan): Promise<{ sheets: RenderedImage[]; crops: RenderedImage[] }> };

export type BlockReason = "not_authorized" | "expired" | "model_mismatch" | "unknown_price" | "price_mismatch" | "no_input_bound" | "images_mismatch" | "over_cap" | "forbidden_reference";
export class V3Blocked extends Error {
  readonly billed = false;
  readonly blocked = true;
  readonly reason: BlockReason;
  constructor(reason: BlockReason, detail: string) {
    super(`${reason}: ${detail}`);
    this.reason = reason;
  }
}
export class V3BilledError extends Error {
  readonly billed = true;
}

/** Textos que NO pueden llegar al evaluador (notas de referencia o de otros sistemas). */
const FORBIDDEN = [/chat\s*gpt/i, /nota (de )?referencia/i, /nota (esperada|objetivo)/i, /\b(el )?entrenador (dio|puso|opina)/i, /\b\d{1,2}([.,]\d)?\s*\/\s*10\b/, /\b\d{1,3}\s*\/\s*100\b/];
export function forbiddenReference(texts: string[]): string | null {
  for (const t of texts) for (const re of FORBIDDEN) if (re.test(t)) return re.source;
  return null;
}

/** Comprueba la autorización y la tarifa; devuelve el tope efectivo o lanza V3Blocked. */
export type FullPrice = { input: number; output: number; cached: number; write: number };
export function checkAuthorization(model: string, auth: V3Authorization | null, now: Date): { capUsd: number; price: FullPrice } {
  if (!auth || auth.approved !== true || !auth.approvedBy) throw new V3Blocked("not_authorized", "Sin autorización explícita de José");
  if (!(new Date(auth.until).getTime() > now.getTime())) throw new V3Blocked("expired", "La autorización ha caducado o no tiene fecha válida");
  if (auth.model !== model) throw new V3Blocked("model_mismatch", `Autorizado ${auth.model}, pedido ${model}`);
  const p = OPENAI_PRICES[model];
  if (!p) throw new V3Blocked("unknown_price", `Sin tarifa registrada para ${model}`);
  if (p.input !== auth.prices.input || p.output !== auth.prices.output) throw new V3Blocked("price_mismatch", `Tarifa registrada ${p.input}/${p.output} ≠ autorizada ${auth.prices.input}/${auth.prices.output}`);
  const capUsd = Math.min(V3_TRIAL_CAP_USD, Number(auth.maxUsdPerStroke) || 0);
  if (!(capUsd > 0)) throw new V3Blocked("not_authorized", "Tope por golpe no válido");
  if (!(p.cached > 0 && p.write >= p.input && Number.isFinite(p.write))) throw new V3Blocked("unknown_price", `Sin tarifa verificada de lectura/escritura de caché para ${model}`);
  return { capUsd, price: { input: p.input, output: p.output, cached: p.cached, write: p.write } };
}

const bytes = (s: string) => new TextEncoder().encode(s).length;
/**
 * Peor caso de una llamada SIN caché: cada petición se envía en modo de caché explícito SIN puntos de corte,
 * que según la documentación de OpenAI no usa la caché ni crea escrituras; entrada a la tarifa estándar y
 * salida al máximo permitido. Prudencia: si aun así el proveedor informa escritura, esa llamada se cobra a
 * la tarifa de escritura y el golpe se DETIENE, así que como mucho UNA llamada puede llevar recargo; la
 * reserva del golpe suma el peor caso estándar de todas las fases + el MAYOR recargo posible de una de ellas.
 */
const worstOf = (inTok: number, maxOut: number, p: FullPrice) => (inTok * p.input + maxOut * p.output) / 1e6;
/** Recargo máximo si, contra lo documentado, el proveedor escribiera en caché TODA la entrada de una llamada. */
const surchargeOf = (inTok: number, p: FullPrice) => (inTok * Math.max(0, p.write - p.input)) / 1e6;
/**
 * Coste real (prudente) de una llamada: cada token de entrada a SU tarifa (normal, lectura o escritura).
 * La escritura de 12 h (no pedida) se cuenta a 2,5 × entrada. Si el proveedor informa más leídos +
 * escritos que tokens de entrada (dato ambiguo), se cuentan ambos completos: puede sobrestimar, nunca subestimar.
 */
export function usageCost(u: CallUsage, p: FullPrice): { usd: number; anomaly: string | null } {
  const total = Math.max(0, u.input);
  const cached = Math.max(0, u.cached);
  const write = Math.max(0, u.cacheWrite);
  const w12 = Math.min(write, Math.max(0, u.cacheWrite12h ?? 0));
  const w30 = write - w12;
  const plain = Math.max(0, total - cached - write);
  const usd = (plain * p.input + cached * p.cached + w30 * p.write + w12 * p.input * 2.5 + Math.max(0, u.output) * p.output) / 1e6;
  const anomaly = w12 > 0 ? "escritura en caché de 12 h (no solicitada)" : cached + write > total ? `leídos + escritos (${cached + write}) > entrada (${total})` : null;
  return { usd: r6(usd), anomaly };
}
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

// ---------- Esquemas de salida estructurada ----------
const REASONS = ["resolution", "perspective", "occlusion", "out_of_frame", "between_frames", "other"];
/*
 * Salida estructurada COMPACTA (misma información, claves cortas; los fotogramas son los NÚMEROS del índice
 * de imágenes). Reduce la salida visible ~30 % sin quitar campos ni evidencias; la leyenda va en las instrucciones.
 *   { s: [{ k: apartado, c: [{ i: criterio, l: nivel|null, st: "v"|"p"|"n", cl: claridad, f: [nº imagen],
 *           sq: fotogramas seguidos, ph: fase completa, p: [rasgos positivos], n: qué falta, d: [deficiencias], r: motivo|null }] }],
 *     x: [{ i, t: "c"|"p"|"a"|"r"|"m", h: { s, c }, q: [{ s, c, e: efecto, f: [nº imagen] }] }], co: coherencia|null }
 */
const ST = { v: "seen", p: "partial", n: "not_observable" } as const;
const CLS = { c: "confirmed", p: "possible", a: "adaptation", r: "recording_limit", m: "not_measurable" } as const;
const intArr = { type: "array", items: { type: "integer" } };
const strArr = { type: "array", items: { type: "string" } };
const C_CRITERION = {
  type: "object",
  additionalProperties: false,
  required: ["i", "l", "st", "cl", "f", "sq", "ph", "p", "e", "n", "d", "r"],
  properties: {
    i: { type: "string" },
    l: { type: ["number", "null"] },
    st: { type: "string", enum: Object.keys(ST) },
    cl: { type: "number" },
    f: intArr,
    sq: { type: "integer" },
    ph: { type: "boolean" },
    p: strArr,
    // Evidencias específicas por nivel (8, 9, 10): rasgo de la escala visto y sus imágenes
    e: { type: "array", items: { type: "object", additionalProperties: false, required: ["v", "t", "f"], properties: { v: { type: "integer" }, t: { type: "string" }, f: intArr } } },
    n: { type: "string" },
    d: strArr,
    r: { type: ["string", "null"], enum: [...REASONS, null] },
  },
};
const C_REF = { type: "object", additionalProperties: false, required: ["s", "c"], properties: { s: { type: "string" }, c: { type: "string" } } };
export const V3_EVAL_SCHEMA = {
  name: "gnohub_v3_eval_c",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["s", "x", "co"],
    properties: {
      s: { type: "array", items: { type: "object", additionalProperties: false, required: ["k", "c"], properties: { k: { type: "string" }, c: { type: "array", items: C_CRITERION } } } },
      x: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["i", "t", "h", "q"],
          properties: { i: { type: "string" }, t: { type: "string", enum: Object.keys(CLS) }, h: C_REF, q: { type: "array", items: { type: "object", additionalProperties: false, required: ["s", "c", "e", "f"], properties: { s: { type: "string" }, c: { type: "string" }, e: { type: "string" }, f: intArr } } } },
        },
      },
      co: { type: ["number", "null"] },
    },
  },
};
export const V3_REVIEW_SCHEMA = {
  name: "gnohub_v3_review_c",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["d"],
    properties: { d: { type: "array", items: { type: "object", additionalProperties: false, required: ["s", "c", "k", "l", "f", "r", "n"], properties: { s: { type: "string" }, c: { type: "string" }, k: { type: "string", enum: ["A", "B"] }, l: { type: ["number", "null"] }, f: intArr, r: { type: ["string", "null"], enum: [...REASONS, null] }, n: { type: "string" } } } } },
  },
};

const EVAL_INSTRUCTIONS =
  "Evalúa por MÉRITOS con la escala: cada nivel exige ver sus rasgos; la ausencia de errores no basta para 9 o 10. Para cada criterio da nivel 0-10 (un decimal) o null si no se ve, estado, claridad 0-1 (confianza, no calidad), fotogramas, fotogramas seguidos, fase completa, rasgos positivos vistos, qué falta para el siguiente nivel y deficiencias. Cada deficiencia baja solo el criterio donde nace. Valora solo lo que ves. " +
  "Formato compacto: s=apartados (k=apartado, c=criterios: i=criterio, l=nivel, st=estado v visto/p parcial/n no observable, cl=claridad, f=números de imagen del índice, sq=fotogramas seguidos, ph=fase completa, p=rasgos positivos, e=evidencias por nivel, n=qué falta, d=deficiencias, r=motivo si no se ve); x=deficiencias (i, t=c confirmada/p posible/a adaptación/r límite de grabación/m no medible, h=dónde nace {s,c}, q=consecuencias {s,c,e=efecto,f}); co=coherencia. " +
  "Frases breves (12 palabras como mucho), hasta 3 rasgos positivos y 2 deficiencias por criterio, las más relevantes. " +
  "Para dar 8, 9 o 10 a un criterio, en e indica el rasgo de la escala de ese nivel que VES y sus imágenes ({v=8|9|10, t=rasgo, f=números}): para 8 uno de nivel 8, para 9 uno de nivel 9 y para 10 uno de nivel 9 y otro de 10, distintos en cada criterio. La ausencia de errores y las frases genéricas no son evidencia; si no lo ves, da el nivel que sí se demuestra. Para niveles de 7 o menos, e=[].";
const REVIEW_INSTRUCTIONS =
  "Revisa SOLO los criterios indicados con las imágenes (una línea por criterio: «apartado.criterio nivel: lo que falta»). Códigos de lo que falta: F=fotogramas mínimos, C=claridad mínima, S=fotogramas seguidos, N=decir qué falta para el nivel siguiente, P=evidencias positivas mínimas (la ausencia de errores no basta), FA=fase completa vista, K=todos los criterios clave del apartado vistos. A: nivel demostrado (nunca mayor que el anterior) con sus fotogramas. B: no se puede comprobar y por qué. " +
  "Responde d=[{s=apartado, c=criterio, k=A|B, l=nivel (A) o null, f=números de imagen, r=motivo (B) o null, n=nota breve}].";

const frameLabels = (f: unknown) => (Array.isArray(f) ? f.filter((x) => Number.isInteger(x) && (x as number) > 0).map((x) => `#${x}`) : []);

/** Convierte la salida compacta del modelo a criterios V3: la escala manda en ids, «clave» y «dinámico». */
export function toSections(rubric: Rubric, raw: unknown): { sections: SectionV3[]; deficiencies: DeficiencyV3[]; coherence: number | null } {
  const o = raw as { s?: { k?: string; c?: Record<string, unknown>[] }[]; x?: { i?: string; t?: string; h?: { s?: string; c?: string }; q?: { s?: string; c?: string; e?: string; f?: unknown }[] }[]; co?: number | null };
  if (!o || !Array.isArray(o.s)) throw new V3BilledError("respuesta sin apartados");
  const sections = rubric.sections.map((rs): SectionV3 => {
    const got = o.s!.find((x) => x.k === rs.key)?.c ?? [];
    return {
      key: rs.key,
      criteria: rs.criteria.map((rc): CriterionV3 => {
        const c = got.find((x) => x.i === rc.id);
        if (!c) return { id: rc.id, key: rc.key, dynamic: rc.dynamic, level: null, status: "not_observable", clarity: 0, frames: [], sequence: 0, phaseCovered: false, positives: [], missingForNext: "", deficiencies: [], reason: "other" };
        const status = (ST as Record<string, CriterionV3["status"]>)[c.st as string] ?? "not_observable";
        const level = status === "not_observable" || typeof c.l !== "number" ? null : Math.round(Math.min(10, Math.max(0, c.l)) * 10) / 10;
        const levelEvidence = (Array.isArray(c.e) ? (c.e as { v?: unknown; t?: unknown; f?: unknown }[]) : []).filter((x) => Number.isInteger(x?.v) && typeof x?.t === "string").map((x) => ({ level: x.v as number, text: String(x.t).slice(0, 200), frames: frameLabels(x.f) }));
        return { id: rc.id, key: rc.key, dynamic: rc.dynamic, level, status: level === null ? "not_observable" : status, clarity: Math.min(1, Math.max(0, Number(c.cl) || 0)), frames: frameLabels(c.f), sequence: Math.max(0, Math.round(Number(c.sq) || 0)), phaseCovered: c.ph === true, positives: (c.p as string[]) ?? [], levelEvidence, missingForNext: String(c.n ?? ""), deficiencies: (c.d as string[]) ?? [], reason: REASONS.includes(c.r as string) ? (c.r as UnobservableReason) : level === null ? "other" : null };
      }),
    };
  });
  const deficiencies = (Array.isArray(o.x) ? o.x : []).map(
    (d) => ({ id: String(d.i ?? ""), cls: (CLS as Record<string, DeficiencyV3["cls"]>)[d.t as string] ?? "possible", home: { section: d.h?.s ?? "", criterion: d.h?.c ?? "" }, consequences: (d.q ?? []).map((q) => ({ section: q.s ?? "", criterion: q.c ?? "", effect: q.e ?? "", frames: frameLabels(q.f) })) }) as unknown as DeficiencyV3,
  );
  return { sections, deficiencies, coherence: typeof o.co === "number" ? o.co : null };
}

/** Convierte una evaluación en formato largo al compacto (pruebas y documentación; mismo contenido). */
export function toCompactEval(v: { sections: { key: string; criteria: { id: string; level: number | null; status: string; clarity: number; frames: (string | number)[]; sequence: number; phaseCovered: boolean; positives: string[]; levelEvidence?: { level: number; text: string; frames: number[] }[]; missingForNext: string; deficiencies: string[]; reason: string | null }[] }[]; deficiencies: unknown[]; coherence: number | null }) {
  const stCode = (st: string) => (st === "seen" ? "v" : st === "partial" ? "p" : "n");
  return { s: v.sections.map((s) => ({ k: s.key, c: s.criteria.map((c) => ({ i: c.id, l: c.level, st: stCode(c.status), cl: c.clarity, f: c.frames.map((_, i) => i + 1), sq: c.sequence, ph: c.phaseCovered, p: c.positives, e: (c.levelEvidence ?? []).map((x) => ({ v: x.level, t: x.text, f: x.frames })), n: c.missingForNext, d: c.deficiencies, r: c.reason })) })), x: [], co: v.coherence };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new V3BilledError("respuesta no es JSON válido (ya cobrada): sin reintento");
  }
}

/**
 * Evaluador real. `preflight` cuenta y reserva el peor caso de las tres fases antes de la primera
 * llamada; cada llamada vuelve a contar su entrada exacta y comprueba que cabe en lo que queda.
 */
export function openaiV3Evaluator(o: {
  model: string;
  transport: V3Transport;
  images: V3ImageSource;
  authorization: V3Authorization | null;
  now?: () => Date;
  /** Gasto ya hecho en intentos anteriores de ESTE golpe (cuenta en el tope ACUMULADO). */
  alreadySpentUsd?: number;
  /** Tope acumulado del golpe (incluye intentos anteriores). Por defecto, el de la ejecución. */
  cumulativeCapUsd?: number;
  /** Margen que queda del tope CONJUNTO del laboratorio (todas las pruebas V3). */
  jointRemainingUsd?: number;
  /** Observación ya pagada en un intento anterior con entradas y versiones IDÉNTICAS: se reutiliza sin llamar. */
  reuseObservation?: string | null;
}): V3Evaluator & { ledger: { spentUsd: number; capUsd: number; calls: { phase: string; inputBound: number; worstUsd: number; costUsd: number }[] }; observation: () => string | null } {
  const now = o.now ?? (() => new Date());
  let rendered: { sheets: RenderedImage[]; crops: RenderedImage[] } | null = null;
  let checked: { capUsd: number; price: FullPrice } | null = null;
  const ledger = { spentUsd: 0, capUsd: 0, calls: [] as { phase: string; inputBound: number; worstUsd: number; costUsd: number }[] };

  let observation: string | null = null;
  let reviewMax = REVIEW_TEXT_MAX_BYTES;
  /** Entrada contada de la revisión (en preflight), para reservarla antes de ampliar la evaluación. */
  let reviewIn = 0;
  const auth = () => (checked ??= checkAuthorization(o.model, o.authorization, now()));
  async function imagesFor(plan: ImagePlan): Promise<RenderedImage[]> {
    if (!rendered) {
      const r = await o.images.render(plan);
      if (r.crops.length !== plan.images.length) throw new V3Blocked("images_mismatch", `${r.crops.length} recortes ≠ ${plan.images.length} planificados`);
      r.crops.forEach((c, i) => {
        const p = plan.images[i]!;
        if (c.w !== p.outW || c.h !== p.outH) throw new V3Blocked("images_mismatch", `${p.role}: ${c.w}×${c.h} ≠ ${p.outW}×${p.outH}`);
      });
      const sheetTok = r.sheets.reduce((a, s) => a + imageTokens(s.w, s.h), 0);
      if (sheetTok !== plan.overviewTokens) throw new V3Blocked("images_mismatch", `hojas ${sheetTok} tokens ≠ ${plan.overviewTokens} planificados`);
      rendered = r;
    }
    return [...rendered.sheets, ...rendered.crops];
  }
  // Índice de imágenes (qué es cada una y su tiempo REAL): va delante de todo, sin notas ni referencias
  const indexText = (imgs: RenderedImage[]) => `IMÁGENES, en este orden (los tiempos son los REALES del fotograma, respecto al impacto):\n${imgs.map((im, i) => `${i + 1}. ${im.label} (${im.w}×${im.h})`).join("\n")}`;
  const req = (phase: V3Request["phase"], instructions: string, text: string[], images: RenderedImage[], schema: V3Request["schema"]): V3Request => ({ model: o.model, phase, instructions, text: images.length ? [indexText(images), ...text] : text, images, schema, maxOutputTokens: V3_MAX_OUTPUT[phase], store: false });

  async function bound(r: V3Request, extraTokens = 0): Promise<number> {
    const bad = forbiddenReference([r.instructions, ...r.text]);
    if (bad) throw new V3Blocked("forbidden_reference", `texto prohibido en la entrada (${bad})`);
    let n: number;
    try {
      n = await o.transport.countInputTokens(r);
    } catch (e) {
      // Solo el motivo seguro (código HTTP y código de error de OpenAI, ya saneados por el transporte); nunca cuerpos ni claves
      const why = String((e as Error)?.message ?? "").slice(0, 80);
      throw new V3Blocked("no_input_bound", `no se pudo contar la entrada de ${r.phase}${/^(HTTP \d{3}( [a-z0-9_.-]{1,60})?|sin clave del servidor|error de red|tiempo agotado|recuento no válido)$/i.test(why) ? ` (${why})` : ""}`);
    }
    if (!Number.isFinite(n) || n <= 0) throw new V3Blocked("no_input_bound", `recuento no válido en ${r.phase}`);
    return Math.ceil(n) + extraTokens;
  }

  async function send(r: V3Request): Promise<V3Response> {
    const { price } = auth();
    const inputBound = await bound(r);
    // Peor caso de ESTA llamada incluido su posible recargo de escritura (como mucho una llamada lo lleva)
    const worst = worstOf(inputBound, r.maxOutputTokens, price) + surchargeOf(inputBound, price);
    if (ledger.spentUsd + worst > ledger.capUsd + 1e-9) throw new V3Blocked("over_cap", `${r.phase}: ${r6(ledger.spentUsd)} + ${r6(worst)} > ${ledger.capUsd}`);
    let res: V3Response;
    try {
      res = await o.transport.create(r);
    } catch (e) {
      const billed = (e as { billed?: boolean }).billed !== false;
      // Error cobrado o dudoso: se apunta su peor caso y el golpe se detiene (sin reintento de pago)
      if (billed) ledger.spentUsd = r6(ledger.spentUsd + worst);
      ledger.calls.push({ phase: r.phase, inputBound, worstUsd: r6(worst), costUsd: billed ? r6(worst) : 0 });
      throw billed ? new V3BilledError(`${r.phase}: ${(e as Error).message}`) : e;
    }
    const u = res.usage;
    const { usd: cost, anomaly } = usageCost(u, price);
    ledger.spentUsd = r6(ledger.spentUsd + cost);
    ledger.calls.push({ phase: r.phase, inputBound, worstUsd: r6(worst), costUsd: cost });
    // La observación ya está pagada: se conserva aunque después se detenga por una anomalía (para reutilizarla)
    if (r.phase === "observe" && res.status === "completed" && res.text) observation = res.text;
    // Caché desactivada: cualquier escritura es una anomalía (cobrada a su tarifa) y el golpe se detiene
    if (anomaly) throw new V3BilledError(`${r.phase}: ${anomaly}: se detiene`);
    if (u.cacheWrite > 0) throw new V3BilledError(`${r.phase}: escritura en caché pese a pedir la caché desactivada: se detiene`);
    if (cost > worst + 1e-9) throw new V3BilledError(`${r.phase}: coste ${cost} por encima de su reserva ${r6(worst)}: se detiene`);
    if (u.input > inputBound || u.output > r.maxOutputTokens) throw new V3BilledError(`${r.phase}: consumo por encima del límite contado (${u.input}/${inputBound}, ${u.output}/${r.maxOutputTokens}): se detiene`);
    if (res.status !== "completed") throw new V3BilledError(`${r.phase}: salida incompleta (ya cobrada): sin reintento`);
    return res;
  }

  return {
    simulated: false,
    ledger,
    observation: () => observation,
    async preflight(ctx: { images: ImagePlan; observePrompt: string; rubric: Rubric; rubricText: string }) {
      const { capUsd, price } = auth();
      // Disponible = el menor de: tope de esta ejecución, lo que queda del acumulado del golpe y del conjunto
      const already = Math.max(0, o.alreadySpentUsd ?? 0);
      const cumulative = o.cumulativeCapUsd ?? capUsd;
      const joint = o.jointRemainingUsd ?? Number.POSITIVE_INFINITY;
      ledger.capUsd = r6(Math.min(capUsd, cumulative - already, joint));
      if (!(ledger.capUsd > 0)) throw new V3Blocked("over_cap", `este golpe ya gastó ${r6(already)} USD de ${cumulative} acumulados o no queda margen conjunto`);
      const imgs = await imagesFor(ctx.images);
      // Observación: entrada exacta. Evaluación: con observación vacía + su máximo (no puede superar la salida de la observación).
      const obs = await bound(req("observe", ctx.observePrompt, [], imgs, null));
      // Con observación reutilizada, su texto se conoce: recuento exacto (sin margen)
      const ev = o.reuseObservation
        ? await bound(req("evaluate", EVAL_INSTRUCTIONS, [ctx.rubricText, `OBSERVACIÓN:\n${o.reuseObservation}`], imgs, V3_EVAL_SCHEMA))
        : await bound(req("evaluate", EVAL_INSTRUCTIONS, [ctx.rubricText, "OBSERVACIÓN:\n"], imgs, V3_EVAL_SCHEMA), V3_MAX_OUTPUT.observe);
      // Revisión: su texto es como mucho el máximo exacto de esta escala (1 token ≤ 1 byte): nunca se recorta
      reviewMax = reviewTextMaxBytes(ctx.rubric);
      const rv = await bound(req("review", REVIEW_INSTRUCTIONS, [""], imgs, V3_REVIEW_SCHEMA), reviewMax);
      reviewIn = rv;
      const reuse = !!o.reuseObservation;
      const phases = [...(reuse ? [] : [{ inTok: obs, out: V3_MAX_OUTPUT.observe }]), { inTok: ev, out: V3_MAX_OUTPUT.evaluate }, { inTok: rv, out: V3_MAX_OUTPUT.review }];
      const worstUsd = r6(phases.reduce((a, f) => a + worstOf(f.inTok, f.out, price), 0) + Math.max(...phases.map((f) => surchargeOf(f.inTok, price))));
      if (worstUsd > ledger.capUsd + 1e-9) throw new V3Blocked("over_cap", `peor caso ${reuse ? "de evaluación y revisión" : "de las tres fases"} ${worstUsd} > ${ledger.capUsd} disponible (ejecución ≤ ${capUsd}; acumulado ${cumulative}${already ? `, ya gastado ${r6(already)}` : ""}${Number.isFinite(joint) ? `; conjunto restante ${r6(joint)}` : ""})`);
      return { worstUsd, capUsd: ledger.capUsd, inputBounds: { observe: obs, evaluate: ev, review: rv } };
    },
    async observe(r) {
      if (o.reuseObservation) {
        observation = o.reuseObservation;
        ledger.calls.push({ phase: "observe (reutilizada, sin coste)", inputBound: 0, worstUsd: 0, costUsd: 0 });
        return { text: o.reuseObservation, usage: { input: 0, cached: 0, cacheWrite: 0, output: 0 } };
      }
      const res = await send(req("observe", r.prompt, [], await imagesFor(r.images), null));
      observation = res.text;
      return { text: res.text, usage: res.usage };
    },
    async evaluate(r) {
      const base = req("evaluate", EVAL_INSTRUCTIONS, [r.rubricText, `OBSERVACIÓN:\n${r.observation}`], await imagesFor(r.images), V3_EVAL_SCHEMA);
      // Salida ajustada al SALDO de la ejecución: entrada exacta (con la observación real), revisión ya reservada
      // (su peor caso + el mayor recargo posible) y el resto para la evaluación, entre 3.200 y el máximo
      const { price } = auth();
      const evIn = await bound(base);
      const reserved = reviewIn ? worstOf(reviewIn, V3_MAX_OUTPUT.review, price) + Math.max(surchargeOf(evIn, price), surchargeOf(reviewIn, price)) : surchargeOf(evIn, price);
      const room = ledger.capUsd - ledger.spentUsd - reserved - (evIn * price.input) / 1e6;
      const maxOut = Math.max(V3_MAX_OUTPUT.evaluate, Math.min(V3_EVAL_OUTPUT_MAX, Math.floor((room * 1e6) / price.output)));
      const res = await send({ ...base, maxOutputTokens: maxOut });
      return { ...toSections(r.rubric, parseJson(res.text)), usage: res.usage };
    },
    async review(r) {
      const lines = r.requests.map((q: ReviewRequest) => reviewLine(q));
      // Por construcción cabe siempre; si una versión futura añadiera textos nuevos, se respeta el máximo reservado
      while (lines.length && bytes(lines.join("\n")) > reviewMax) lines.pop();
      const text = lines.join("\n");
      const res = await send(req("review", REVIEW_INSTRUCTIONS, [text], await imagesFor(r.images), V3_REVIEW_SCHEMA));
      const raw = parseJson(res.text) as { d?: { s: string; c: string; k: string; l: number | null; f: unknown; r: string | null; n: string }[] };
      const decisions: ReviewDecision[] = (raw.d ?? []).map((d) =>
        d.k === "A" && typeof d.l === "number"
          ? ({ section: d.s, criterion: d.c, kind: "A", level: d.l, frames: frameLabels(d.f), note: d.n ?? "" } as ReviewDecision)
          : ({ section: d.s, criterion: d.c, kind: "B", reason: (REASONS.includes(d.r ?? "") ? d.r : "other") as UnobservableReason, note: d.n ?? "" } as ReviewDecision),
      );
      return { decisions, usage: res.usage };
    },
  };
}
