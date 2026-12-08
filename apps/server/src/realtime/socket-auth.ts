import fastifyCookie from "@fastify/cookie";
import { SESSION_COOKIE_NAME, isSessionExpired } from "../session/cookie.js";
import type { SessionStore } from "../session/session-store.js";

export interface AuthenticatedSocketGuest {
  token: string;
  playerId: string;
  nickname: string;
  avatarId: string;
}

export async function authenticateHandshake(
  cookieHeader: string | undefined,
  cookieSecret: string,
  sessionStore: SessionStore,
): Promise<AuthenticatedSocketGuest | null> {
  if (!cookieHeader) {
    return null;
  }

  const cookies = fastifyCookie.fastifyCookie.parse(cookieHeader);
  const raw = cookies[SESSION_COOKIE_NAME];
  if (!raw) {
    return null;
  }

  const unsigned = fastifyCookie.unsign(raw, cookieSecret);
  if (!unsigned.valid || !unsigned.value) {
    return null;
  }

  const session = await sessionStore.get(unsigned.value);
  if (!session || isSessionExpired(session.createdAt)) {
    return null;
  }

  return { token: unsigned.value, ...session };
}
