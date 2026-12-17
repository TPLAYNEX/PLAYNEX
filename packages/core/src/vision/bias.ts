/**
 * GNOHUB · detector de instrucciones que sesgan la puntuación (apartado 7 de las especificaciones).
 * Busca en un texto (reglas internas, instrucciones permanentes, mensaje enviado) frases que
 * obliguen a bajar o subir notas sin justificación biomecánica, o que den a la IA la identidad o el
 * nivel del jugador. Devuelve cada frase encontrada para revisarla; no cambia nada por sí solo.
 */
export type BiasHit = { code: string; sentence: string };

export const BIAS_PATTERNS: { code: string; re: RegExp }[] = [
  { code: "no_gifts", re: /no regales? (las |ninguna |puntos|notas|puntuaci)/i },
  { code: "doubt_lower", re: /ante la duda[^.]*\b(baj|men|rest|penaliz)/i },
  { code: "lower_when_unsure", re: /\b(reduce|baja|resta|penaliza)\b[^.,;()]{0,40}\b(nota|puntu|puntos)[^.,;()]{0,30}\b(cuando|si)\b[^.,;()]{0,30}(falt|no (se )?(pued|ve)|duda|informaci)/i },
  { code: "avoid_high", re: /(evita|no (otorgues|des|pongas))[^.]*(nota|puntuaci)[^.]*alt/i },
  { code: "conservative", re: /(s[eé]|mant[eé]n(te)?)[^.]*conservador[^.]*(nota|puntu)/i },
  { code: "reserve_top", re: /(reserva|solo|s[oó]lamente|nunca)[^.]*(9\d|100|10\/10|m[aá]ximo)[^.]*(para|si|salvo|excepto)?/i },
  { code: "reserve_top", re: /\b(el m[aá]ximo|la nota m[aá]xima|9\d|100)\b[^.]{0,25}\b(solo|s[oó]lamente|reservad[oa])\b/i },
  { code: "cap_pro", re: /(no deber[ií]a|no puede|nunca)[^.]*superar[^.]*(nota|puntu|\d)/i },
  { code: "always_errors", re: /busca siempre (errores|fallos|defectos)|siempre (hay|existe) (un )?(error|margen)/i },
  { code: "penalize_unverifiable", re: /penaliza[^.]*(lo|aquello) que no (puedas )?(comprobar|ver|confirmar)/i },
  { code: "fixed_distribution", re: /distribuci[oó]n (predeterminada|fija|normal) de (notas|puntu)/i },
  { code: "identity", re: /\b(jos[eé] (antonio )?jim[eé]nez|n[ºo°]\s*27|n[uú]mero 27 del mundo|top ?30|campe[oó]n del mundo)\b/i },
];

/** Frases del texto que coinciden con algún patrón de sesgo. */
export function scanBias(text: string): BiasHit[] {
  const out: BiasHit[] = [];
  const sentences = text.split(/(?<=[.!?\n])\s+/);
  for (const s of sentences) {
    for (const p of BIAS_PATTERNS) {
      if (p.re.test(s)) {
        // «solo con evidencia» o «el máximo si se cumplen los criterios» no son sesgo
        if (p.code === "reserve_top" && /(evidencia|criterios|cumpl)/i.test(s) && !/(nunca|reserva)/i.test(s)) continue;
        // El principio de neutralidad cita lo que NO hay que hacer: no es un sesgo
        if (/no (aumentes|subas) ni (disminuyas|bajes) artificialmente/i.test(s) || /no reducir artificialmente/i.test(s)) continue;
        out.push({ code: p.code, sentence: s.trim().slice(0, 400) });
      }
    }
  }
  return out;
}
