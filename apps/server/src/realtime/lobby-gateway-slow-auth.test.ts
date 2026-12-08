import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { io as ioClient } from "socket.io-client";
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE_NAME } from "../session/cookie.js";
import {
  InMemorySessionStore,
  type GuestSession,
  type SessionStore,
} from "../session/session-store.js";
import { buildTestApp } from "../test-utils/build-test-app.js";

/**
 * SessionStore com latência artificial, simulando o round-trip real de um
 * SessionStore que consulta o Postgres (como o DrizzlePostgresSessionStore).
 */
class DelayedSessionStore implements SessionStore {
  private readonly inner = new InMemorySessionStore();
  constructor(private readonly delayMs: number) {}

  async create(token: string, session: GuestSession): Promise<void> {
    await this.inner.create(token, session);
  }

  async get(token: string): Promise<GuestSession | undefined> {
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    return this.inner.get(token);
  }
}

describe("lobby-gateway com autenticação lenta", () => {
  it("não perde lobby:join emitido antes da autenticação assíncrona terminar", async () => {
    const app: FastifyInstance = buildTestApp({ sessionStore: new DelayedSessionStore(150) });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const hostResponse = await app.inject({
      method: "POST",
      url: "/v1/guest-session",
      payload: { nickname: "Host", avatarId: "avatar-01" },
    });
    const hostCookie = hostResponse.cookies.find((c) => c.name === SESSION_COOKIE_NAME)!.value;
    const roomResponse = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      cookies: { [SESSION_COOKIE_NAME]: hostCookie },
      payload: { visibility: "PUBLIC", selectedMapId: "classic" },
    });
    const roomId = roomResponse.json().room.roomId as string;

    const socket = ioClient(baseUrl, {
      path: "/socket.io",
      extraHeaders: { Cookie: `${SESSION_COOKIE_NAME}=${hostCookie}` },
      transports: ["websocket"],
    });

    try {
      // Emite lobby:join assim que o socket conecta — a autenticação (DelayedSessionStore) ainda
      // está em andamento nesse instante. Antes da correção, os listeners do gateway só eram
      // registrados depois do await da autenticação, então esse join chegava sem handler e era
      // descartado silenciosamente pelo Socket.IO.
      const statePromise = new Promise<{ state: { roomId: string } }>((resolve) => {
        socket.on("lobby:state", resolve);
      });
      socket.emit("lobby:join", { roomId });

      const { state } = await statePromise;
      expect(state.roomId).toBe(roomId);
    } finally {
      socket.disconnect();
      await app.close();
    }
  }, 10_000);
});
