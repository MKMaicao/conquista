import { describe, expect, it } from "vitest";
import { postConquestAdvanceRange, POST_CONQUEST_MAX_ADVANCE, POST_CONQUEST_MIN_ADVANCE } from "./conquest.js";

describe("postConquestAdvanceRange (Iteração 5.7 — limite do avanço pós-conquista)", () => {
  it("usa sempre min=1 e teta em min(4, tropas - 1) — exemplos exigidos pelo usuário", () => {
    expect(postConquestAdvanceRange(2)).toEqual({ minTroops: 1, maxTroops: 1 });
    expect(postConquestAdvanceRange(3)).toEqual({ minTroops: 1, maxTroops: 2 });
    expect(postConquestAdvanceRange(4)).toEqual({ minTroops: 1, maxTroops: 3 });
    expect(postConquestAdvanceRange(5)).toEqual({ minTroops: 1, maxTroops: 4 });
    expect(postConquestAdvanceRange(10)).toEqual({ minTroops: 1, maxTroops: 4 });
    expect(postConquestAdvanceRange(100)).toEqual({ minTroops: 1, maxTroops: 4 });
  });

  it("as constantes nomeadas batem com o ruleset (1 e 4)", () => {
    expect(POST_CONQUEST_MIN_ADVANCE).toBe(1);
    expect(POST_CONQUEST_MAX_ADVANCE).toBe(4);
  });
});
