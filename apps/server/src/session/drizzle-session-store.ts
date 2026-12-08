import { type Database, guestSessions } from "@conquista/db";
import { eq } from "drizzle-orm";
import { hashSessionToken } from "../security/tokens.js";
import type { GuestSession, SessionStore } from "./session-store.js";

export class DrizzlePostgresSessionStore implements SessionStore {
  constructor(private readonly db: Database) {}

  async create(token: string, session: GuestSession): Promise<void> {
    await this.db.insert(guestSessions).values({
      playerId: session.playerId,
      tokenHash: hashSessionToken(token),
      nickname: session.nickname,
      avatarId: session.avatarId,
      createdAt: new Date(session.createdAt),
    });
  }

  async get(token: string): Promise<GuestSession | undefined> {
    const [row] = await this.db
      .select()
      .from(guestSessions)
      .where(eq(guestSessions.tokenHash, hashSessionToken(token)))
      .limit(1);

    if (!row) return undefined;

    return {
      playerId: row.playerId,
      nickname: row.nickname,
      avatarId: row.avatarId,
      createdAt: row.createdAt.getTime(),
    };
  }
}
