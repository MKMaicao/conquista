import { z } from "zod";

export const LOBBY_ERROR_CODES = [
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "SEAT_TAKEN",
  "SEAT_CLOSED",
  "COLOR_TAKEN",
  "STALE_REVISION",
  "DUPLICATE_ACTION",
  "NOT_HOST",
  "NOT_ENOUGH_PARTICIPANTS",
  "PARTICIPANTS_NOT_READY",
  "GAME_ALREADY_STARTED",
  "INVALID_PAYLOAD",
  "UNAUTHORIZED",
  "RATE_LIMITED",
] as const;

export const LobbyErrorCodeSchema = z.enum(LOBBY_ERROR_CODES);
export type LobbyErrorCode = z.infer<typeof LobbyErrorCodeSchema>;

export const LobbyErrorSchema = z.object({
  actionId: z.string().uuid().optional(),
  code: LobbyErrorCodeSchema,
  message: z.string().min(1),
});
export type LobbyError = z.infer<typeof LobbyErrorSchema>;
