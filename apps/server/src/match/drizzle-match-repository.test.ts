import { randomUUID } from "node:crypto";
import { createDbConnection, type DbConnection } from "@conquista/db";
import { DEFAULT_ROOM_SETTINGS, type LobbyState, type MatchState } from "@conquista/shared";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DrizzlePostgresRoomRepository } from "../rooms/drizzle-room-repository.js";
import { DrizzlePostgresMatchRepository } from "./drizzle-match-repository.js";

const databaseUrl = process.env.DATABASE_URL;

function buildRoom(hostPlayerId: string): LobbyState {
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
        colorId: "cyan",
        role: "HOST",
        status: "CONNECTED",
        ready: true,
      },
    ],
    closedSeats: [],
    selectedMapId: "classic",
    settings: DEFAULT_ROOM_SETTINGS,
  };
}

function buildMatch(roomId: string, playerId: string): MatchState {
  return {
    matchId: randomUUID(),
    roomId,
    mapId: "classic",
    revision: 0,
    phase: "INITIAL_DISTRIBUTION",
    activePlayerId: null,
    turnOrder: [playerId],
    players: [
      {
        playerId,
        nickname: "Host",
        avatarId: "avatar-01",
        colorId: "cyan",
        turnOrder: 0,
        status: "CONNECTED",
        isEliminated: false,
        troopsToPlace: 2,
        hasConfirmedInitialDistribution: false,
        regionReinforcements: {},
        hand: [],
        cardCount: 0,
        hasConqueredThisTurn: false,
        objective: null,
        eliminatedByPlayerId: null,
      },
    ],
    // Ordem alfabética por territoryId: é assim que findById() devolve as linhas
    // (ORDER BY territoryId), já que Postgres não garante ordem sem ORDER BY.
    territories: [
      { territoryId: "CAN-NW", ownerId: playerId, troopCount: 1 },
      { territoryId: "CAN-P", ownerId: playerId, troopCount: 1 },
    ],
    settings: DEFAULT_ROOM_SETTINGS,
    log: [
      { id: randomUUID(), type: "MATCH_STARTED", message: "Início", createdAt: new Date().toISOString() },
    ],
    turnNumber: 0,
    turnDeadline: null,
    pendingConquest: null,
    winnerId: null,
    victoryReason: null,
    winningObjectiveId: null,
    victoryAt: null,
    tradeIndex: 0,
    cardDeck: [],
    cardDiscardPile: [],
  };
}

