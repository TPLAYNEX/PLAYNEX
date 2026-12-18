/**
 * GNOHUB V3 · escala de la VOLEA CORTADA DE ATAQUE (borrador pendiente de aprobación de José).
 * Vale para derecha y revés; cambian el pie de apoyo habitual, el lado del contacto respecto al
 * cuerpo, el uso de la mano libre y la orientación de los hombros. Zurdos: en espejo.
 * Señales VISIBLES (sin «el brazo solo dirige» ni «mirada fija»). No se impone paso simultáneo al
 * impacto, preparación antes del cruce de red ni un perfil único: se valora la función según la
 * altura de la bola, el tiempo disponible y el ángulo de cámara. La trayectoria es el recorrido de
 * la pala; el efecto o el destino de la pelota no se puntúan salvo que se vean.
 */
import type { PointsKey } from "./openai-eval";

export type RubricCriterion = { id: string; key: boolean; dynamic: boolean; text: string };
/** Rasgos por nivel, de mayor a menor (10, 9, 8, 7, 6, 5, 4, 3, 1-2, 0). */
export type RubricSection = { key: PointsKey; criteria: RubricCriterion[]; levels: [string, string][] };
export type Rubric = { id: string; version: string; strokes: string[]; objective: string; sideNotes: { forehand: string; backhand: string }; functionalRules: string[]; sections: RubricSection[] };

const L = (pairs: [string, string][]) => pairs;

