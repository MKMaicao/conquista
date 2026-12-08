import { z } from "zod";

export const MATCH_ERROR_CODES = [
  "MATCH_NOT_FOUND",
  "MATCH_ALREADY_EXISTS",
  "NOT_A_PARTICIPANT",
  "NOT_YOUR_TERRITORY",
  "INVALID_TROOP_COUNT",
  "INSUFFICIENT_RESERVE",
  "ALREADY_CONFIRMED",
  "PHASE_MISMATCH",
  "STALE_REVISION",
  "DUPLICATE_ACTION",
  "INVALID_PAYLOAD",
  "UNAUTHORIZED",
  // Fase 5 — turno terrestre, ataque e conquista.
  "NOT_YOUR_TURN",
  "NOT_ADJACENT",
  "INSUFFICIENT_TROOPS",
  "PENDING_CONQUEST_MOVE",
  "NO_OWNED_PATH",
  "GAME_OVER",
  // Fase 6 — cartas normais.
  "INVALID_CARD_SET",
  "CARD_NOT_IN_HAND",
  "MANDATORY_TRADE_PENDING",
] as const;

export const MatchErrorCodeSchema = z.enum(MATCH_ERROR_CODES);
export type MatchErrorCode = z.infer<typeof MatchErrorCodeSchema>;

export const MatchErrorSchema = z.object({
  actionId: z.string().uuid().optional(),
  code: MatchErrorCodeSchema,
  message: z.string().min(1),
});
export type MatchError = z.infer<typeof MatchErrorSchema>;
