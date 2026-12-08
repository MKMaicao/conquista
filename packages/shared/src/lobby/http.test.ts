import { describe, expect, it } from "vitest";
import {
  CreateGuestSessionRequestSchema,
  CreateRoomRequestSchema,
  CreateRoomResponseSchema,
  InviteLinkResponseSchema,
} from "./http.js";
import { mockLobbyState } from "./mocks.js";

describe("contratos HTTP do lobby", () => {
  it("valida a criação de sessão de convidado", () => {
    const request = { nickname: "Comandante", avatarId: "avatar-01" };
    expect(() => CreateGuestSessionRequestSchema.parse(request)).not.toThrow();
  });

  it("valida a criação de sala com configurações parciais", () => {
    const request = {
      visibility: "PUBLIC",
      selectedMapId: "classic",
      settings: { antarcticaEnabled: true },
    };
    expect(() => CreateRoomRequestSchema.parse(request)).not.toThrow();
  });

  it("valida a resposta de criação de sala com o mock oficial", () => {
    expect(() => CreateRoomResponseSchema.parse({ room: mockLobbyState })).not.toThrow();
  });

  it("rejeita link de convite que não é uma URL", () => {
    expect(() => InviteLinkResponseSchema.parse({ inviteUrl: "nao-e-url" })).toThrow();
  });
});
