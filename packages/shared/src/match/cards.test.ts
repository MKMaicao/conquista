import { describe, expect, it } from "vitest";
import { CARD_SYMBOLS, CardSchema, CardSymbolSchema } from "./cards.js";

describe("CardSchema (Fase 6 — seção 12, sem coringa)", () => {
  it("aceita uma carta com símbolo válido", () => {
    expect(() => CardSchema.parse({ id: "card-1", symbol: "INFANTRY" })).not.toThrow();
  });

  it("rejeita um símbolo fora da lista (não existe coringa)", () => {
    expect(() => CardSymbolSchema.parse("WILD")).toThrow();
  });

  it("expõe exatamente os três símbolos do baralho clássico", () => {
    expect(CARD_SYMBOLS).toEqual(["INFANTRY", "CAVALRY", "ARTILLERY"]);
  });
});
