import { createDbConnection, type DbConnection } from "@conquista/db";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { generatePlayerId, generateSessionToken } from "../security/tokens.js";
import { DrizzlePostgresSessionStore } from "./drizzle-session-store.js";
import type { GuestSession } from "./session-store.js";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("DrizzlePostgresSessionStore (Postgres real)", () => {
  let connection: DbConnection;
  let store: DrizzlePostgresSessionStore;

  beforeAll(() => {
    connection = createDbConnection(databaseUrl!);
    store = new DrizzlePostgresSessionStore(connection.db);
  });

  afterEach(async () => {
    await connection.db.execute(sql`TRUNCATE TABLE guest_sessions`);
  });

  afterAll(async () => {
    await connection.pool.end();
  });

  it("cria e recupera uma sessão pelo token", async () => {
    const token = generateSessionToken();
    const session: GuestSession = {
      playerId: generatePlayerId(),
      nickname: "Comandante",
      avatarId: "avatar-01",
      createdAt: Date.now(),
    };

    await store.create(token, session);
    const found = await store.get(token);

    expect(found?.playerId).toBe(session.playerId);
    expect(found?.nickname).toBe("Comandante");
  });

  it("nunca guarda o token bruto (só o hash) e não encontra por token errado", async () => {
    const token = generateSessionToken();
    const session: GuestSession = {
      playerId: generatePlayerId(),
      nickname: "Comandante",
      avatarId: "avatar-01",
      createdAt: Date.now(),
    };
    await store.create(token, session);

    expect(await store.get("token-invalido")).toBeUndefined();

    const result = await connection.db.execute<{ token_hash: string }>(
      sql`SELECT token_hash FROM guest_sessions WHERE player_id = ${session.playerId}`,
    );
    expect(result.rows[0]?.token_hash).not.toBe(token);
  });
});
