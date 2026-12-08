export const SESSION_COOKIE_NAME = "conquista_session";
export const SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/** O servidor recusa a sessão depois do mesmo prazo do cookie, mesmo que o token vaze. */
export function isSessionExpired(createdAt: number, now: number = Date.now()): boolean {
  return now - createdAt > SESSION_COOKIE_MAX_AGE_SECONDS * 1000;
}
