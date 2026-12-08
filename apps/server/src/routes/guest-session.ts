import type { FastifyInstance } from "fastify";
import {
  CreateGuestSessionRequestSchema,
  type CreateGuestSessionResponse,
} from "@conquista/shared";
import { SESSION_COOKIE_MAX_AGE_SECONDS, SESSION_COOKIE_NAME } from "../session/cookie.js";
import { createGuestSession } from "../session/guest-session-service.js";
import type { SessionStore } from "../session/session-store.js";
import type { RateLimitRule } from "../app-config.js";

export interface GuestSessionRouteDeps {
  sessionStore: SessionStore;
  cookieSecure: boolean;
  rateLimit: RateLimitRule;
}

export function guestSessionRoutes(app: FastifyInstance, deps: GuestSessionRouteDeps): void {
  app.post(
    "/v1/guest-session",
    { config: { rateLimit: { max: deps.rateLimit.max, timeWindow: deps.rateLimit.timeWindowMs } } },
    async (request, reply) => {
      const body = CreateGuestSessionRequestSchema.parse(request.body);
      const { token, session } = await createGuestSession(deps.sessionStore, body);

      reply.setCookie(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        signed: true,
        sameSite: "lax",
        secure: deps.cookieSecure,
        path: "/",
        maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
      });

      const response: CreateGuestSessionResponse = {
        playerId: session.playerId,
        nickname: session.nickname,
        avatarId: session.avatarId,
      };
      return response;
    },
  );
}
