import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AttackActionSchema,
  ConfirmInitialDistributionActionSchema,
  PlaceInitialTroopsActionSchema,
  PostConquestMoveActionSchema,
  RedeployActionSchema,
  TradeCardsActionSchema,
} from "./actions.js";

describe("contratos de ação da partida", () => {
  it("valida PlaceInitialTroopsAction", () => {
    const payload = {
      actionId: randomUUID(),
      expectedRevision: 3,
      territoryId: "BRA",
      troopCount: 2,
    };
    expect(() => PlaceInitialTroopsActionSchema.parse(payload)).not.toThrow();
  });

  it("rejeita troopCount zero ou negativo", () => {
    const base = { actionId: randomUUID(), expectedRevision: 0, territoryId: "BRA" };
    expect(() => PlaceInitialTroopsActionSchema.parse({ ...base, troopCount: 0 })).toThrow();
    expect(() => PlaceInitialTroopsActionSchema.parse({ ...base, troopCount: -1 })).toThrow();
  });

  it("valida ConfirmInitialDistributionAction (sem campos extras exigidos)", () => {
    const payload = { actionId: randomUUID(), expectedRevision: 5 };
    expect(() => ConfirmInitialDistributionActionSchema.parse(payload)).not.toThrow();
  });

  it("valida AttackAction (só origem e alvo — a quantidade de dados nunca vem do cliente)", () => {
    const base = {
      actionId: randomUUID(),
      expectedRevision: 0,
      originTerritoryId: "BRA",
      targetTerritoryId: "WAF",
    };
    expect(() => AttackActionSchema.parse(base)).not.toThrow();
  });

  it("ignora com segurança um attackerDiceCount enviado por um cliente antigo (Iteração 5.5)", () => {
    const base = {
      actionId: randomUUID(),
      expectedRevision: 0,
      originTerritoryId: "BRA",
      targetTerritoryId: "WAF",
    };
    // Um payload de um cliente que ainda tentasse escolher a quantidade de dados não deve ser
    // rejeitado nem influenciar o resultado — o campo desconhecido é descartado pelo Zod, e o
    // valor de saída não carrega attackerDiceCount de jeito nenhum.
    const parsed = AttackActionSchema.parse({ ...base, attackerDiceCount: 3 });
    expect(parsed).not.toHaveProperty("attackerDiceCount");
    expect(parsed).toEqual(base);
  });

  it("valida PostConquestMoveAction (troopCount positivo)", () => {
    const base = { actionId: randomUUID(), expectedRevision: 0 };
    expect(() => PostConquestMoveActionSchema.parse({ ...base, troopCount: 1 })).not.toThrow();
    expect(() => PostConquestMoveActionSchema.parse({ ...base, troopCount: 0 })).toThrow();
  });

  it("valida RedeployAction", () => {
    const payload = {
      actionId: randomUUID(),
      expectedRevision: 0,
      originTerritoryId: "BRA",
      destinationTerritoryId: "ARG",
      troopCount: 3,
    };
    expect(() => RedeployActionSchema.parse(payload)).not.toThrow();
  });

  it("valida TradeCardsAction com exatamente 3 cardIds", () => {
    const payload = {
      actionId: randomUUID(),
      expectedRevision: 0,
      cardIds: ["card-1", "card-2", "card-3"],
    };
    expect(() => TradeCardsActionSchema.parse(payload)).not.toThrow();
  });

  it("rejeita TradeCardsAction com quantidade diferente de 3 cardIds", () => {
    const base = { actionId: randomUUID(), expectedRevision: 0 };
    expect(() => TradeCardsActionSchema.parse({ ...base, cardIds: ["a", "b"] })).toThrow();
    expect(() =>
      TradeCardsActionSchema.parse({ ...base, cardIds: ["a", "b", "c", "d"] }),
    ).toThrow();
    expect(() => TradeCardsActionSchema.parse({ ...base, cardIds: [] })).toThrow();
  });
});
