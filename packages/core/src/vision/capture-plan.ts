/**
 * GNOHUB · plan de grabación y selección previa del golpe.
 *
 *  - Catálogo de las 25 ejecuciones de la memoria biomecánica (por número de perfil), agrupadas en las
 *    categorías de la app, con su variante de derecha/revés (y abierta/cerrada en doble pared) y el
 *    código de golpe del motor. Los textos (título, distancias…) vienen de la base de conocimiento.
 *  - Perspectivas 0° (frontal), 45° (frontal oblicua), 90° (lateral), 135° (posterior oblicua) y
 *    180° (posterior), respecto a la orientación de REFERENCIA del jugador hacia la red (no a cómo
 *    gira el cuerpo durante el golpe). Lado de la cámara según lateralidad y lado de ejecución.
 *  - Observabilidad: qué variables se pueden medir bien, con limitaciones o nada desde cada
 *    perspectiva. El motor la usa: cambia las variables evaluables y la confianza (provisional).
 */
import type { BiomechVar } from "./biomech";

export const PERSPECTIVES = [0, 45, 90, 135, 180] as const;
export type Perspective = (typeof PERSPECTIVES)[number];
export type Laterality = "right" | "left";
export type BodySide = "right" | "left";
/** Lado de ejecución del golpe: derecha (lado de la mano dominante) o revés (el otro lado). */
export type ExecutionSide = "forehand" | "backhand";

export const STROKE_GROUPS = ["serve", "baseline", "wall", "lobs", "volleys", "dropShot", "aerial", "smash"] as const;
export type StrokeGroup = (typeof STROKE_GROUPS)[number];

export type VariantDef = {
  /** Número de perfil (1–25) en la memoria biomecánica. */
  profile: number;
  group: StrokeGroup;
  /** Códigos del motor: un único golpe, o por lado (derecha/revés) y, en doble pared, por tipo. */
  strokes: { stroke: string; side?: ExecutionSide; kind?: "open" | "closed" }[];
  /** Lado de ejecución fijo (p. ej. «Derecha plana» es de derecha); null = se elige o no aplica. */
  fixedSide: ExecutionSide | null;
  /** Golpe por encima de la cabeza (se ejecuta en el lado dominante). */
  overhead: boolean;
};

const two = (base: string): VariantDef["strokes"] => [
  { stroke: `${base}_derecha`, side: "forehand" },
  { stroke: `${base}_reves`, side: "backhand" },
];

