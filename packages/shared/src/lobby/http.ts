import { z } from "zod";
import { RoomVisibilitySchema, LobbyStateSchema } from "./room.js";
import { RoomSettingsPatchSchema } from "./settings.js";

export const CreateGuestSessionRequestSchema = z.object({
  nickname: z.string().trim().min(1).max(24),
  avatarId: z.string().min(1),
});
export type CreateGuestSessionRequest = z.infer<typeof CreateGuestSessionRequestSchema>;

export const CreateGuestSessionResponseSchema = z.object({
  playerId: z.string().min(1),
  nickname: z.string().min(1),
  avatarId: z.string().min(1),
});
export type CreateGuestSessionResponse = z.infer<typeof CreateGuestSessionResponseSchema>;

export const CreateRoomRequestSchema = z.object({
  visibility: RoomVisibilitySchema,
  selectedMapId: z.string().min(1),
  settings: RoomSettingsPatchSchema.optional(),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const CreateRoomResponseSchema = z.object({
  room: LobbyStateSchema,
});
export type CreateRoomResponse = z.infer<typeof CreateRoomResponseSchema>;

export const JoinRoomParamsSchema = z.object({
  code: z.string().min(1),
});
export type JoinRoomParams = z.infer<typeof JoinRoomParamsSchema>;

export const JoinRoomRequestSchema = z.object({
  asSpectator: z.boolean().optional().default(false),
});
export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

export const JoinRoomResponseSchema = z.object({
  room: LobbyStateSchema,
});
export type JoinRoomResponse = z.infer<typeof JoinRoomResponseSchema>;

export const GetRoomParamsSchema = z.object({
  roomId: z.string().min(1),
});
export type GetRoomParams = z.infer<typeof GetRoomParamsSchema>;

export const GetRoomResponseSchema = z.object({
  room: LobbyStateSchema,
});
export type GetRoomResponse = z.infer<typeof GetRoomResponseSchema>;

export const InviteLinkParamsSchema = z.object({
  roomId: z.string().min(1),
});
export type InviteLinkParams = z.infer<typeof InviteLinkParamsSchema>;

export const InviteLinkResponseSchema = z.object({
  inviteUrl: z.string().url(),
});
export type InviteLinkResponse = z.infer<typeof InviteLinkResponseSchema>;

export const LOBBY_HTTP_ROUTES = {
  CREATE_GUEST_SESSION: { method: "POST", path: "/v1/guest-session" },
  CREATE_ROOM: { method: "POST", path: "/v1/rooms" },
  JOIN_ROOM: { method: "POST", path: "/v1/rooms/:code/join" },
  GET_ROOM: { method: "GET", path: "/v1/rooms/:roomId" },
  CREATE_INVITE_LINK: { method: "POST", path: "/v1/rooms/:roomId/invite-link" },
} as const;
