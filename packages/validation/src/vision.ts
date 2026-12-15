import { z } from "zod";

const code = z.string().regex(/^[a-z0-9_]{2,60}$/);
const num = z.number().finite();

const scale = z.discriminatedUnion("type", [
  z.object({ type: z.literal("higher"), poor: num, good: num, excellent: num }).refine((s) => s.poor < s.good && s.good < s.excellent, "order"),
  z.object({ type: z.literal("lower"), excellent: num, good: num, poor: num }).refine((s) => s.excellent < s.good && s.good < s.poor, "order"),
  z.object({ type: z.literal("range"), min: num, max: num, tolerance: num.positive() }).refine((s) => s.min <= s.max, "order"),
]);

/** Metodología de PuntoLab Vision: se valida entera antes de guardar una versión. */
export const methodologyConfigSchema = z
  .object({
    areas: z.array(z.object({ code, name: z.string().min(2).max(60), weight: num.min(0).max(10) })).min(1).max(12),
    indicators: z
      .array(
        z.object({
          code,
          name: z.string().min(2).max(80),
          area: code,
          metric: code,
          scale,
          weight: num.positive().max(10),
          impact: z.number().int().min(1).max(5),
          issue: z.string().min(3).max(160),
          strength: z.string().min(3).max(160),
        }),
      )
      .min(1)
      .max(200),
    rules: z.object({
      focusCount: z.number().int().min(1).max(5),
      weeks: z.number().int().min(1).max(8),
      reevaluateAfterDays: z.number().int().min(3).max(90),
      strengthMin: num.min(0).max(10),
      issueMax: num.min(0).max(10),
    }),
  })
  .superRefine((c, ctx) => {
    const areas = new Set(c.areas.map((a) => a.code));
    const seen = new Set<string>();
    c.indicators.forEach((i, n) => {
      if (!areas.has(i.area)) ctx.addIssue({ code: "custom", path: ["indicators", n, "area"], message: `Área desconocida: ${i.area}` });
      if (seen.has(i.code)) ctx.addIssue({ code: "custom", path: ["indicators", n, "code"], message: `Código repetido: ${i.code}` });
      seen.add(i.code);
    });
  });

/** Perfil de PuntoLab Vision. */
export const visionProfileSchema = z.object({
  experienceYears: z.coerce.number().min(0).max(80),
  goals: z.array(z.string().trim().min(2).max(80)).max(8),
  sessionsPerWeek: z.coerce.number().int().min(1).max(7),
  sessionMinutes: z.coerce.number().int().min(15).max(240),
});

/** Ejercicio de la biblioteca. */
export const exerciseSchema = z
  .object({
    code,
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().min(10).max(4000),
    targets: z.array(code).min(1).max(10),
    levelMin: z.coerce.number().min(0).max(7),
    levelMax: z.coerce.number().min(0).max(7),
    minAge: z.coerce.number().int().min(4).max(99),
    equipment: z.string().trim().max(200).optional(),
    minutes: z.coerce.number().int().min(2).max(120),
    difficulty: z.coerce.number().int().min(1).max(5),
  })
  .refine((e) => e.levelMin <= e.levelMax, { path: ["levelMax"], message: "range" });

/** Golpes de la metodología (ataque, defensa, transición) más los de la primera versión. */
export const STROKES = [
  "volea_cortada_derecha", "volea_cortada_reves", "volea_plana_derecha", "volea_plana_reves",
  "volea_bloqueo_derecha", "volea_bloqueo_reves", "volea_reja_derecha", "volea_reja_reves",
  "remate_plano", "remate_liftado", "remate_por_tres", "remate_por_cuatro", "vibora", "dejada",
  "derecha_plana", "derecha_liftada", "reves_plano", "reves_liftado", "salida_pared_derecha", "salida_pared_reves",
  "doble_pared_abierta_derecha", "doble_pared_abierta_reves", "doble_pared_cerrada_derecha", "doble_pared_cerrada_reves",
  "pared_lateral_derecha", "pared_lateral_reves", "globo_alto_derecha", "globo_alto_reves", "globo_rapido_derecha", "globo_rapido_reves",
  "saque", "chiquita_derecha", "chiquita_pared_derecha", "chiquita_reves", "chiquita_pared_reves",
  "bajada_pared_derecha", "bajada_pared_reves", "rulo", "bandeja", "gancho", "volea_transicion_derecha", "volea_transicion_reves",
  // Golpes de versiones anteriores (siguen en análisis antiguos)
  "volea_derecha", "volea_reves", "remate", "globo_derecha", "globo_reves",
  "derecha", "reves", "globo", "salida_pared", "bajada_pared", "resto",
] as const;

