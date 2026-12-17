/**
 * Identificación del golpe: separa lo que eligió el jugador de lo que se VE en el vídeo.
 *  - Mano dominante: la indicada por el jugador y la vista por la IA.
 *  - Lado de ejecución: derecha (forehand, lado de la mano dominante) o revés (backhand).
 *  - Lado del cuerpo donde se golpea: depende de la mano y del lado (diestro + revés = izquierdo).
 *  - Golpe seleccionado (nunca se cambia) y golpe identificado visualmente.
 *  - Perfil biomecánico que se recuperó para evaluar (el del golpe seleccionado).
 * Si hay discrepancia, la evaluación se enseña DESPUÉS de una advertencia.
 */
export type Side = "forehand" | "backhand";
export type Hand = "right" | "left";

/** Lado de ejecución que implica el código del golpe (derecha/revés), si lo indica. */
export function sideOfStroke(code: string | null | undefined): Side | null {
  if (!code) return null;
  if (/(^|_)derecha($|_)/.test(code)) return "forehand";
  if (/(^|_)reves($|_)/.test(code)) return "backhand";
  return null;
}

/** Lado del cuerpo donde se golpea. */
export function bodySide(hand: Hand | null, side: Side | null): Hand | null {
  if (!hand || !side) return null;
  return side === "forehand" ? hand : hand === "right" ? "left" : "right";
}

export type StrokeIdentity = {
  selected: string | null;
  selectedSide: Side | null;
  handIndicated: Hand | null;
  handSeen: Hand | null;
  seenStroke: string | null;
  seenSide: Side | null;
  verdict: "compatible" | "incompatible" | "unclear" | null;
  profile: string | null;
  bodySideSelected: Hand | null;
  bodySideSeen: Hand | null;
  /** Motivos de advertencia (vacío = sin discrepancias). */
  issues: ("stroke_incompatible" | "side_mismatch" | "hand_mismatch" | "stroke_unclear")[];
};

export function strokeIdentity(i: {
  selected: string | null;
  laterality: Hand | null;
  review: { stroke_check?: { verdict?: string; seen_stroke?: string; seen_side?: string } | null; laterality_seen?: string | null; hand?: string | null } | null;
  profile: string | null;
}): StrokeIdentity {
  const sc = i.review?.stroke_check ?? null;
  const seenHandRaw = i.review?.laterality_seen ?? i.review?.hand ?? null;
  const handSeen: Hand | null = seenHandRaw === "right" || seenHandRaw === "left" ? seenHandRaw : null;
  const seenSide: Side | null = sc?.seen_side === "forehand" || sc?.seen_side === "backhand" ? sc.seen_side : null;
  const verdict = sc?.verdict === "compatible" || sc?.verdict === "incompatible" || sc?.verdict === "unclear" ? sc.verdict : null;
  const selectedSide = sideOfStroke(i.selected);
  const seenStroke = sc?.seen_stroke?.trim() || null;
  const issues: StrokeIdentity["issues"] = [];
  if (verdict === "incompatible") issues.push("stroke_incompatible");
  if (selectedSide && seenSide && selectedSide !== seenSide) issues.push("side_mismatch");
  if (i.laterality && handSeen && i.laterality !== handSeen) issues.push("hand_mismatch");
  if (verdict === "unclear") issues.push("stroke_unclear");
  const hand = i.laterality ?? handSeen;
  return {
    selected: i.selected,
    selectedSide,
    handIndicated: i.laterality,
    handSeen,
    seenStroke,
    seenSide,
    verdict,
    profile: i.profile,
    bodySideSelected: bodySide(hand, selectedSide),
    bodySideSeen: bodySide(handSeen ?? hand, seenSide),
    issues,
  };
}

/** ¿Hay que avisar ANTES de enseñar la evaluación? (no por un golpe solo «poco claro»). */
export const needsStrokeWarning = (s: StrokeIdentity) => s.issues.some((x) => x !== "stroke_unclear");
