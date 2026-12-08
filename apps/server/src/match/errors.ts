import type { MatchErrorCode } from "@conquista/shared";

const STATUS_BY_CODE: Record<MatchErrorCode, number> = {
  MATCH_NOT_FOUND: 404,
  MATCH_ALREADY_EXISTS: 409,
  NOT_A_PARTICIPANT: 403,
  NOT_YOUR_TERRITORY: 403,
  INVALID_TROOP_COUNT: 400,
  INSUFFICIENT_RESERVE: 409,
  ALREADY_CONFIRMED: 409,
  PHASE_MISMATCH: 409,
  STALE_REVISION: 409,
  DUPLICATE_ACTION: 409,
  INVALID_PAYLOAD: 400,
  UNAUTHORIZED: 401,
  NOT_YOUR_TURN: 403,
  NOT_ADJACENT: 400,
  INSUFFICIENT_TROOPS: 409,
  PENDING_CONQUEST_MOVE: 409,
  NO_OWNED_PATH: 400,
  GAME_OVER: 409,
  INVALID_CARD_SET: 400,
  CARD_NOT_IN_HAND: 409,
  MANDATORY_TRADE_PENDING: 409,
};

export class MatchDomainError extends Error {
  readonly code: MatchErrorCode;
  readonly statusCode: number;

  constructor(code: MatchErrorCode, message: string) {
    super(message);
    this.name = "MatchDomainError";
    this.code = code;
    this.statusCode = STATUS_BY_CODE[code];
  }
}