const VIEWS = ["back", "side", "front", "other"] as const;

/** Guía de un golpe (editable por el responsable técnico). */
export const strokeGuideSchema = z
  .object({
    stroke: z.enum(STROKES),
    name: z.string().trim().min(2).max(80),
    requiredView: z.enum(VIEWS),
    optionalViews: z.array(z.enum(VIEWS)).max(3),
    steps: z.array(z.object({ title: z.string().trim().min(2).max(80), detail: z.string().trim().max(400), joints: z.string().trim().max(400).optional() })).min(1).max(15),
    positions: z
      .array(
        z.object({
          phase: z.string().trim().min(2).max(40),
          cue: z.string().trim().min(2).max(200),
          metric: z.string().regex(/^(contact|swing|pre|post)_[a-z_]{2,40}$/).optional(),
          topic: z.string().regex(/^[a-z0-9_-]{2,80}$/).optional(),
          min: z.number().finite().optional(),
          max: z.number().finite().optional(),
        }),
      )
      .min(1)
      .max(20),
    status: z.enum(["draft", "validated"]),
    objective: z.string().trim().max(1500).optional(),
    category: z.enum(["attack", "defense", "transition", "other"]),
    active: z.boolean(),
  })
  .refine((g) => !g.optionalViews.includes(g.requiredView), { path: ["optionalViews"], message: "required" })
  .refine((g) => g.positions.every((p) => p.min === undefined || p.max === undefined || p.min <= p.max), { path: ["positions"], message: "range" });

/** Artículo de la memoria de metodología. */
export const knowledgeArticleSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,80}$/),
  title: z.string().trim().min(2).max(160),
  category: z.enum(["general", "improve", "technique", "faq"]),
  metric: z.string().regex(/^contact_[a-z_]{2,40}$/).optional(),
  strokeCategory: z.enum(["attack", "defense", "transition"]).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(20),
  body: z.string().trim().min(1).max(20000),
  status: z.enum(["draft", "validated"]),
});

/** Metodología personalizada que sube el entrenador a un jugador. */
export const playerMethodologySchema = z.object({
  playerId: z.string().uuid(),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().max(20000),
});

/** Metodología personalizada de un golpe del entrenador (pasos y posición biomecánica). */
export const coachStrokeGuideSchema = z.object({
  stroke: z.enum(STROKES),
  objective: z.string().trim().max(1500).optional(),
  steps: z.array(z.object({ title: z.string().trim().min(2).max(80), detail: z.string().trim().max(400), joints: z.string().trim().max(400).optional() })).min(1).max(15),
  positions: z
    .array(
      z.object({
        phase: z.string().trim().min(2).max(40),
        cue: z.string().trim().min(2).max(200),
        metric: z.string().regex(/^(contact|swing|pre|post)_[a-z_]{2,40}$/).optional(),
        min: z.number().finite().optional(),
        max: z.number().finite().optional(),
        topic: z.string().regex(/^[a-z0-9_-]{2,80}$/).optional(),
        /** Explicación propia del entrenador de cómo corregirlo (tiene prioridad sobre la memoria base). */
        improve: z.string().trim().max(1500).optional(),
      }),
    )
    .max(20)
    .refine((ps) => ps.every((p) => p.min === undefined || p.max === undefined || p.min <= p.max), { message: "range" }),
});
