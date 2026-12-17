import { STROKE_CODES } from "@playnex/core";
import { aiConfig, aiOnce } from "@/lib/ai-openai";
import { getUser } from "@/lib/auth";

/** Respuesta estructurada (JSON Schema estricto) de la comprobación del golpe. */
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "evidence", "stroke", "hand", "perspective", "bounce", "alternatives", "reason"],
  properties: {
    verdict: { type: "string", enum: ["compatible", "incompatible", "unclear"] },
    evidence: { type: "array", items: { type: "string" } },
    stroke: { type: ["string", "null"] },
    hand: { type: "string", enum: ["right", "left", "unclear"] },
    perspective: { type: "string", enum: ["0", "45", "90", "135", "180", "unclear"] },
    bounce: { type: "string", enum: ["air", "bounce", "unclear"] },
    alternatives: { type: "array", items: { type: "string" } },
    reason: { type: "string" },
  },
};

/**
 * GNOHUB identifica el golpe viendo el vídeo (vista general + cámara lenta), con las reglas de
 * nuestra metodología y las pistas del esqueleto (mano de la pala, lado del cuerpo, por encima de la
 * cabeza). Devuelve el golpe (uno de los de la metodología), si la bola bota antes o va en el aire, y
 * el porqué. El jugador puede corregirlo después.
 */
const RULES = [
  "REGLAS DE NUESTRA METODOLOGÍA PARA RECONOCER EL GOLPE:",
  "1. Mano de la pala: mira con qué mano sujeta la pala (diestro = derecha, zurdo = izquierda). Puede ser diestro o zurdo.",
  "2. Derecha o revés: en la DERECHA la pala está por el lado de la mano de la pala (diestro → lado derecho del cuerpo; zurdo → lado izquierdo). En el REVÉS, al contrario (diestro → lado izquierdo; zurdo → lado derecho).",
  "3. Por encima de la cabeza (remate, bandeja, víbora, rulo, gancho): en un diestro la bola está en el lado derecho o justo encima del cuerpo; en un zurdo, al contrario.",
  "4. Bote: en las VOLEAS y en los remates, bandejas, víboras, rulos y ganchos la bola se juega SIN BOTAR (en el aire). En los demás golpes de defensa y de transición (derecha, revés, chiquita, globo, salidas de pared…) la bola tiene que BOTAR antes.",
  "5. Voleas: cortada de ataque → la pala entra de arriba hacia abajo, con paso adelante, y puede armar algo más; plana de ataque (chancletazo) → movimiento recto y mayor terminación, con el peso muy adelante; bloqueo → SIN paso adelante, brazo recto, codos cerca del cuerpo, poco recorrido (no hay tiempo de reacción).",
  "6. La posición en la pista ayuda: cerca de la red → voleas y golpes de ataque; al fondo o junto a la pared → defensa.",
].join("\n");

