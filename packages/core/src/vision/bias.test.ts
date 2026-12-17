import { describe, expect, it } from "vitest";
import { scanBias } from "./bias";

describe("detector de sesgos de puntuación", () => {
  it("encuentra las instrucciones que bajan notas sin justificar", () => {
    const codes = scanBias("Ante la duda, puntúa más bajo. Evita otorgar puntuaciones altas. Reserva las notas superiores a 90 para casos excepcionales. Un profesional no debería superar un 85. Busca siempre errores.").map((h) => h.code);
    expect(codes).toEqual(expect.arrayContaining(["doubt_lower", "avoid_high", "reserve_top", "cap_pro", "always_errors"]));
  });

  it("no marca reglas neutrales", () => {
    expect(scanBias("Toda la escala está disponible: el máximo si se cumplen íntegramente los criterios con evidencia. La falta de visibilidad baja la confianza, no la nota.")).toEqual([]);
  });

  it("detecta la identidad del jugador en lo que se envía", () => {
    expect(scanBias("El jugador es José Antonio Jiménez, nº 27 del mundo.").map((h) => h.code)).toContain("identity");
  });
});

describe("sin falsos positivos", () => {
  it("«qué falta para una puntuación superior» no es un sesgo; «reduce la puntuación cuando falte información» sí", () => {
    expect(scanBias("deficiencies (ids de los errores que restan aquí), missing_for_higher (qué falta para una puntuación superior)")).toEqual([]);
    expect(scanBias("Reduce la puntuación cuando falte información.").map((h) => h.code)).toContain("lower_when_unsure");
  });
});

describe("principio del propietario", () => {
  it("«No regales puntuaciones» se detecta; el principio de neutralidad no", () => {
    expect(scanBias("Máxima exigencia. No regales puntuaciones.").map((h) => h.code)).toContain("no_gifts");
    expect(scanBias("Escala: el máximo solo para una ejecución de nivel profesional, sin defectos visibles.").map((h) => h.code)).toContain("reserve_top");
    expect(scanBias("No aumentes ni disminuyas artificialmente las puntuaciones. La incertidumbre o falta de visibilidad debe afectar a la confianza del análisis y no reducir artificialmente la puntuación. Si merece 30 puntos, debe recibirlos.")).toEqual([]);
  });
});