/** Las 25 ejecuciones de la memoria biomecánica, en el orden de las categorías de la app. */
export const VARIANTS: readonly VariantDef[] = [
  { profile: 1, group: "serve", strokes: [{ stroke: "saque" }], fixedSide: "forehand", overhead: false },
  { profile: 2, group: "baseline", strokes: [{ stroke: "derecha_plana" }], fixedSide: "forehand", overhead: false },
  { profile: 3, group: "baseline", strokes: [{ stroke: "reves_plano" }], fixedSide: "backhand", overhead: false },
  { profile: 4, group: "baseline", strokes: [{ stroke: "derecha_liftada" }], fixedSide: "forehand", overhead: false },
  { profile: 5, group: "baseline", strokes: [{ stroke: "reves_liftado" }], fixedSide: "backhand", overhead: false },
  { profile: 6, group: "wall", strokes: [{ stroke: "salida_pared_derecha" }], fixedSide: "forehand", overhead: false },
  { profile: 7, group: "wall", strokes: [{ stroke: "salida_pared_reves" }], fixedSide: "backhand", overhead: false },
  {
    profile: 8,
    group: "wall",
    strokes: [
      { stroke: "doble_pared_abierta_derecha", side: "forehand", kind: "open" },
      { stroke: "doble_pared_abierta_reves", side: "backhand", kind: "open" },
      { stroke: "doble_pared_cerrada_derecha", side: "forehand", kind: "closed" },
      { stroke: "doble_pared_cerrada_reves", side: "backhand", kind: "closed" },
    ],
    fixedSide: null,
    overhead: false,
  },
  { profile: 9, group: "lobs", strokes: two("globo_alto"), fixedSide: null, overhead: false },
  { profile: 10, group: "lobs", strokes: two("globo_rapido"), fixedSide: null, overhead: false },
  { profile: 11, group: "lobs", strokes: two("chiquita"), fixedSide: null, overhead: false },
  { profile: 12, group: "volleys", strokes: two("volea_cortada"), fixedSide: null, overhead: false },
  { profile: 13, group: "volleys", strokes: two("volea_plana"), fixedSide: null, overhead: false },
  { profile: 14, group: "volleys", strokes: two("volea_bloqueo"), fixedSide: null, overhead: false },
  { profile: 15, group: "volleys", strokes: two("volea_transicion"), fixedSide: null, overhead: false },
  { profile: 16, group: "volleys", strokes: two("volea_reja"), fixedSide: null, overhead: false },
  { profile: 17, group: "dropShot", strokes: [{ stroke: "dejada" }], fixedSide: null, overhead: false },
  { profile: 18, group: "aerial", strokes: [{ stroke: "bandeja" }], fixedSide: "forehand", overhead: true },
  { profile: 19, group: "aerial", strokes: [{ stroke: "vibora" }], fixedSide: "forehand", overhead: true },
  { profile: 20, group: "aerial", strokes: [{ stroke: "gancho" }], fixedSide: "forehand", overhead: true },
  { profile: 21, group: "aerial", strokes: [{ stroke: "rulo" }], fixedSide: "forehand", overhead: true },
  { profile: 22, group: "smash", strokes: [{ stroke: "remate_liftado" }], fixedSide: "forehand", overhead: true },
  { profile: 23, group: "smash", strokes: [{ stroke: "remate_plano" }], fixedSide: "forehand", overhead: true },
  { profile: 24, group: "smash", strokes: [{ stroke: "remate_por_tres" }], fixedSide: "forehand", overhead: true },
  { profile: 25, group: "smash", strokes: [{ stroke: "remate_por_cuatro" }], fixedSide: "forehand", overhead: true },
];

export const variantOf = (profile: number) => VARIANTS.find((v) => v.profile === profile) ?? null;
export const variantOfStroke = (stroke: string) => VARIANTS.find((v) => v.strokes.some((s) => s.stroke === stroke)) ?? null;

/** Código del motor para una variante, lado y (en doble pared) tipo. null si falta elegir algo. */
export function strokeCode(profile: number, side: ExecutionSide | null, kind: "open" | "closed" | null = null): string | null {
  const v = variantOf(profile);
  if (!v) return null;
  if (v.strokes.length === 1) return v.strokes[0]!.stroke;
  const s = side ?? v.fixedSide;
  const hit = v.strokes.find((x) => x.side === s && (x.kind === undefined || x.kind === kind));
  return hit?.stroke ?? null;
}

/** ¿Qué hay que elegir además de la variante? */
export function variantNeeds(profile: number): { side: boolean; kind: boolean } {
  const v = variantOf(profile);
  return { side: Boolean(v && v.strokes.length > 1), kind: Boolean(v?.strokes.some((s) => s.kind)) };
}

/** Lado de ejecución de un golpe ya elegido (por su código). */
export function executionSide(stroke: string): ExecutionSide {
  const v = variantOfStroke(stroke);
  const s = v?.strokes.find((x) => x.stroke === stroke);
  return s?.side ?? v?.fixedSide ?? "forehand";
}

/** Lado del cuerpo donde se ejecuta: la derecha, por el lado dominante; el revés, por el otro. */
export function executionBodySide(laterality: Laterality, side: ExecutionSide): BodySide {
  return side === "forehand" ? laterality : laterality === "right" ? "left" : "right";
}

