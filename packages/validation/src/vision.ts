import { z } from "zod";

const code = z.string().regex(/^[a-z0-9_]{2,60}$/);
const num = z.number().finite();

const scale = z.discriminatedUnion("type", [
  z.object({ type: z.literal("higher"), poor: num, good: num, excellent: num }).refine((s) => s.poor < s.good && s.good < s.excellent, "order"),
  z.object({ type: z.literal("lower"), excellent: num, good: num, poor: num }).refine((s) => s.excellent < s.good && s.good < s.poor, "order"),
  z.object({ type: z.literal("range"), min: num, max: num, tolerance: num.positive() }).refine((s) => s.min <= s.max, "order"),
]);

/** Metodología de PLAYNEX Vision: se valida entera antes de guardar una versión. */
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

/** Perfil de PLAYNEX Vision. */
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

export const STROKES = ["derecha", "reves", "volea_derecha", "volea_reves", "bandeja", "vibora", "remate", "globo", "salida_pared", "bajada_pared", "saque", "resto"] as const;

const VIEWS = ["back", "side", "front", "other"] as const;

/** Guía de un golpe (editable por el responsable técnico). */
export const strokeGuideSchema = z
  .object({
    stroke: z.enum(STROKES),
    name: z.string().trim().min(2).max(80),
    requiredView: z.enum(VIEWS),
    optionalViews: z.array(z.enum(VIEWS)).max(3),
    steps: z.array(z.object({ title: z.string().trim().min(2).max(80), detail: z.string().trim().max(400) })).min(1).max(15),
    positions: z
      .array(
        z.object({
          phase: z.string().trim().min(2).max(40),
          cue: z.string().trim().min(2).max(200),
          metric: z.string().regex(/^contact_[a-z_]{2,40}$/).optional(),
          min: z.number().finite().optional(),
          max: z.number().finite().optional(),
        }),
      )
      .min(1)
      .max(20),
    status: z.enum(["draft", "validated"]),
  })
  .refine((g) => !g.optionalViews.includes(g.requiredView), { path: ["optionalViews"], message: "required" })
  .refine((g) => g.positions.every((p) => p.min === undefined || p.max === undefined || p.min <= p.max), { path: ["positions"], message: "range" });
