import { describe, expect, it } from "vitest";
import { createGuestSession } from "./guest-session-service.js";
import { InMemorySessionStore } from "./session-store.js";

describe("createGuestSession", () => {
  it("gera um token opaco e armazena a sessão associada", async () => {
    const store = new InMemorySessionStore();

    const { token, session } = await createGuestSession(store, {
      nickname: "Comandante",
      avatarId: "avatar-01",
    });

    expect(token.length).toBeGreaterThan(20);
    expect(session.nickname).toBe("Comandante");
    await expect(store.get(token)).resolves.toEqual(session);
  });

  it("gera tokens e playerIds diferentes a cada chamada", async () => {
    const store = new InMemorySessionStore();

    const first = await createGuestSession(store, { nickname: "A", avatarId: "avatar-01" });
    const second = await createGuestSession(store, { nickname: "B", avatarId: "avatar-01" });

    expect(first.token).not.toBe(second.token);
    expect(first.session.playerId).not.toBe(second.session.playerId);
  });
});
