import { describe, expect, it } from "vitest";
import { evaluatedIndicatorsByArea, globalEvaluation } from "./global";
import { fold, improvementArticle, searchKnowledge, tokens, type KnowledgeArticle } from "./knowledge";

const docs = [
  { id: "a", kind: "article" as const, title: "Leer la pared", text: "En los golpes de pared deja distancia con el cristal.", tags: ["pared"] },
  { id: "b", kind: "stroke" as const, title: "Bandeja", text: "Pala alta detrás de la cabeza y brazo libre señalando la pelota." },
  { id: "c", kind: "article" as const, title: "Cómo mejorar la flexión de piernas (defensa)", text: "Baja con las piernas a las pelotas bajas.", tags: ["flexión de piernas"] },
];

describe("memoria", () => {
  it("normaliza sin tildes", () => {
    expect(fold("Víbora y Ñandú")).toBe("vibora y nandu");
    expect(tokens("¿Cómo hago las bandejas?")).toEqual(["bandej"]);
  });
  it("encuentra lo relevante aunque se escriba distinto", () => {
    expect(searchKnowledge("como hago una BANDEJA", docs)[0]!.id).toBe("b");
    expect(searchKnowledge("flexion de las piernas", docs)[0]!.id).toBe("c");
    expect(searchKnowledge("paredes", docs)[0]!.id).toBe("a");
  });
  it("no inventa: sin coincidencias no hay resultados", () => {
    expect(searchKnowledge("receta de paella", docs)).toHaveLength(0);
    expect(searchKnowledge("¿?", docs)).toHaveLength(0);
  });
  it("elige la explicación de cómo mejorar", () => {
    const arts: KnowledgeArticle[] = [
      { slug: "mejora-k-defense", title: "Def", category: "improve", metric: "k", stroke_category: "defense", tags: [], body: "" },
      { slug: "mejora-k-attack", title: "Atq", category: "improve", metric: "k", stroke_category: "attack", tags: [], body: "" },
      { slug: "giro", title: "Giro", category: "technique", metric: null, stroke_category: null, tags: [], body: "" },
    ];
    expect(improvementArticle(arts, { metric: "k" }, "attack")!.slug).toBe("mejora-k-attack");
    expect(improvementArticle(arts, { metric: "k" }, "transition")!.slug).toBe("mejora-k-defense");
    expect(improvementArticle(arts, { topic: "giro" }, null)!.slug).toBe("giro");
    expect(improvementArticle(arts, {}, null)).toBe(undefined);
  });
});

describe("evaluación global", () => {
  it("solo junta lo que se le pasa y separa por familias", () => {
    const g = globalEvaluation([
      { stroke: "remate_plano", overall: 8, confidence: 1, areas: [{ code: "tecnica", name: "Técnica", score: 8 }] },
      { stroke: "vibora", overall: 6, confidence: 1, areas: [{ code: "tecnica", name: "Técnica", score: 6 }] },
      { stroke: "derecha_plana", overall: 4, confidence: 0.5, areas: [{ code: "tecnica", name: "Técnica", score: null }] },
    ]);
    expect(g.count).toBe(3);
    expect(g.byCategory.attack.overall).toBe(7);
    expect(g.byCategory.attack.count).toBe(2);
    expect(g.byCategory.defense.overall).toBe(4);
    expect(g.byCategory.transition.overall).toBeNull();
    expect(g.overall).toBe(6.4); // (8 + 6 + 4·0,5) / 2,5
    expect(g.areas[0]!.score).toBe(7);
  });
  it("no muestra el área retirada «Desplazamientos»", () => {
    const g = globalEvaluation([
      { stroke: "vibora", overall: 6, confidence: 1, areas: [{ code: "tecnica", name: "Técnica", score: 6 }, { code: "desplazamientos", name: "Desplazamientos", score: 3 }] },
    ]);
    expect(g.areas.map((a) => a.code)).toEqual(["tecnica"]);
  });
  it("lista los indicadores evaluados por área y dónde se evaluaron", () => {
    const r = evaluatedIndicatorsByArea([
      { analysisId: "a1", stroke: "vibora", indicators: [
        { code: "chain", name: "Cadena cinética", area: "mecanica", score: 8 },
        { code: "knee_flex", name: "Flexión de piernas", area: "tecnica", score: null },
        { code: "mobility", name: "Movilidad", area: "desplazamientos", score: 5 },
      ] },
      { analysisId: "a2", stroke: "bandeja", indicators: [{ code: "chain", name: "Cadena cinética", area: "mecanica", score: 6 }] },
    ]);
    expect(r.mecanica!.length).toBe(1);
    expect(r.mecanica![0]!.score).toBe(7);
    expect(r.mecanica![0]!.analyses.length).toBe(2);
    expect("tecnica" in r).toBe(false);
    expect("desplazamientos" in r).toBe(false);
  });
  it("vacío", () => {
    expect(globalEvaluation([]).overall).toBeNull();
  });
});
