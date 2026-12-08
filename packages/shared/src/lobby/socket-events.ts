import { z } from "zod";
import {
  ChangeColorActionSchema,
  ChangeMapActionSchema,
  ChangeReadyActionSchema,
  ChangeSeatActionSchema,
  ChangeSettingsActionSchema,
  StartMatchActionSchema,
} from "./actions.js";
import { RoomColorIdSchema } from "./color.js";
import { LobbyErrorSchema } from "./errors.js";
import {
  LobbyPlayerConnectionStatusSchema,
  LobbyPlayerSchema,
  SeatNumberSchema,
} from "./player.js";
import { LobbyStateSchema } from "./room.js";
import { RoomSettingsSchema } from "./settings.js";

export const LOBBY_SOCKET_EVENTS = {
  JOIN: "lobby:join",
  LEAVE: "lobby:leave",
  STATE: "lobby:state",
  PLAYER_JOINED: "lobby:player-joined",
  PLAYER_LEFT: "lobby:player-left",
  CONNECTION_CHANGED: "lobby:connection-changed",
  SEAT_CHANGED: "lobby:seat-changed",
  COLOR_CHANGED: "lobby:color-changed",
  READY_CHANGED: "lobby:ready-changed",
  SETTINGS_CHANGED: "lobby:settings-changed",
  MAP_CHANGED: "lobby:map-changed",
  START_REQUESTED: "lobby:start-requested",
  MATCH_STARTED: "lobby:match-started",
  ERROR: "lobby:error",
} as const;

export type LobbySocketEvent = (typeof LOBBY_SOCKET_EVENTS)[keyof typeof LOBBY_SOCKET_EVENTS];

// Cliente -> servidor

export const LobbyJoinPayloadSchema = z.object({
  roomId: z.string().min(1),
});
export type LobbyJoinPayload = z.infer<typeof LobbyJoinPayloadSchema>;

export const LobbySeatChangedRequestSchema = ChangeSeatActionSchema;
export const LobbyColorChangedRequestSchema = ChangeColorActionSchema;
export const LobbyReadyChangedRequestSchema = ChangeReadyActionSchema;
export const LobbySettingsChangedRequestSchema = ChangeSettingsActionSchema;
export const LobbyMapChangedRequestSchema = ChangeMapActionSchema;
export const LobbyStartRequestedRequestSchema = StartMatchActionSchema;

// Servidor -> cliente

export const LobbyStatePayloadSchema = z.object({
  state: LobbyStateSchema,
});
export type LobbyStatePayload = z.infer<typeof LobbyStatePayloadSchema>;

export const LobbyPlayerJoinedPayloadSchema = z.object({
  player: LobbyPlayerSchema,
  revision: z.number().int().nonnegative(),
});
export type LobbyPlayerJoinedPayload = z.infer<typeof LobbyPlayerJoinedPayloadSchema>;

export const LobbyPlayerLeftPayloadSchema = z.object({
  playerId: z.string().min(1),
  revision: z.number().int().nonnegative(),
});
export type LobbyPlayerLeftPayload = z.infer<typeof LobbyPlayerLeftPayloadSchema>;

export const LobbyConnectionChangedPayloadSchema = z.object({
  playerId: z.string().min(1),
  status: LobbyPlayerConnectionStatusSchema,
  revision: z.number().int().nonnegative(),
});
export type LobbyConnectionChangedPayload = z.infer<typeof LobbyConnectionChangedPayloadSchema>;

export const LobbySeatChangedBroadcastSchema = z.object({
  playerId: z.string().min(1),
  seat: SeatNumberSchema.nullable(),
  revision: z.number().int().nonnegative(),
});
export type LobbySeatChangedBroadcast = z.infer<typeof LobbySeatChangedBroadcastSchema>;

export const LobbyColorChangedBroadcastSchema = z.object({
  playerId: z.string().min(1),
  colorId: RoomColorIdSchema.nullable(),
  revision: z.number().int().nonnegative(),
});
export type LobbyColorChangedBroadcast = z.infer<typeof LobbyColorChangedBroadcastSchema>;

export const LobbyReadyChangedBroadcastSchema = z.object({
  playerId: z.string().min(1),
  ready: z.boolean(),
  revision: z.number().int().nonnegative(),
});
export type LobbyReadyChangedBroadcast = z.infer<typeof LobbyReadyChangedBroadcastSchema>;

export const LobbySettingsChangedBroadcastSchema = z.object({
  settings: RoomSettingsSchema,
  revision: z.number().int().nonnegative(),
});
export type LobbySettingsChangedBroadcast = z.infer<typeof LobbySettingsChangedBroadcastSchema>;

export const LobbyMapChangedBroadcastSchema = z.object({
  selectedMapId: z.string().min(1),
  revision: z.number().int().nonnegative(),
});
export type LobbyMapChangedBroadcast = z.infer<typeof LobbyMapChangedBroadcastSchema>;

export const LobbyMatchStartedPayloadSchema = z.object({
  roomId: z.string().min(1),
  matchId: z.string().min(1).nullable(),
  revision: z.number().int().nonnegative(),
});
export type LobbyMatchStartedPayload = z.infer<typeof LobbyMatchStartedPayloadSchema>;

export const LobbyErrorPayloadSchema = LobbyErrorSchema;
export type LobbyErrorPayload = z.infer<typeof LobbyErrorPayloadSchema>;
