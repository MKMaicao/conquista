import type { FastifyInstance } from "fastify";
import {
  CreateRoomRequestSchema,
  GetRoomParamsSchema,
  InviteLinkParamsSchema,
  JoinRoomParamsSchema,
  JoinRoomRequestSchema,
  type CreateRoomResponse,
  type GetRoomResponse,
  type InviteLinkResponse,
  type JoinRoomResponse,
} from "@conquista/shared";
import type { RateLimitRule } from "../app-config.js";
import { DomainError } from "../rooms/errors.js";
import type { RoomService } from "../rooms/room-service.js";
import { createRequireGuestSession, type AuthenticatedGuest } from "../session/auth.js";
import type { SessionStore } from "../session/session-store.js";

export interface RoomRouteDeps {
  sessionStore: SessionStore;
  roomService: RoomService;
  webAppUrl: string;
  rateLimit: {
    createRoom: RateLimitRule;
    joinRoom: RateLimitRule;
  };
}

function requireSession(guestSession: AuthenticatedGuest | undefined): AuthenticatedGuest {
  if (!guestSession) {
    throw new DomainError("UNAUTHORIZED", "Sessão de convidado ausente");
  }
  return guestSession;
}

export function roomRoutes(app: FastifyInstance, deps: RoomRouteDeps): void {
  const requireGuestSession = createRequireGuestSession(deps.sessionStore);

  app.post(
    "/v1/rooms",
    {
      preHandler: requireGuestSession,
      config: {
        rateLimit: {
          max: deps.rateLimit.createRoom.max,
          timeWindow: deps.rateLimit.createRoom.timeWindowMs,
        },
      },
    },
    async (request) => {
      const guest = requireSession(request.guestSession);
      const body = CreateRoomRequestSchema.parse(request.body);
      const room = await deps.roomService.createRoom(guest, body);
      const response: CreateRoomResponse = { room };
      return response;
    },
  );

  app.post(
    "/v1/rooms/:code/join",
    {
      preHandler: requireGuestSession,
      config: {
        rateLimit: {
          max: deps.rateLimit.joinRoom.max,
          timeWindow: deps.rateLimit.joinRoom.timeWindowMs,
        },
      },
    },
    async (request) => {
      const guest = requireSession(request.guestSession);
      const params = JoinRoomParamsSchema.parse(request.params);
      const body = JoinRoomRequestSchema.parse(request.body ?? {});
      const room = await deps.roomService.joinRoom(guest, params.code, body.asSpectator);
      const response: JoinRoomResponse = { room };
      return response;
    },
  );

  app.get("/v1/rooms/:roomId", { preHandler: requireGuestSession }, async (request) => {
    const guest = requireSession(request.guestSession);
    const params = GetRoomParamsSchema.parse(request.params);
    const room = await deps.roomService.getRoom(params.roomId);
    deps.roomService.requireMember(room, guest.playerId);
    const response: GetRoomResponse = { room };
    return response;
  });

  app.post(
    "/v1/rooms/:roomId/invite-link",
    { preHandler: requireGuestSession },
    async (request) => {
      const guest = requireSession(request.guestSession);
      const params = InviteLinkParamsSchema.parse(request.params);
      deps.roomService.requireMember(await deps.roomService.getRoom(params.roomId), guest.playerId);
      const inviteUrl = await deps.roomService.buildInviteLink(params.roomId, deps.webAppUrl);
      const response: InviteLinkResponse = { inviteUrl };
      return response;
    },
  );
}
