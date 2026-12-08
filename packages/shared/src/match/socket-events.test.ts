import { describe, expect, it } from "vitest";
import { mockMatchState } from "./mocks.js";
import {
  CardGrantedBroadcastSchema,
  CardsTradedBroadcastSchema,
  MATCH_SOCKET_EVENTS,
  MatchStatePayloadSchema,
  TroopsPlacedBroadcastSchema,
} from "./socket-events.js";

describe("eventos Socket.IO da partida", () => {
  it("expõe os nomes de evento esperados", () => {
    expect(MATCH_SOCKET_EVENTS.JOIN).toBe("match:join");
    expect(MATCH_SOCKET_EVENTS.STATE).toBe("match:state");
    expect(MATCH_SOCKET_EVENTS.DISTRIBUTION_COMPLETED).toBe("match:distribution-completed");
    expect(MATCH_SOCKET_EVENTS.ERROR).toBe("match:error");
  });

  it("valida o payload de match:state com o mock oficial", () => {
    expect(() => MatchStatePayloadSchema.parse({ state: mockMatchState })).not.toThrow();
  });

  it("valida o broadcast de match:troops-placed", () => {
    const payload = {
      territoryId: "BRA",
      ownerId: "player-3",
      troopCount: 5,
      playerTroopsToPlace: 3,
      revision: 4,
    };
    expect(() => TroopsPlacedBroadcastSchema.parse(payload)).not.toThrow();
  });

  it("expõe os nomes de evento de cartas (Fase 6)", () => {
    expect(MATCH_SOCKET_EVENTS.TRADE_CARDS).toBe("match:trade-cards");
    expect(MATCH_SOCKET_EVENTS.CARDS_TRADED).toBe("match:cards-traded");
    expect(MATCH_SOCKET_EVENTS.CARD_GRANTED).toBe("match:card-granted");
  });

  it("valida o broadcast de match:cards-traded (nunca carrega símbolos)", () => {
    const payload = { playerId: "player-1", tradeValue: 4, tradeIndex: 1, revision: 5 };
    const parsed = CardsTradedBroadcastSchema.parse(payload);
    expect(parsed).not.toHaveProperty("cardIds");
    expect(parsed).not.toHaveProperty("symbols");
  });

  it("valida o broadcast de match:card-granted (nunca carrega o símbolo)", () => {
    const payload = { playerId: "player-1", revision: 6 };
    const parsed = CardGrantedBroadcastSchema.parse(payload);
    expect(parsed).not.toHaveProperty("symbol");
  });
});
