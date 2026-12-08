import type { LobbyErrorCode } from "@conquista/shared";

const STATUS_BY_CODE: Record<LobbyErrorCode, number> = {
  ROOM_NOT_FOUND: 404,
  ROOM_FULL: 409,
  SEAT_TAKEN: 409,
  SEAT_CLOSED: 409,
  COLOR_TAKEN: 409,
  STALE_REVISION: 409,
  DUPLICATE_ACTION: 409,
  NOT_HOST: 403,
  NOT_ENOUGH_PARTICIPANTS: 409,
  PARTICIPANTS_NOT_READY: 409,
  GAME_ALREADY_STARTED: 409,
  INVALID_PAYLOAD: 400,
  UNAUTHORIZED: 401,
  RATE_LIMITED: 429,
};

export class DomainError extends Error {
  readonly code: LobbyErrorCode;
  readonly statusCode: number;

  constructor(code: LobbyErrorCode, message: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.statusCode = STATUS_BY_CODE[code];
  }
}
