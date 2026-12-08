import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@conquista/shared";

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** O banco guarda só o hash do token de sessão, nunca o valor bruto do cookie. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generatePlayerId(): string {
  return randomUUID();
}

export function generateRoomId(): string {
  return randomUUID();
}

export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}
