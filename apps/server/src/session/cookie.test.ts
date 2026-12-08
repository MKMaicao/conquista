import { describe, expect, it } from "vitest";
import { SESSION_COOKIE_MAX_AGE_SECONDS, isSessionExpired } from "./cookie.js";

describe("isSessionExpired", () => {
  const createdAt = Date.UTC(2026, 0, 1);
  const maxAgeMs = SESSION_COOKIE_MAX_AGE_SECONDS * 1000;

  it("aceita a sessão dentro do prazo do cookie", () => {
    expect(isSessionExpired(createdAt, createdAt + maxAgeMs)).toBe(false);
  });

  it("recusa a sessão depois do prazo, mesmo que o token ainda exista no banco", () => {
    expect(isSessionExpired(createdAt, createdAt + maxAgeMs + 1)).toBe(true);
  });
});
