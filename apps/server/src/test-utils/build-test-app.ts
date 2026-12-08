import type { FastifyInstance } from "fastify";
import { DEFAULT_RATE_LIMIT, type AppConfig } from "../app-config.js";
import { buildApp } from "../app.js";
import { InMemoryRoomRepository } from "../rooms/room-repository.js";
import { InMemorySessionStore } from "../session/session-store.js";

const TEST_COOKIE_SECRET = "test-only-cookie-secret-not-for-production-use-32b";

export function buildTestApp(overrides: Partial<AppConfig> = {}): FastifyInstance {
  return buildApp({
    logLevel: "silent",
    cookieSecret: TEST_COOKIE_SECRET,
    cookieSecure: false,
    webAppUrl: "http://localhost:3000",
    rateLimit: DEFAULT_RATE_LIMIT,
    sessionStore: new InMemorySessionStore(),
    roomRepository: new InMemoryRoomRepository(),
    ...overrides,
  });
}
