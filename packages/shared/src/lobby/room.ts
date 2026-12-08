import { z } from "zod";
import { LobbyPlayerSchema, MAX_SEATS, SeatNumberSchema } from "./player.js";
import { RoomCodeSchema } from "./room-code.js";
import { RoomSettingsSchema } from "./settings.js";

export const RoomVisibilitySchema = z.enum(["PUBLIC", "PRIVATE"]);
export type RoomVisibility = z.infer<typeof RoomVisibilitySchema>;

/** Sem limite fechado de espectadores na V1; usado só para rejeitar payloads absurdos. */
export const MAX_LOBBY_PARTICIPANTS = 64;

export const LobbyStateSchema = z
  .object({
    roomId: z.string().min(1),
    roomCode: RoomCodeSchema,
    revision: z.number().int().nonnegative(),
    hostPlayerId: z.string().min(1),
    visibility: RoomVisibilitySchema,
    players: z.array(LobbyPlayerSchema).max(MAX_LOBBY_PARTICIPANTS),
    closedSeats: z.array(SeatNumberSchema),
    selectedMapId: z.string().min(1),
    settings: RoomSettingsSchema,
  })
  .superRefine((room, ctx) => {
    if (!room.players.some((player) => player.id === room.hostPlayerId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "hostPlayerId precisa corresponder a um jogador da sala",
        path: ["hostPlayerId"],
      });
    }

    const occupiedSeats = room.players
      .map((player) => player.seat)
      .filter((seat): seat is number => seat !== null);
    if (new Set(occupiedSeats).size !== occupiedSeats.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Dois jogadores não podem ocupar o mesmo assento",
        path: ["players"],
      });
    }

    const closedSet = new Set(room.closedSeats);
    if (occupiedSeats.some((seat) => closedSet.has(seat))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Um jogador não pode ocupar um assento fechado",
        path: ["players"],
      });
    }

    const assignedColors = room.players
      .map((player) => player.colorId)
      .filter((colorId): colorId is NonNullable<typeof colorId> => colorId !== null);
    if (new Set(assignedColors).size !== assignedColors.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Dois jogadores não podem usar a mesma cor",
        path: ["players"],
      });
    }

    const seatedParticipants = room.players.filter(
      (player) => player.role === "PLAYER" || player.role === "HOST",
    );
    if (seatedParticipants.length > MAX_SEATS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `A sala aceita no máximo ${MAX_SEATS} participantes com assento`,
        path: ["players"],
      });
    }
  });

export type LobbyState = z.infer<typeof LobbyStateSchema>;
