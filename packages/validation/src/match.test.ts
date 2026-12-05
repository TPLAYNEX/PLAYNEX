import { describe, expect, it } from "vitest";
import { matchOptionsSchema, parseSetsForm } from "./match";

describe("formulario de resultado", () => {
  it("lee los sets y omite el tercero vacío", () => {
    expect(parseSetsForm({ s1a: "6", s1b: "3", s2a: "6", s2b: "4", s3a: "", s3b: "" })).toEqual([
      [6, 3],
      [6, 4],
    ]);
  });
  it("rechaza marcadores incompletos o imposibles", () => {
    expect(parseSetsForm({ s1a: "6", s1b: "" })).toBeNull();
    expect(parseSetsForm({ s1a: "6", s1b: "5" })).toBeNull();
    expect(parseSetsForm({})).toBeNull();
  });
});

describe("opciones del partido", () => {
  it("exige un rango ordenado en pasos de 0,25", () => {
    expect(matchOptionsSchema.safeParse({ levelMin: "2.5", levelMax: "3.5", competitive: "on" }).success).toBe(true);
    expect(matchOptionsSchema.safeParse({ levelMin: "4", levelMax: "3" }).success).toBe(false);
    expect(matchOptionsSchema.safeParse({ levelMin: "2.3", levelMax: "3" }).success).toBe(false);
  });
});
