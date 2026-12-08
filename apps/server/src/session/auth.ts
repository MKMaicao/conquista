import type { FastifyReply, FastifyRequest } from "fastify";
import { DomainError } from "../rooms/errors.js";
import { SESSION_COOKIE_NAME, isSessionExpired } from "./cookie.js";
import type { SessionStore } from "./session-store.js";

export interface AuthenticatedGuest {
  token: string;
  playerId: string;
  nickname: string;
  avatarId: string;
}

declare module "fastify" {
  interface FastifyRequest {
    guestSession?: AuthenticatedGuest;
  }
}

export function createRequireGuestSession(sessionStore: SessionStore) {
  return async function requireGuestSession(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const rawCookie = request.cookies[SESSION_COOKIE_NAME];
    if (!rawCookie) {
      throw new DomainError("UNAUTHORIZED", "Sessão de convidado ausente");
    }

    const unsigned = request.unsignCookie(rawCookie);
    if (!unsigned.valid || !unsigned.value) {
      throw new DomainError("UNAUTHORIZED", "Sessão de convidado inválida");
    }

    const session = await sessionStore.get(unsigned.value);
    if (!session || isSessionExpired(session.createdAt)) {
      throw new DomainError("UNAUTHORIZED", "Sessão de convidado expirada");
    }

    request.guestSession = { token: unsigned.value, ...session };
  };
}
