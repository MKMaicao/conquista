import type { CreateGuestSessionRequest } from "@conquista/shared";
import { generatePlayerId, generateSessionToken } from "../security/tokens.js";
import type { GuestSession, SessionStore } from "./session-store.js";

export interface CreatedGuestSession {
  token: string;
  session: GuestSession;
}

export async function createGuestSession(
  store: SessionStore,
  request: CreateGuestSessionRequest,
): Promise<CreatedGuestSession> {
  const token = generateSessionToken();
  const session: GuestSession = {
    playerId: generatePlayerId(),
    nickname: request.nickname,
    avatarId: request.avatarId,
    createdAt: Date.now(),
  };
  await store.create(token, session);
  return { token, session };
}