export type PreferredPerspective = {
  deg: Perspective;
  /** Grados tal como los da la guía (p. ej. «60–90°»). */
  text: string;
  /** Respecto a qué lado se coloca la cámara: el dominante, el de ejecución del golpe o indiferente. */
  sideRule: "dominant" | "execution" | "any";
};

/** Interpreta la perspectiva de la guía de grabación (texto del perfil). */
export function parsePerspective(text: string): PreferredPerspective {
  const nums = (text.match(/\d+/g) ?? []).map(Number).filter((n) => n <= 180);
  const raw = nums.length ? Math.max(...nums) : 90;
  const deg = PERSPECTIVES.reduce((b, p) => (Math.abs(p - raw) < Math.abs(b - raw) ? p : b), 90 as Perspective);
  const t = text.toLowerCase();
  const sideRule: PreferredPerspective["sideRule"] = t.includes("dominante") ? "dominant" : deg === 0 || deg === 180 ? "any" : "execution";
  return { deg, text, sideRule };
}

/** Lado de colocación de la cámara (respecto al jugador mirando a la red). null = da igual (0° y 180°). */
export function cameraSide(p: PreferredPerspective | { deg: Perspective; sideRule: PreferredPerspective["sideRule"] }, laterality: Laterality, side: ExecutionSide): BodySide | null {
  if (p.deg === 0 || p.deg === 180 || p.sideRule === "any") return null;
  return p.sideRule === "dominant" ? laterality : executionBodySide(laterality, side);
}

/**
 * Posición del móvil en una vista desde arriba (el jugador en el origen mirando a la red, hacia −y),
 * a `distance` metros. 0° = delante (entre el jugador y la red), 90° = al lado, 180° = detrás.
 */
export function cameraPosition(deg: Perspective, side: BodySide | null, distance: number): { x: number; y: number } {
  const a = (deg * Math.PI) / 180;
  const sx = side === "left" ? -1 : 1;
  // «+ 0» evita el -0 (mismo punto, pero distinto al comparar)
  return { x: Math.round(Math.sin(a) * distance * sx * 100) / 100 + 0, y: Math.round(-Math.cos(a) * distance * 100) / 100 + 0 };
}

/** Fotogramas por segundo recomendados (guía de grabación, «Captura estándar»). */
export function recommendedFps(profile: number): { preferred: number; minimum: number } {
  const v = variantOf(profile);
  if (!v) return { preferred: 120, minimum: 60 };
  if (v.group === "smash" || v.profile === 19) return { preferred: 240, minimum: 120 };
  if ([9, 11, 14, 17].includes(v.profile)) return { preferred: 120, minimum: 60 };
  return { preferred: 120, minimum: 60 };
}

/** Primer número de un texto como «3–4 m» (para el dibujo). */
export function firstMeters(text: string, fallback = 3.5): number {
  const m = /(\d+(?:[.,]\d+)?)(?:\s*[–-]\s*(\d+(?:[.,]\d+)?))?/.exec(text);
  if (!m) return fallback;
  const a = Number(m[1]!.replace(",", "."));
  const b = m[2] ? Number(m[2].replace(",", ".")) : a;
  return (a + b) / 2;
}

// Observabilidad --------------------------------------------------------------------------------

export type Observability = "good" | "limited" | "none";

/**
 * Qué se puede medir con una sola cámara desde cada perspectiva (proyección 2D). Provisional:
 * de lado se ven flexión, avance y altura; de frente, simetría y apoyos; desde atrás, alineación;
 * las oblicuas, armado y rotación proyectada. La elevación del brazo se ve mejor en el plano frontal.
 */
