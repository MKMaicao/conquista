import { z } from "zod";
import { RoomColorIdSchema } from "./color.js";

export const MIN_SEATS = 1;
export const MAX_SEATS = 8;
export const MIN_PARTICIPANTS_TO_START = 2;

export const SeatNumberSchema = z.number().int().min(MIN_SEATS).max(MAX_SEATS);

export const LobbyPlayerRoleSchema = z.enum(["HOST", "PLAYER", "SPECTATOR"]);
export type LobbyPlayerRole = z.infer<typeof LobbyPlayerRoleSchema>;

export const LobbyPlayerConnectionStatusSchema = z.enum(["CONNECTED", "DISCONNECTED", "AFK"]);
export type LobbyPlayerConnectionStatus = z.infer<typeof LobbyPlayerConnectionStatusSchema>;

export const LobbyPlayerSchema = z
  .object({
    id: z.string().min(1),
    nickname: z.string().trim().min(1).max(24),
    avatarId: z.string().min(1),
    seat: SeatNumberSchema.nullable(),
    colorId: RoomColorIdSchema.nullable(),
    role: LobbyPlayerRoleSchema,
    status: LobbyPlayerConnectionStatusSchema,
    ready: z.boolean(),
  })
  .refine((player) => player.role !== "SPECTATOR" || player.seat === null, {
    message: "Espectador não pode ocupar assento",
    path: ["seat"],
  })
  .refine((player) => player.role !== "SPECTATOR" || player.colorId === null, {
    message: "Espectador não pode ter cor",
    path: ["colorId"],
  });

export type LobbyPlayer = z.infer<typeof LobbyPlayerSchema>;