export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "notLoggedIn" }, { status: 401 });
  if (!aiConfig()) return Response.json({ error: "disabled" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as {
    images?: string[];
    hints?: { hand?: string | null; side?: string | null; overhead?: boolean | null; view?: string | null; impactAt?: number | null };
    /** Golpe elegido por el usuario y lateralidad declarada: se COMPRUEBA, no se sustituye. */
    selected?: string | null;
    laterality?: "right" | "left" | null;
  } | null;
  const images = (body?.images ?? []).filter((b) => typeof b === "string" && /^[A-Za-z0-9+/=]+$/.test(b) && b.length < 1_500_000).slice(0, 4);
  if (!images.length) return Response.json({ error: "noImages" }, { status: 400 });
  const h = body?.hints ?? {};
  const selected = typeof body?.selected === "string" && STROKE_CODES.includes(body.selected) ? body.selected : null;
  const lat = body?.laterality === "left" || body?.laterality === "right" ? body.laterality : null;

  const names = ((await import("../../../../messages/es.json")).default as { Vision: { admin: { strokes: Record<string, string> } } }).Vision.admin.strokes;
  const list = STROKE_CODES.map((c) => `- ${c}: ${names[c] ?? c}`).join("\n");
  const hints = [
    h.hand === "right" || h.hand === "left" ? `- El esqueleto ve que golpea con la mano ${h.hand === "left" ? "IZQUIERDA (zurdo)" : "DERECHA (diestro)"}.` : null,
    h.side === "forehand" || h.side === "backhand" ? `- En 3D, en el impacto la pala está ${h.side === "forehand" ? "del lado de la mano de la pala (derecha)" : "del lado contrario a la mano de la pala (revés)"}.` : null,
    typeof h.overhead === "boolean" ? `- En el impacto la muñeca está ${h.overhead ? "POR ENCIMA" : "por debajo"} de la cabeza.` : null,
    h.view ? `- Cámara: ${h.view === "side" ? "de lado" : h.view === "front" ? "de frente" : "desde atrás"}.` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await aiOnce({
    maxTokens: 4000,
    effort: "medium",
    schema: { name: "gnohub_stroke_check", schema: SCHEMA },
    log: { supabase, userId: user.id, task: "stroke_check", debug: { frames: images.length * 12, selected, laterality: lat, hints } },
    system: [
      "Eres un entrenador de pádel de élite. Identificas QUÉ GOLPE hace el jugador en un vídeo, que recibes como hojas de 12 fotogramas en orden (izquierda a derecha, arriba abajo): la 1.ª es el vídeo completo; las siguientes, el golpe a cámara lenta (cada 1/18 s, tiempo respecto al impacto; «IMPACTO» en verde).",
      RULES,
      "Las pistas del esqueleto pueden fallar: manda lo que ves en los fotogramas.",
      "Elige UNO de estos golpes (usa el código exacto):",
      list,
      selected
        ? `El USUARIO ha elegido el golpe «${selected}» (${names[selected] ?? selected})${lat ? ` y dice que es ${lat === "left" ? "zurdo" : "diestro"}` : ""}. Tu tarea es COMPROBAR si lo que ves es compatible con esa elección, no sustituirla. verdict: «compatible» si lo que ves encaja; «incompatible» SOLO si hay evidencias claras y concretas en contra (indícalas); «unclear» si no se puede saber (p. ej. no se ve si la bola bota). No des probabilidades.`
        : "",
      "Responde con el JSON del esquema: verdict, evidence (evidencias concretas), stroke (el código del golpe que ves; null si no se ve claro), hand (mano de la pala que ves), perspective (ángulo real de la cámara respecto al jugador: 0 de frente, 90 de lado, 180 desde atrás, 45/135 oblicuos), bounce, alternatives (códigos) y reason (1-2 frases en español).",
    ].join("\n"),
    content: [
      ...images.map((data, i) => ({ type: "image" as const, data, path: `hoja ${i + 1}` })),
      { type: "text" as const, text: `${hints ? `Pistas del esqueleto:\n${hints}\n` : ""}¿Qué golpe es? Responde con el JSON.` },
    ],
  }).catch(() => null);
  if (!res?.json) return Response.json({ error: "failed" }, { status: 502 });
  const j = res.json as Record<string, unknown>;
  const stroke = typeof j.stroke === "string" && STROKE_CODES.includes(j.stroke) ? j.stroke : null;
  const alternatives = (Array.isArray(j.alternatives) ? j.alternatives : []).filter((s): s is string => typeof s === "string" && STROKE_CODES.includes(s) && s !== stroke).slice(0, 3);
  const verdict = j.verdict === "compatible" || j.verdict === "incompatible" ? j.verdict : "unclear";
  const evidence = (Array.isArray(j.evidence) ? j.evidence : []).filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 200)).slice(0, 4);
  return Response.json({
    verdict: selected ? verdict : null,
    evidence,
    stroke,
    hand: j.hand === "left" || j.hand === "right" ? j.hand : null,
    perspective: ["0", "45", "90", "135", "180"].includes(String(j.perspective)) ? Number(j.perspective) : null,
    bounce: j.bounce === "air" || j.bounce === "bounce" ? j.bounce : "unclear",
    alternatives,
    reason: typeof j.reason === "string" ? j.reason.slice(0, 400) : "",
  });
}
