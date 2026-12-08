import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const BASE_ENV = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  COOKIE_SECRET: "a".repeat(32),
};

describe("loadEnv", () => {
  it("aceita configuração padrão de desenvolvimento", () => {
    const env = loadEnv({ ...BASE_ENV });
    expect(env.NODE_ENV).toBe("development");
    expect(env.DISABLE_RATE_LIMIT).toBe(false);
  });

  it("aceita DISABLE_RATE_LIMIT=true em desenvolvimento", () => {
    const env = loadEnv({ ...BASE_ENV, NODE_ENV: "development", DISABLE_RATE_LIMIT: "true" });
    expect(env.DISABLE_RATE_LIMIT).toBe(true);
  });

  it("aceita DISABLE_RATE_LIMIT=true em test", () => {
    const env = loadEnv({ ...BASE_ENV, NODE_ENV: "test", DISABLE_RATE_LIMIT: "true" });
    expect(env.DISABLE_RATE_LIMIT).toBe(true);
  });

  it("recusa a inicialização quando NODE_ENV=production e DISABLE_RATE_LIMIT=true", () => {
    expect(() =>
      loadEnv({ ...BASE_ENV, NODE_ENV: "production", DISABLE_RATE_LIMIT: "true" }),
    ).toThrow(/DISABLE_RATE_LIMIT/);
  });

  it("aceita NODE_ENV=production quando DISABLE_RATE_LIMIT está ausente ou false", () => {
    expect(() => loadEnv({ ...BASE_ENV, NODE_ENV: "production" })).not.toThrow();
    expect(() =>
      loadEnv({ ...BASE_ENV, NODE_ENV: "production", DISABLE_RATE_LIMIT: "false" }),
    ).not.toThrow();
  });

  it("recusa WEB_APP_URL curinga (*): só aceita uma origem concreta", () => {
    expect(() => loadEnv({ ...BASE_ENV, WEB_APP_URL: "*" })).toThrow();
  });

  it("recusa subir em produção com o COOKIE_SECRET de exemplo do .env.example", () => {
    const COOKIE_SECRET = "replace-with-a-random-32-byte-secret-before-deploy";
    expect(() => loadEnv({ ...BASE_ENV, NODE_ENV: "production", COOKIE_SECRET })).toThrow(
      /COOKIE_SECRET/,
    );
    expect(() => loadEnv({ ...BASE_ENV, NODE_ENV: "development", COOKIE_SECRET })).not.toThrow();
  });
});
