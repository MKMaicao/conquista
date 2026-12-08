import { describe, expect, it } from "vitest";
import { mockLobbyState } from "./mocks.js";
import { LobbyStateSchema } from "./room.js";

describe("LobbyStateSchema", () => {
  it("aceita o mock oficial do lobby", () => {
    expect(() => LobbyStateSchema.parse(mockLobbyState)).not.toThrow();
  });

  it("rejeita hostPlayerId que não corresponde a nenhum jogador", () => {
    const invalid = { ...mockLobbyState, hostPlayerId: "player-inexistente" };
    expect(() => LobbyStateSchema.parse(invalid)).toThrow();
  });

  it("rejeita dois jogadores no mesmo assento", () => {
    const invalid = {
      ...mockLobbyState,
      players: mockLobbyState.players.map((player, index) =>
        index === 1 ? { ...player, seat: 1 } : player,
      ),
    };
    expect(() => LobbyStateSchema.parse(invalid)).toThrow();
  });

  it("rejeita duas cores iguais entre jogadores", () => {
    const invalid = {
      ...mockLobbyState,
      players: mockLobbyState.players.map((player, index) =>
        index === 1 ? { ...player, colorId: "cyan" } : player,
      ),
    };
    expect(() => LobbyStateSchema.parse(invalid)).toThrow();
  });

  it("rejeita jogador ocupando assento fechado", () => {
    const invalid = {
      ...mockLobbyState,
      players: mockLobbyState.players.map((player, index) =>
        index === 1 ? { ...player, seat: 8 } : player,
      ),
    };
    expect(() => LobbyStateSchema.parse(invalid)).toThrow();
  });

  it("rejeita código de sala fora do formato", () => {
    const invalid = { ...mockLobbyState, roomCode: "abc12" };
    expect(() => LobbyStateSchema.parse(invalid)).toThrow();
  });
});