describe.skipIf(!databaseUrl)("DrizzlePostgresMatchRepository (Postgres real)", () => {
  let connection: DbConnection;
  let matchRepository: DrizzlePostgresMatchRepository;
  let roomRepository: DrizzlePostgresRoomRepository;

  beforeAll(() => {
    connection = createDbConnection(databaseUrl!);
    matchRepository = new DrizzlePostgresMatchRepository(connection.db);
    roomRepository = new DrizzlePostgresRoomRepository(connection.db);
  });

  afterEach(async () => {
    await connection.db.execute(
      sql`TRUNCATE TABLE match_processed_actions, match_log_entries, match_territories, match_players, matches, room_processed_actions, room_players, rooms CASCADE`,
    );
  });

  afterAll(async () => {
    await connection.pool.end();
  });

  it("salva e recupera uma partida por id e por sala", async () => {
    const hostId = randomUUID();
    const room = buildRoom(hostId);
    await roomRepository.save(room);
    const match = buildMatch(room.roomId, hostId);

    await matchRepository.save(match);

    expect(await matchRepository.findById(match.matchId)).toEqual(match);
    expect(await matchRepository.findByRoomId(room.roomId)).toEqual(match);
  });

  it("substitui jogadores, territórios e log ao salvar de novo (delete+insert)", async () => {
    const hostId = randomUUID();
    const room = buildRoom(hostId);
    await roomRepository.save(room);
    const match = buildMatch(room.roomId, hostId);
    await matchRepository.save(match);

    const updated: MatchState = {
      ...match,
      revision: 1,
      territories: match.territories.map((t) => ({ ...t, troopCount: t.troopCount + 1 })),
      players: match.players.map((p) => ({ ...p, troopsToPlace: 0 })),
      log: [...match.log, { id: randomUUID(), type: "X", message: "Y", createdAt: new Date().toISOString() }],
    };
    await matchRepository.save(updated);

    const persisted = await matchRepository.findById(match.matchId);
    expect(persisted?.territories.every((t) => t.troopCount === 2)).toBe(true);
    expect(persisted?.players[0]?.troopsToPlace).toBe(0);
    expect(persisted?.log).toHaveLength(2);
  });

  it("persiste a ação processada atomicamente com o save", async () => {
    const hostId = randomUUID();
    const room = buildRoom(hostId);
    await roomRepository.save(room);
    const match = buildMatch(room.roomId, hostId);
    await matchRepository.save(match);
    const actionId = randomUUID();

    expect(await matchRepository.hasProcessedAction(match.matchId, actionId)).toBe(false);
    await matchRepository.save({ ...match, revision: 1 }, actionId);
    expect(await matchRepository.hasProcessedAction(match.matchId, actionId)).toBe(true);
  });

  it("retorna undefined para partida inexistente", async () => {
    expect(await matchRepository.findById(randomUUID())).toBeUndefined();
    expect(await matchRepository.findByRoomId(randomUUID())).toBeUndefined();
  });

  it("sobrevive a um reinício real do servidor: objetivo e campos de vitória (Fase 7) voltam intactos de uma instância NOVA do repositório", async () => {
    const hostId = randomUUID();
    const room = buildRoom(hostId);
    await roomRepository.save(room);
    const match = buildMatch(room.roomId, hostId);
    const finished: MatchState = {
      ...match,
      phase: "GAME_OVER",
      winnerId: hostId,
      victoryReason: "OBJECTIVE",
      winningObjectiveId: "M07",
      victoryAt: new Date().toISOString(),
      players: match.players.map((p) => ({
        ...p,
        eliminatedByPlayerId: null,
        objective: {
          objectiveId: "M07",
          targetPlayerId: null,
          individualTarget: 2,
          completed: true,
          requirements: [{ label: "Territórios controlados", current: 2, target: 2, met: true }],
        },
      })),
    };
    await matchRepository.save(finished);

    // Uma conexão/instância de repositório TOTALMENTE NOVA — nunca reaproveita nenhum estado em
    // memória do `matchRepository` já usado acima — é o mais fiel que um teste de processo
    // único consegue chegar de "o servidor reiniciou e um processo novo leu a mesma linha".
    const freshConnection = createDbConnection(databaseUrl!);
    try {
      const freshRepository = new DrizzlePostgresMatchRepository(freshConnection.db);
      const reloaded = await freshRepository.findById(match.matchId);
      expect(reloaded).toEqual(finished);
    } finally {
      await freshConnection.pool.end();
    }
  });

  describe("save() com expectedRevision (proteção real de concorrência)", () => {
    it("aplica a gravação quando a revisão esperada bate com a persistida", async () => {
      const hostId = randomUUID();
      const room = buildRoom(hostId);
      await roomRepository.save(room);
      const match = buildMatch(room.roomId, hostId);
      await matchRepository.save(match);

      await matchRepository.save({ ...match, revision: 1, phase: "TURN_REINFORCEMENT" }, undefined, 0);

      expect((await matchRepository.findById(match.matchId))?.revision).toBe(1);
    });

    it("rejeita com STALE_REVISION e não aplica NENHUMA parte da mudança quando a revisão não bate mais", async () => {
      const hostId = randomUUID();
      const room = buildRoom(hostId);
      await roomRepository.save(room);
      const match = buildMatch(room.roomId, hostId);
      await matchRepository.save(match);
      // Alguém mais rápido já gravou a revisão 1 primeiro.
      await matchRepository.save({ ...match, revision: 1 }, undefined, 0);

      // Uma segunda gravação que ainda espera a revisão 0 (lida antes da primeira commitar)
      // precisa ser rejeitada — mesmo mudando território e log, nada disso pode aparecer.
      await expect(
        matchRepository.save(
          {
            ...match,
            revision: 1,
            territories: match.territories.map((t) => ({ ...t, troopCount: 99 })),
            log: [...match.log, { id: randomUUID(), type: "X", message: "não deveria persistir", createdAt: new Date().toISOString() }],
          },
          undefined,
          0,
        ),
      ).rejects.toMatchObject({ code: "STALE_REVISION" });

      const persisted = await matchRepository.findById(match.matchId);
      expect(persisted?.revision).toBe(1);
      expect(persisted?.territories.some((t) => t.troopCount === 99)).toBe(false);
      expect(persisted?.log).toHaveLength(1);
    });

    it("duas gravações concorrentes de verdade (repositórios/conexões independentes) na mesma revisão: só uma vence", async () => {
      const hostId = randomUUID();
      const room = buildRoom(hostId);
      await roomRepository.save(room);
      const match = buildMatch(room.roomId, hostId);
      await matchRepository.save(match);

      const otherConnection = createDbConnection(databaseUrl!);
      const otherRepository = new DrizzlePostgresMatchRepository(otherConnection.db);
      try {
        const results = await Promise.allSettled([
          matchRepository.save({ ...match, revision: 1, territories: match.territories.map((t) => ({ ...t, troopCount: t.troopCount + 1 })) }, undefined, 0),
          otherRepository.save({ ...match, revision: 1, log: [...match.log, { id: randomUUID(), type: "X", message: "Y", createdAt: new Date().toISOString() }] }, undefined, 0),
        ]);

        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "STALE_REVISION" });

        const persisted = await matchRepository.findById(match.matchId);
        expect(persisted?.revision).toBe(1);
      } finally {
        await otherConnection.pool.end();
      }
    });
  });
});