export const OBSERVABILITY: Record<BiomechVar, Record<Perspective, Observability>> = {
  knee_flex_load: { 0: "limited", 45: "limited", 90: "good", 135: "limited", 180: "limited" },
  elbow_flex_backswing: { 0: "limited", 45: "good", 90: "good", 135: "good", 180: "limited" },
  elbow_flex_contact: { 0: "limited", 45: "good", 90: "good", 135: "good", 180: "limited" },
  racket_path_deg: { 0: "none", 45: "limited", 90: "good", 135: "limited", 180: "none" },
  arm_elevation_backswing: { 0: "good", 45: "good", 90: "limited", 135: "good", 180: "good" },
  trunk_lean_contact: { 0: "limited", 45: "limited", 90: "good", 135: "limited", 180: "limited" },
  racket_height_ratio: { 0: "limited", 45: "limited", 90: "limited", 135: "limited", 180: "limited" },
};

/** Cuánto baja la confianza al grabar desde otra perspectiva distinta de la óptima (provisional). */
export function perspectiveFactor(selected: Perspective, optimal: Perspective): number {
  const d = Math.abs(selected - optimal);
  return d === 0 ? 1 : d <= 45 ? 0.75 : d <= 90 ? 0.5 : 0.35;
}

/** Limitaciones de una perspectiva para unas variables: las que no se ven y las que se ven con límites. */
export function perspectiveLimits(vars: BiomechVar[], deg: Perspective): { none: BiomechVar[]; limited: BiomechVar[] } {
  return {
    none: vars.filter((v) => OBSERVABILITY[v][deg] === "none"),
    limited: vars.filter((v) => OBSERVABILITY[v][deg] === "limited"),
  };
}

/** Perspectiva (grados) → vista de cámara guardada en el vídeo. */
export const viewOfPerspective = (deg: Perspective): "front" | "side" | "back" | "other" => (deg === 0 ? "front" : deg === 90 ? "side" : deg === 180 ? "back" : "other");

// Comprobación del golpe elegido -------------------------------------------------------------------

export type StrokeCheck = {
  status: "compatible" | "incompatible" | "unverified";
  /** Evidencias de incompatibilidad (cada una, comprobable). Sin probabilidades inventadas. */
  evidence: string[];
  /** Comprobaciones que sí coinciden. */
  agreements: string[];
};

/**
 * ¿El movimiento observado es compatible con el golpe elegido? Solo con evidencias concretas:
 * la mano que golpea frente a la lateralidad declarada, el lado de ejecución (derecha/revés, visto
 * en 3D) y si el golpe es por encima de la cabeza. La IA puede añadir su propia evidencia (bote,
 * trayectoria de la pala). Con 2 o más evidencias → «incompatible» (pedir confirmación); con 0 y
 * alguna coincidencia → «compatible»; si no hay datos → «unverified» (se mantiene la selección).
 */
export function checkStroke(input: {
  stroke: string;
  laterality: Laterality;
  hittingArm: Laterality | null;
  side3d: ExecutionSide | null;
  overheadSeen: boolean | null;
  ai?: { verdict: "compatible" | "incompatible" | "unclear"; reason: string } | null;
}): StrokeCheck {
  const v = variantOfStroke(input.stroke);
  const evidence: string[] = [];
  const agreements: string[] = [];
  if (input.hittingArm) {
    if (input.hittingArm !== input.laterality) evidence.push("arm");
    else agreements.push("arm");
  }
  if (input.side3d) {
    const expected = executionSide(input.stroke);
    if (v && !v.overhead) {
      if (input.side3d !== expected) evidence.push("side");
      else agreements.push("side");
    }
  }
  if (input.overheadSeen !== null && v) {
    if (v.overhead && !input.overheadSeen) evidence.push("notOverhead");
    else if (!v.overhead && input.overheadSeen && v.group !== "volleys") evidence.push("overhead");
    else agreements.push("height");
  }
  if (input.ai?.verdict === "incompatible") evidence.push("ai");
  else if (input.ai?.verdict === "compatible") agreements.push("ai");
  const status: StrokeCheck["status"] = evidence.length >= 2 ? "incompatible" : evidence.length === 0 && agreements.length ? "compatible" : "unverified";
  return { status, evidence, agreements };
}
