import { describe, expect, it } from "vitest";
import { LobbyPlayerSchema } from "./player.js";

const basePlayer = {
  id: "player-1",
  nickname: "Jogador",
  avatarId: "avatar-01",
  seat: null,
  colorId: null,
  role: "PLAYER" as const,
  status: "CONNECTED" as const,
  ready: false,
};

describe("LobbyPlayerSchema", () => {
  it("aceita um jogador válido com assento e cor", () => {
    const player = { ...basePlayer, seat: 3, colorId: "blue" };
    expect(() => LobbyPlayerSchema.parse(player)).not.toThrow();
  });

  it("rejeita espectador com assento", () => {
    const player = { ...basePlayer, role: "SPECTATOR" as const, seat: 2 };
    expect(() => LobbyPlayerSchema.parse(player)).toThrow();
  });

  it("rejeita espectador com cor", () => {
    const player = { ...basePlayer, role: "SPECTATOR" as const, colorId: "red" };
    expect(() => LobbyPlayerSchema.parse(player)).toThrow();
  });

  it("rejeita assento fora do intervalo de 1 a 8", () => {
    const player = { ...basePlayer, seat: 9 };
    expect(() => LobbyPlayerSchema.parse(player)).toThrow();
  });

  it("rejeita apelido vazio", () => {
    const player = { ...basePlayer, nickname: "   " };
    expect(() => LobbyPlayerSchema.parse(player)).toThrow();
  });
});
