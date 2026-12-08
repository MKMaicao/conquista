import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDbConnection, runMigrations } from "@conquista/db";
import { DEFAULT_RATE_LIMIT } from "./app-config.js";
import { buildApp } from "./app.js";
import { loadEnv } from "./env.js";
import { DrizzlePostgresMatchRepository } from "./match/drizzle-match-repository.js";
import { DrizzlePostgresRoomRepository } from "./rooms/drizzle-room-repository.js";
import { DrizzlePostgresSessionStore } from "./session/drizzle-session-store.js";

// server.ts roda a partir de apps/server/{src,dist}; o .env fica na raiz do monorepo,
// e o cwd do processo é apps/server quando iniciado via `pnpm --filter/turbo dev`.
const REPO_ROOT_ENV_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../.env",
);

try {
  process.loadEnvFile(REPO_ROOT_ENV_FILE);
} catch {
  // .env ausente (ex.: produção com variáveis já exportadas) — segue com process.env atual.
}

const env = loadEnv();

const RELAXED_RATE_LIMIT = {
  guestSession: { max: 100_000, timeWindowMs: 60_000 },
  createRoom: { max: 100_000, timeWindowMs: 60_000 },
  joinRoom: { max: 100_000, timeWindowMs: 60_000 },
};

const { db, pool } = createDbConnection(env.DATABASE_URL);
await runMigrations(db);

const app = buildApp({
  logLevel: env.LOG_LEVEL,
  cookieSecret: env.COOKIE_SECRET,
  cookieSecure: env.NODE_ENV === "production",
  webAppUrl: env.WEB_APP_URL,
  rateLimit: env.DISABLE_RATE_LIMIT ? RELAXED_RATE_LIMIT : DEFAULT_RATE_LIMIT,
  sessionStore: new DrizzlePostgresSessionStore(db),
  roomRepository: new DrizzlePostgresRoomRepository(db),
  matchRepository: new DrizzlePostgresMatchRepository(db),
});

app.addHook("onClose", async () => {
  await pool.end();
});

app.listen({ port: env.SERVER_PORT, host: env.SERVER_HOST }).catch((error: unknown) => {
  app.log.error(error);
  process.exit(1);
});
