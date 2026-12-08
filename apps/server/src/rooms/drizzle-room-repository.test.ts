import { randomUUID } from "node:crypto";
import { createDbConnection, type DbConnection } from "@conquista/db";
import type { LobbyState } from "@conquista/shared";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DrizzlePostgresRoomRepository } from "./drizzle-room-repository.js";

const databaseUrl = process.env.DATABASE_URL;

function buildRoom(overrides: Partial<LobbyState> = {}, hostPlayerId = randomUUID()): LobbyState {
  return {
    roomId: randomUUID(),
    roomCode: "AB23CD",
    revision: 0,
    hostPlayerId,
    visibility: "PUBLIC",
    players: [
      {
        id: hostPlayerId,
        nickname: "Host",
        avatarId: "avatar-01",
        seat: 1,
        colorId: null,
        role: "HOST",
        status: "CONNECTED",
        ready: false,
      },
    ],
    closedSeats: [],
    selectedMapId: "classic",
    settings: {
      antarcticaEnabled: false,
      victoryMode: "SECRET_OBJECTIVES",
      capitalsEnabled: false,
      fortressesEnabled: false,
      aerialBombardmentEnabled: false,
      aerialTransportEnabled: false,
      turnDurationSeconds: 180,
      requireHostConfirmationToStart: true,
    },
    ...overrides,
  };
}

describe.skipIf(!databaseUrl)("DrizzlePostgresRoomRepository (Postgres real)", () => {
  let connection: DbConnection;
  let repository: DrizzlePostgresRoomRepository;

  beforeAll(() => {
    connection = createDbConnection(databaseUrl!);
    repository = new DrizzlePostgresRoomRepository(connection.db);
  });

  afterEach(async () => {
    await connection.db.execute(
      sql`TRUNCATE TABLE room_processed_actions, room_players, rooms CASCADE`,
    );
  });

  afterAll(async () => {
    await connection.pool.end();
  });

  it("salva e recupera uma sala por id e por código", async () => {
    const room = buildRoom();
    await repository.save(room);

    const byId = await repository.findById(room.roomId);
    const byCode = await repository.findByCode(room.roomCode);

    expect(byId).toEqual(room);
    expect(byCode).toEqual(room);
  });

  it("indica corretamente se um código já existe", async () => {
    const room = buildRoom();
    expect(await repository.codeExists(room.roomCode)).toBe(false);

    await repository.save(room);
    expect(await repository.codeExists(room.roomCode)).toBe(true);
  });

  it("substitui a lista de jogadores ao salvar novamente (delete+insert)", async () => {
    const room = buildRoom();
    await repository.save(room);
    const guestId = randomUUID();

    const withGuest: LobbyState = {
      ...room,
      revision: 1,
      players: [
        ...room.players,
        {
          id: guestId,
          nickname: "Convidado",
          avatarId: "avatar-02",
          seat: 2,
          colorId: "red",
          role: "PLAYER",
          status: "CONNECTED",
          ready: true,
        },
      ],
    };
    await repository.save(withGuest);

    const persisted = await repository.findById(room.roomId);
    expect(persisted?.players).toHaveLength(2);
    expect(persisted?.players.find((p) => p.id === guestId)?.colorId).toBe("red");
  });

  it("persiste a ação processada atomicamente com o save", async () => {
    const room = buildRoom();
    await repository.save(room);
    const actionId = randomUUID();

    expect(await repository.hasProcessedAction(room.roomId, actionId)).toBe(false);
    await repository.save({ ...room, revision: 1 }, actionId);
    expect(await repository.hasProcessedAction(room.roomId, actionId)).toBe(true);
  });

  it("retorna undefined para sala inexistente", async () => {
    expect(await repository.findById(randomUUID())).toBeUndefined();
    expect(await repository.findByCode("ZZZZZZ")).toBeUndefined();
  });
});