export const RUBRIC_VOLEA_CORTADA: Rubric = {
  id: "volea_cortada_ataque",
  version: "borrador-2026-12-18b",
  strokes: ["volea_cortada_derecha", "volea_cortada_reves"],
  objective: "Dirigir la pelota con control, profundidad o ángulo y efecto cortado desde la red, sin perder el equilibrio para la siguiente bola.",
  sideNotes: {
    forehand: "Derecha: contacto en el lado de la mano de la pala; apoyo habitual con el pie contrario adelantado (se admite abierto si es eficiente).",
    backhand: "Revés: contacto algo más adelantado; hombro del lado de la pala hacia la pelota; la mano libre acompaña la preparación; apoyo habitual con el pie del lado de la pala.",
  },
  /**
   * Reglas biomecánicas FUNCIONALES (correcciones de José, 18-12-2026). Se valoran la función y la
   * sincronización, no la forma por sí sola; no se infiere lo que no se ve; no se premia por defecto.
   */
  functionalRules: [
    "Un armado amplio y anticipado que llega a tiempo y no descoordina no penaliza; solo cuenta si llega tarde o rompe la sincronización.",
    "Un apoyo delantero en el impacto o justo después NO implica por sí solo transferencia tardía: valora la sincronización y si el cuerpo avanza con el golpe.",
    "Cadena: distingue cadena integrada (piernas, tronco y brazo coordinados, el cuerpo avanza en el contacto) de transferencia tardía con dependencia del brazo.",
    "Brazo libre: distingue el que estabiliza y acompaña la rotación del que descoordina o tira del tronco hacia atrás.",
    "Recorrido: distingue el descenso con avance hacia el objetivo del corte excesivamente vertical sin penetración.",
    "Recuperación: distingue la recuperación equilibrada de la zancada que frena la recolocación.",
    "No deduzcas bote, efecto ni resultado de la pelota si no se ven en las imágenes.",
    "No premies por defecto: sin rasgos visibles del nivel, no se asigna ese nivel.",
  ],
  sections: [
    {
      key: "positioning_distance",
      criteria: [
        { id: "distancia", key: true, dynamic: false, text: "distancia funcional cuerpo-pelota (brazo semiflexionado)" },
        { id: "apoyo", key: true, dynamic: true, text: "apoyo o paso hacia la bola en función del tiempo disponible" },
        { id: "base", key: false, dynamic: false, text: "base estable" },
        { id: "altura", key: false, dynamic: false, text: "altura resuelta con las piernas" },
      ],
      levels: L([
        ["10", "como 9 y ajuste de altura y distancia adaptado al tiempo disponible en toda la fase"],
        ["9", "distancia y base estables sin ajuste visible del brazo o del tronco"],
        ["8", "distancia útil; un ajuste visible del brazo o del tronco"],
        ["7", "colocación aceptable; corrección leve que se nota en el contacto"],
        ["6", "llega a la pelota pero encogido o estirado; compensa con el brazo"],
        ["5", "mala distancia visible o pies parados; se agacha con la espalda"],
        ["4", "colocación muy justa; desequilibrio parcial en el impacto"],
        ["3", "golpea desequilibrado, muy lejos o muy pegado"],
        ["1-2", "golpea desde una posición casi inviable"],
        ["0", "sin colocación reconocible"],
      ]),
    },
    {
      key: "preparation_reading",
      criteria: [
        { id: "pala", key: true, dynamic: true, text: "pala lista antes de iniciar la aceleración, con armado corto" },
        { id: "orientacion", key: true, dynamic: false, text: "orientación de hombros adecuada a esa bola" },
        { id: "espera", key: false, dynamic: false, text: "espera activa y ajuste previo" },
        { id: "cara", key: false, dynamic: false, text: "cara de la pala preparada para el corte" },
      ],
      levels: L([
        ["10", "como 9 con armado continuo y a tiempo en toda la fase (amplio o compacto, si es funcional)"],
        ["9", "lista con margen y orientación adecuada a esa bola"],
        ["8", "lista antes de la aceleración; perfil algo incompleto o ajuste tardío de la cara"],
        ["7", "correcta pero justa de tiempo; un armado amplio solo cuenta si llega tarde o descoordina"],
        ["6", "prepara tarde o con la pala baja; acelera la preparación"],
        ["5", "preparación tardía; hombros sin orientar que obligan a compensar"],
        ["4", "preparación incompleta y apresurada"],
        ["3", "sin preparación reconocible de pala ni hombros"],
        ["1-2", "empieza a preparar con la bola ya en el impacto"],
        ["0", "golpe sin armado ni orientación"],
      ]),
    },
    {
      key: "kinetic_chain",
      criteria: [
        { id: "peso", key: true, dynamic: true, text: "el centro del cuerpo avanza hacia el objetivo durante el contacto" },
        { id: "secuencia", key: true, dynamic: true, text: "piernas, tronco, hombro, brazo y pala coordinados sin cortes" },
        { id: "rotacion", key: false, dynamic: true, text: "rotación de tronco corta y funcional" },
        { id: "brazo", key: false, dynamic: true, text: "sin aceleración aislada del codo o la muñeca respecto al tronco" },
        { id: "estabilidad", key: false, dynamic: false, text: "tronco y cabeza estables" },
      ],
      levels: L([
        ["10", "como 9 en la secuencia completa, con tronco estable"],
        ["9", "cadena integrada: el cuerpo avanza en el contacto; codo y muñeca sin aceleración aislada; brazo libre estabiliza"],
        ["8", "tronco y brazo coordinados con avance corporal; el codo se adelanta algo tarde"],
        ["7", "transferencia algo tardía con dependencia del brazo (el apoyo delantero tras el impacto no basta para juzgarla)"],
        ["6", "golpe sobre todo de brazo; el cuerpo participa poco o tarde"],
        ["5", "peso estático o atrás; segmentos a destiempo"],
        ["4", "cadena fragmentada: el cuerpo frena y el brazo hace casi todo"],
        ["3", "golpe aislado de brazo o muñeca, o cuerpo hacia atrás"],
        ["1-2", "movimiento descoordinado que resta energía"],
        ["0", "sin cadena reconocible"],
      ]),
    },
    {
      key: "impact_quality",
      criteria: [
        { id: "punto", key: true, dynamic: false, text: "contacto delante del cuerpo a altura favorable (valorado entre los fotogramas de antes y después)" },
        { id: "cara", key: true, dynamic: true, text: "cara de la pala igual en los fotogramas contiguos al contacto" },
        { id: "muneca", key: false, dynamic: true, text: "muñeca sin ceder en los fotogramas contiguos" },
        { id: "cabeza", key: false, dynamic: false, text: "cabeza orientada y estable hacia la zona de contacto" },
      ],
      levels: L([
        ["10", "como 9 con altura y distancia adecuadas a la bola y cabeza estable hacia el contacto"],
        ["9", "cara y muñeca sin cambio entre fotogramas contiguos; contacto delante"],
        ["8", "contacto delante y cara estable en los fotogramas más cercanos"],
        ["7", "contacto algo retrasado o cara poco estable; control medio"],
        ["6", "contacto a la altura del cuerpo o muñeca que cede"],
        ["5", "contacto atrasado o lejos del cuerpo; cara inestable"],
        ["4", "contacto muy forzado, detrás o muy bajo"],
        ["3", "contacto detrás del cuerpo o con la muñeca rota"],
        ["1-2", "contacto con el marco o sin control de la cara"],
        ["0", "sin contacto válido"],
      ]),
    },
    {
      key: "racket_path",
      criteria: [
        { id: "recorrido", key: true, dynamic: true, text: "recorrido de la pala de arriba abajo y hacia delante" },
        { id: "direccion", key: true, dynamic: true, text: "plano y cara constantes hacia el objetivo" },
        { id: "amplitud", key: false, dynamic: true, text: "amplitud proporcionada al tiempo y a la altura" },
      ],
      levels: L([
        ["10", "como 9 con la amplitud proporcionada al tiempo y a la altura"],
        ["9", "descenso con avance y penetración; plano y cara constantes hacia el objetivo"],
        ["8", "recorrido correcto; amplitud algo variable"],
        ["7", "recorrido corto o algo cruzado respecto al objetivo"],
        ["6", "corte excesivamente vertical sin penetración, u horizontal; acompañamiento mínimo"],
        ["5", "golpe seco sin recorrido o recorrido sin control"],
        ["4", "cambios de plano durante el golpe"],
        ["3", "recorrido contrario al objetivo o de abajo arriba"],
        ["1-2", "recorrido sin dirección reconocible"],
        ["0", "sin recorrido funcional"],
      ]),
    },
    {
      key: "finish_recovery",
      criteria: [
        { id: "equilibrio", key: true, dynamic: false, text: "equilibrio al terminar" },
        { id: "recuperacion", key: true, dynamic: true, text: "vuelta a la posición de espera con la pala alta (si se ve)" },
        { id: "continuidad", key: false, dynamic: true, text: "continuidad sin frenazos ni pasos de más" },
      ],
      levels: L([
        ["10", "como 9 y vuelta a la espera visible y fluida"],
        ["9", "equilibrio y pala alta enseguida"],
        ["8", "equilibrio; pala baja o recuperación lenta visible"],
        ["7", "recupera tarde, con pasos de más o con una zancada que frena la recolocación"],
        ["6", "ligero desequilibrio o pala baja"],
        ["5", "desequilibrio claro después del golpe"],
        ["4", "necesita varios apoyos para recuperarse"],
        ["3", "pierde el equilibrio o queda bloqueado"],
        ["1-2", "cae o se desplaza sin control"],
        ["0", "el movimiento se descompone"],
      ]),
    },
  ],
};

export function rubricFor(stroke: string): Rubric | null {
  return RUBRIC_VOLEA_CORTADA.strokes.includes(stroke) ? RUBRIC_VOLEA_CORTADA : null;
}

/** Texto compacto de la escala para el modelo (sin duplicar reglas generales que ya van en el prompt). */
export function rubricText(r: Rubric, side: "forehand" | "backhand"): string {
  const head = `ESCALA ${r.id} (${r.version}). Objetivo: ${r.objective} ${r.sideNotes[side]}\nREGLAS FUNCIONALES:\n- ${r.functionalRules.join("\n- ")}`;
  const secs = r.sections.map((s) => `## ${s.key}\nCriterios: ${s.criteria.map((c) => `${c.key ? "★" : ""}${c.id} (${c.text})`).join("; ")}\nNiveles: ${s.levels.map(([n, t]) => `${n}: ${t}`).join(" | ")}`);
  return [head, ...secs].join("\n\n");
}
