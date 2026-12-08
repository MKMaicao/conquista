import { describe, expect, it } from "vitest";
import {
  LOBBY_SOCKET_EVENTS,
  LobbySeatChangedBroadcastSchema,
  LobbyStatePayloadSchema,
} from "./socket-events.js";
import { mockLobbyState } from "./mocks.js";

describe("eventos Socket.IO do lobby", () => {
  it("expõe os nomes de evento esperados pelo plano faseado", () => {
    expect(LOBBY_SOCKET_EVENTS.LEAVE).toBe("lobby:leave");
    expect(LOBBY_SOCKET_EVENTS.SEAT_CHANGED).toBe("lobby:seat-changed");
    expect(LOBBY_SOCKET_EVENTS.MATCH_STARTED).toBe("lobby:match-started");
    expect(LOBBY_SOCKET_EVENTS.ERROR).toBe("lobby:error");
  });

  it("valida o payload de lobby:state com o mock oficial", () => {
    expect(() => LobbyStatePayloadSchema.parse({ state: mockLobbyState })).not.toThrow();
  });

  it("valida o broadcast de lobby:seat-changed", () => {
    const payload = { playerId: "player-2", seat: 4, revision: 5 };
    expect(() => LobbySeatChangedBroadcastSchema.parse(payload)).not.toThrow();
  });
});
