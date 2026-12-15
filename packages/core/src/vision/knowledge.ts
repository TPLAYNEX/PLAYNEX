/**
 * PuntoLab Vision · memoria de metodología.
 *
 * «¿Quieres aprender hoy?» responde SIN inteligencia artificial generativa: busca en la memoria
 * (artículos y guías de golpes) por palabras, sin tildes y con raíces sencillas, y devuelve lo que
 * hay escrito, junto con los datos del propio jugador cuando la pregunta los menciona.
 * Si no encuentra nada suficientemente parecido, lo dice (y la pregunta queda para completar la memoria).
 */

export type KnowledgeArticle = {
  slug: string;
  title: string;
  category: "general" | "improve" | "technique" | "faq";
  metric: string | null;
  stroke_category: "attack" | "defense" | "transition" | null;
  tags: string[];
  body: string;
};

export type SearchDoc = { id: string; kind: "article" | "stroke"; title: string; text: string; tags?: string[] };
export type SearchHit = { id: string; kind: SearchDoc["kind"]; title: string; score: number; snippet: string };

const STOP = new Set(
  "a al algo algun alguna como con cual cuales cuando de del desde donde el ella en entre era es esa ese eso esta este esto estoy hace hacer hago hay la las le les lo los mas me mi mis mucho muy no nos o para pero poco por porque puedo que quien se ser si sin sobre son su sus tambien te tengo ti tu tus un una uno unos y ya yo quiero quieres puede pueden deberia debo mejor mejorar".split(" "),
);

/** Minúsculas, sin tildes y sin signos. */
export function fold(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ");
}

/** Raíz muy simple para español: quita plurales y terminaciones frecuentes. */
function stem(w: string): string {
  let x = w;
  for (const suf of ["amiento", "imiento", "aciones", "acion", "mente", "ados", "adas", "idos", "idas", "ado", "ada", "ido", "ida", "es", "s"]) {
    if (x.length - suf.length >= 4 && x.endsWith(suf)) {
      x = x.slice(0, -suf.length);
      break;
    }
  }
  return x.replace(/[aeo]$/, (m) => (x.length > 4 ? "" : m));
}

export function tokens(s: string): string[] {
  return fold(s)
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

/** Puntúa cada documento: coincidencias en título y etiquetas pesan más que en el texto. */
export function searchKnowledge(query: string, docs: SearchDoc[], limit = 3): SearchHit[] {
  const q = [...new Set(tokens(query))];
  if (!q.length) return [];
  const hits: SearchHit[] = [];
  for (const d of docs) {
    const title = new Set(tokens(d.title));
    const tags = new Set(tokens((d.tags ?? []).join(" ")));
    const body = tokens(d.text);
    const bodySet = new Set(body);
    let score = 0;
    let matched = 0;
    for (const w of q) {
      let m = 0;
      if (title.has(w)) m += 3;
      if (tags.has(w)) m += 2;
      if (bodySet.has(w)) m += 1 + Math.min(2, body.filter((b) => b === w).length / 4);
      if (m > 0) matched++;
      score += m;
    }
    if (!matched) continue;
    // Premia que coincidan varias palabras de la pregunta, no una sola muy repetida
    score *= matched / q.length + 0.5;
    hits.push({ id: d.id, kind: d.kind, title: d.title, score: Math.round(score * 100) / 100, snippet: snippet(d.text, q) });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

function snippet(text: string, q: string[]): string {
  const paras = text.split(/\n+/).filter((p) => p.trim());
  let best = paras[0] ?? "";
  let bestN = -1;
  for (const p of paras) {
    const t = new Set(tokens(p));
    const n = q.filter((w) => t.has(w)).length;
    if (n > bestN) {
      best = p;
      bestN = n;
    }
  }
  return best.length > 320 ? `${best.slice(0, 317)}…` : best;
}

/** Puntuación mínima para dar una respuesta por buena. */
export const MIN_ANSWER_SCORE = 3;

/** Artículo que explica cómo mejorar un punto de la posición. */
export function improvementArticle(
  articles: KnowledgeArticle[],
  item: { metric?: string; topic?: string },
  category: "attack" | "defense" | "transition" | null,
): KnowledgeArticle | undefined {
  if (item.topic) {
    const a = articles.find((x) => x.slug === item.topic);
    if (a) return a;
  }
  if (!item.metric) return undefined;
  return (
    articles.find((x) => x.category === "improve" && x.metric === item.metric && x.stroke_category === category) ??
    articles.find((x) => x.category === "improve" && x.metric === item.metric)
  );
}
