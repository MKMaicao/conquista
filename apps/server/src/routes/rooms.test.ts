import type { FastifyInstance } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import { SESSION_COOKIE_NAME } from "../session/cookie.js";
import { buildTestApp } from "../test-utils/build-test-app.js";

async function createGuest(
  app: FastifyInstance,
  nickname: string,
): Promise<{ cookie: string; playerId: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/guest-session",
    payload: { nickname, avatarId: "avatar-01" },
  });
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) {
    throw new Error("guest-session não retornou cookie de sessão");
  }
  return { cookie: cookie.value, playerId: response.json().playerId as string };
}

function withCookie(cookie: string): Record<string, string> {
  return { [SESSION_COOKIE_NAME]: cookie };
}

describe("rotas de sala", () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildTestApp();
  });

  it("rejeita criar sala sem sessão de convidado", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      payload: { visibility: "PUBLIC", selectedMapId: "classic" },
    });
    expect(response.statusCode).toBe(401);
  });

  it("cria uma sala com o host no assento 1", async () => {
    const host = await createGuest(app, "Host");

    const response = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      cookies: withCookie(host.cookie),
      payload: { visibility: "PUBLIC", selectedMapId: "classic" },
    });

    expect(response.statusCode).toBe(200);
    const { room } = response.json();
    expect(room.hostPlayerId).toBe(host.playerId);
    expect(room.players).toHaveLength(1);
    expect(room.players[0].seat).toBe(1);
    expect(room.players[0].role).toBe("HOST");
    expect(room.roomCode).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(room.revision).toBe(0);
  });

  it("rejeita mapa não suportado", async () => {
    const host = await createGuest(app, "Host");

    const response = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      cookies: withCookie(host.cookie),
      payload: { visibility: "PUBLIC", selectedMapId: "mapa-inexistente" },
    });

    expect(response.statusCode).toBe(400);
  });

  it("permite um segundo jogador entrar por código e ocupar o próximo assento livre", async () => {
    const host = await createGuest(app, "Host");
    const createResponse = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      cookies: withCookie(host.cookie),
      payload: { visibility: "PUBLIC", selectedMapId: "classic" },
    });
    const { room } = createResponse.json();

    const guest = await createGuest(app, "Jogador 2");
    const joinResponse = await app.inject({
      method: "POST",
      url: `/v1/rooms/${room.roomCode}/join`,
      cookies: withCookie(guest.cookie),
      payload: {},
    });

    expect(joinResponse.statusCode).toBe(200);
    const joined = joinResponse.json().room;
    expect(joined.players).toHaveLength(2);
    expect(joined.revision).toBe(1);
    const newPlayer = joined.players.find((p: { id: string }) => p.id === guest.playerId);
    expect(newPlayer.seat).toBe(2);
    expect(newPlayer.role).toBe("PLAYER");
  });

  it("recusa o nono participante mas aceita como espectador", async () => {
    const host = await createGuest(app, "Host");
    const createResponse = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      cookies: withCookie(host.cookie),
      payload: { visibility: "PUBLIC", selectedMapId: "classic" },
    });
    const roomCode = createResponse.json().room.roomCode as string;

    for (let i = 2; i <= 8; i += 1) {
      const guest = await createGuest(app, `Jogador ${i}`);
      const joinResponse = await app.inject({
        method: "POST",
        url: `/v1/rooms/${roomCode}/join`,
        cookies: withCookie(guest.cookie),
        payload: {},
      });
      expect(joinResponse.statusCode).toBe(200);
    }

    const ninthGuest = await createGuest(app, "Jogador 9");
    const rejectedResponse = await app.inject({
      method: "POST",
      url: `/v1/rooms/${roomCode}/join`,
      cookies: withCookie(ninthGuest.cookie),
      payload: {},
    });
    expect(rejectedResponse.statusCode).toBe(409);

    const spectatorResponse = await app.inject({
      method: "POST",
      url: `/v1/rooms/${roomCode}/join`,
      cookies: withCookie(ninthGuest.cookie),
      payload: { asSpectator: true },
    });
    expect(spectatorResponse.statusCode).toBe(200);
    const spectatorRoom = spectatorResponse.json().room;
    const spectator = spectatorRoom.players.find(
      (p: { id: string }) => p.id === ninthGuest.playerId,
    );
    expect(spectator.role).toBe("SPECTATOR");
    expect(spectator.seat).toBeNull();
  });

  it("retorna 404 ao entrar em um código de sala inexistente", async () => {
    const guest = await createGuest(app, "Jogador");
    const response = await app.inject({
      method: "POST",
      url: "/v1/rooms/ZZZZZZ/join",
      cookies: withCookie(guest.cookie),
      payload: {},
    });
    expect(response.statusCode).toBe(404);
  });

  it("busca a sala por roomId e gera o link de convite", async () => {
    const host = await createGuest(app, "Host");
    const createResponse = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      cookies: withCookie(host.cookie),
      payload: { visibility: "PRIVATE", selectedMapId: "classic" },
    });
    const room = createResponse.json().room;

    const getResponse = await app.inject({
      method: "GET",
      url: `/v1/rooms/${room.roomId}`,
      cookies: withCookie(host.cookie),
    });
    expect(getResponse.statusCode).toBe(200);
    expect(getResponse.json().room.roomId).toBe(room.roomId);

    const inviteResponse = await app.inject({
      method: "POST",
      url: `/v1/rooms/${room.roomId}/invite-link`,
      cookies: withCookie(host.cookie),
    });
    expect(inviteResponse.statusCode).toBe(200);
    expect(inviteResponse.json().inviteUrl).toContain(room.roomCode);
  });

  it("não deixa quem está fora da sala ler o estado nem o link de convite", async () => {
    const host = await createGuest(app, "Host");
    const outsider = await createGuest(app, "Curioso");
    const room = (
      await app.inject({
        method: "POST",
        url: "/v1/rooms",
        cookies: withCookie(host.cookie),
        payload: { visibility: "PRIVATE", selectedMapId: "classic" },
      })
    ).json().room;

    const getResponse = await app.inject({
      method: "GET",
      url: `/v1/rooms/${room.roomId}`,
      cookies: withCookie(outsider.cookie),
    });
    expect(getResponse.statusCode).toBe(401);

    const inviteResponse = await app.inject({
      method: "POST",
      url: `/v1/rooms/${room.roomId}/invite-link`,
      cookies: withCookie(outsider.cookie),
    });
    expect(inviteResponse.statusCode).toBe(401);
    expect(inviteResponse.body).not.toContain(room.roomCode);
  });

  it("recusa corpo de requisição grande demais", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/guest-session",
      payload: { nickname: "x".repeat(20_000), avatarId: "avatar-01" },
    });
    expect(response.statusCode).toBe(413);
  });
});
