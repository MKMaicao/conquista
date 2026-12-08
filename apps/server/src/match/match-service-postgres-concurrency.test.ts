import { randomUUID } from "node:crypto";
import { createDbConnection, type DbConnection } from "@conquista/db";
import { DEFAULT_ROOM_SETTINGS, type LobbyState, type MatchObjective, type MatchState } from "@conquista/shared";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DrizzlePostgresRoomRepository } from "../rooms/drizzle-room-repository.js";
import { DrizzlePostgresMatchRepository } from "./drizzle-match-repository.js";
import { MatchService } from "./match-service.js";

const databaseUrl = process.env.DATABASE_URL;

function buildRoom(roomId: string, hostPlayerId: string): LobbyState {
  return {
    roomId,
    roomCode: "AB23CD",
    revision: 0,
    hostPlayerId,
    visibility: "PUBLIC",
    players: [
      {
        id: hostPlayerId,
        nickname: "Ativo",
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

/**
 * Prova, contra Postgres real, que a proteção de concorrência NÃO depende só da fila em
 * memória por `matchId` (`MatchService.withMatchLock`) — essa fila só serializa chamadas
 * dentro do MESMO processo Node; com duas instâncias do servidor (dois processos, dois `Map`s
 * de lock completamente alheios um ao outro), ela não protege nada. Por isso este teste usa
 * DUAS instâncias de `MatchService`, cada uma com seu próprio `DrizzlePostgresMatchRepository`
 * — exatamente como seriam dois processos de servidor separados apontando para o mesmo
 * Postgres — e nenhum código aqui reutiliza lock em memória entre elas. A proteção real vem de
 * `DrizzlePostgresMatchRepository.save()` fazer um `UPDATE ... WHERE revision = expectedRevision`
 * e checar a linha afetada (ver comentário lá).
 */
function buildReinforcementReadyMatch(matchId: string, roomId: string, activePlayerId: string, otherPlayerId: string): MatchState {
  return {
    matchId,
    roomId,
    mapId: "classic",
    revision: 0,
    phase: "TURN_REINFORCEMENT",
    activePlayerId,
    turnOrder: [activePlayerId, otherPlayerId],
    players: [
      {
        playerId: activePlayerId,
        nickname: "Ativo",
        avatarId: "avatar-01",
        colorId: "cyan",
        turnOrder: 0,
        status: "CONNECTED",
        isEliminated: false,
        troopsToPlace: 5,
        hasConfirmedInitialDistribution: true,
        regionReinforcements: {},
        hand: [],
        cardCount: 0,
        hasConqueredThisTurn: false,
        objective: null,
        eliminatedByPlayerId: null,
      },
      {
        playerId: otherPlayerId,
        nickname: "Outro",
        avatarId: "avatar-01",
        colorId: "green",
        turnOrder: 1,
        status: "CONNECTED",
        isEliminated: false,
        troopsToPlace: 0,
        hasConfirmedInitialDistribution: true,
        regionReinforcements: {},
        hand: [],
        cardCount: 0,
        hasConqueredThisTurn: false,
        objective: null,
        eliminatedByPlayerId: null,
      },
    ],
    territories: [
      { territoryId: "BRA", ownerId: activePlayerId, troopCount: 3 },
      { territoryId: "ARG", ownerId: activePlayerId, troopCount: 3 },
    ],
    settings: DEFAULT_ROOM_SETTINGS,
    log: [{ id: randomUUID(), type: "MATCH_STARTED", message: "Início", createdAt: new Date().toISOString() }],
    turnNumber: 1,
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

/** Jogador ativo já em TURN_REDEPLOYMENT, com objetivo secreto M07 (contagem pura) cuja meta
 * já está cumprida pelos territórios atuais — pronto para `skipRedeployment` (fim de turno)
 * declarar vitória por objetivo (Fase 7, seção 15/16). */
function buildRedeploymentReadyMatchWithCompletedObjective(
  matchId: string,
  roomId: string,
  activePlayerId: string,
  otherPlayerId: string,
): MatchState {
  const objective: MatchObjective = {
    objectiveId: "M07",
    targetPlayerId: null,
    individualTarget: 2,
    completed: false,
    requirements: [],
  };
  return {
    matchId,
    roomId,
    mapId: "classic",
    revision: 0,
    phase: "TURN_REDEPLOYMENT",
    activePlayerId,
    turnOrder: [activePlayerId, otherPlayerId],
    players: [
      {
        playerId: activePlayerId,
        nickname: "Ativo",
        avatarId: "avatar-01",
        colorId: "cyan",
        turnOrder: 0,
        status: "CONNECTED",
        isEliminated: false,
        troopsToPlace: 0,
        hasConfirmedInitialDistribution: true,
        regionReinforcements: {},
        hand: [],
        cardCount: 0,
        hasConqueredThisTurn: false,
        objective,
        eliminatedByPlayerId: null,
      },
      {
        playerId: otherPlayerId,
        nickname: "Outro",
        avatarId: "avatar-01",
        colorId: "green",
        turnOrder: 1,
        status: "CONNECTED",
        isEliminated: false,
        troopsToPlace: 0,
        hasConfirmedInitialDistribution: true,
        regionReinforcements: {},
        hand: [],
        cardCount: 0,
        hasConqueredThisTurn: false,
        objective: null,
        eliminatedByPlayerId: null,
      },
    ],
    // O jogador ativo já controla os 2 territórios distribuídos — bate a meta (individualTarget: 2).
    territories: [
      { territoryId: "BRA", ownerId: activePlayerId, troopCount: 3 },
      { territoryId: "ARG", ownerId: activePlayerId, troopCount: 3 },
    ],
    settings: DEFAULT_ROOM_SETTINGS, // victoryMode: "SECRET_OBJECTIVES" por padrão
    log: [{ id: randomUUID(), type: "MATCH_STARTED", message: "Início", createdAt: new Date().toISOString() }],
    turnNumber: 1,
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

describe.skipIf(!databaseUrl)("Concorrência entre processos (Postgres real)", () => {
  let connectionA: DbConnection;
  let connectionB: DbConnection;
  let serviceA: MatchService;
  let serviceB: MatchService;
  let roomRepository: DrizzlePostgresRoomRepository;

  beforeAll(() => {
    // Duas conexões de banco separadas, não só duas instâncias de repositório sobre a mesma
    // conexão — mais fiel a dois processos de verdade, cada um com seu próprio pool.
    connectionA = createDbConnection(databaseUrl!);
    connectionB = createDbConnection(databaseUrl!);
    serviceA = new MatchService(new DrizzlePostgresMatchRepository(connectionA.db));
    serviceB = new MatchService(new DrizzlePostgresMatchRepository(connectionB.db));
    roomRepository = new DrizzlePostgresRoomRepository(connectionA.db);
  });

  afterEach(async () => {
    await connectionA.db.execute(
      sql`TRUNCATE TABLE match_processed_actions, match_log_entries, match_territories, match_players, matches, room_processed_actions, room_players, rooms CASCADE`,
    );
  });

  afterAll(async () => {
    await connectionA.pool.end();
    await connectionB.pool.end();
  });

  it("dois processos disparando a mesma revisão ao mesmo tempo: só um vence, o outro recebe STALE_REVISION, e nenhuma tropa é perdida ou duplicada", async () => {
    const matchId = randomUUID();
    const roomId = randomUUID();
    const activePlayerId = randomUUID();
    const otherPlayerId = randomUUID();
    const seed = buildReinforcementReadyMatch(matchId, roomId, activePlayerId, otherPlayerId);
    // `matches.roomId` referencia `rooms` por chave estrangeira — precisa existir primeiro.
    await roomRepository.save(buildRoom(roomId, activePlayerId));
    // Grava o estado inicial direto pelo repositório de A (irrelevante qual dos dois — ambos
    // apontam para o mesmo Postgres real).
    await new DrizzlePostgresMatchRepository(connectionA.db).save(seed);

    const territoryA = "BRA";
    const territoryB = "ARG";

    // As DUAS "instâncias de servidor" recebem o comando ao mesmo tempo, sem uma esperar a
    // outra — cada uma lê a partida (revisão 0), valida localmente, e só then tenta gravar.
    const results = await Promise.allSettled([
      serviceA.placeReinforcement(activePlayerId, matchId, randomUUID(), 0, territoryA, 1),
      serviceB.placeReinforcement(activePlayerId, matchId, randomUUID(), 0, territoryB, 1),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "STALE_REVISION" });

    const final = await new DrizzlePostgresMatchRepository(connectionA.db).findById(matchId);
    expect(final).toBeDefined();
    const finalActive = final!.players.find((p) => p.playerId === activePlayerId)!;
    // Só UM reforço de 1 tropa foi de fato aplicado (5 - 1 = 4), não dois (o que daria 3) nem
    // zero (o que daria 5 — significaria que a gravação vencedora nunca aconteceu).
    expect(finalActive.troopsToPlace).toBe(4);
    expect(finalActive.troopsToPlace).toBeGreaterThanOrEqual(0);

    const finalA = final!.territories.find((t) => t.territoryId === territoryA)!;
    const finalB = final!.territories.find((t) => t.territoryId === territoryB)!;
    // Exatamente um dos dois territórios recebeu a tropa extra — nunca os dois (duplicação) nem
    // nenhum (perda silenciosa da mutação vencedora).
    const gains = [finalA.troopCount - 3, finalB.troopCount - 3].sort();
    expect(gains).toEqual([0, 1]);
    expect(final!.revision).toBe(1);
  });

  it("depois do conflito, o processo perdedor consegue buscar a revisão atual e reaplicar com sucesso", async () => {
    const matchId = randomUUID();
    const roomId = randomUUID();
    const activePlayerId = randomUUID();
    const otherPlayerId = randomUUID();
    const seed = buildReinforcementReadyMatch(matchId, roomId, activePlayerId, otherPlayerId);
    await roomRepository.save(buildRoom(roomId, activePlayerId));
    await new DrizzlePostgresMatchRepository(connectionA.db).save(seed);

    const results = await Promise.allSettled([
      serviceA.placeReinforcement(activePlayerId, matchId, randomUUID(), 0, "BRA", 1),
      serviceB.placeReinforcement(activePlayerId, matchId, randomUUID(), 0, "ARG", 1),
    ]);
    const rejectedIndex = results.findIndex((r) => r.status === "rejected");
    const losingService = rejectedIndex === 0 ? serviceA : serviceB;
    const losingTerritory = rejectedIndex === 0 ? "BRA" : "ARG";

    // Resincroniza (busca a revisão real atual, como o gateway faz ao repassar o erro para o
    // cliente reconectar/reemitir) e reenvia a MESMA intenção com a revisão correta.
    const current = await losingService.getMatch(matchId);
    const retried = await losingService.placeReinforcement(activePlayerId, matchId, randomUUID(), current.revision, losingTerritory, 1);
    expect(retried.revision).toBe(2);
    expect(retried.territories.find((t) => t.territoryId === "BRA")!.troopCount).toBe(4);
    expect(retried.territories.find((t) => t.territoryId === "ARG")!.troopCount).toBe(4);
    expect(retried.players.find((p) => p.playerId === activePlayerId)!.troopsToPlace).toBe(3);
  });

  it("Fase 6 — dois processos tentando trocar o MESMO conjunto de cartas ao mesmo tempo: só um vence, a carta nunca é creditada duas vezes", async () => {
    const matchId = randomUUID();
    const roomId = randomUUID();
    const activePlayerId = randomUUID();
    const otherPlayerId = randomUUID();
    const seed = buildReinforcementReadyMatch(matchId, roomId, activePlayerId, otherPlayerId);
    const hand = [
      { id: "a", symbol: "INFANTRY" as const },
      { id: "b", symbol: "INFANTRY" as const },
      { id: "c", symbol: "INFANTRY" as const },
    ];
    const withHand: MatchState = {
      ...seed,
      players: seed.players.map((p) => (p.playerId === activePlayerId ? { ...p, hand, cardCount: hand.length } : p)),
    };
    await roomRepository.save(buildRoom(roomId, activePlayerId));
    await new DrizzlePostgresMatchRepository(connectionA.db).save(withHand);

    const results = await Promise.allSettled([
      serviceA.tradeCards(activePlayerId, matchId, randomUUID(), 0, ["a", "b", "c"]),
      serviceB.tradeCards(activePlayerId, matchId, randomUUID(), 0, ["a", "b", "c"]),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "STALE_REVISION" });

    const final = await new DrizzlePostgresMatchRepository(connectionA.db).findById(matchId);
    const finalActive = final!.players.find((p) => p.playerId === activePlayerId)!;
    // tradeIndex avançou exatamente uma vez (não duas) e o reforço foi creditado uma única vez.
    expect(final!.tradeIndex).toBe(1);
    expect(finalActive.hand).toEqual([]);
    expect(finalActive.cardCount).toBe(0);
    expect(finalActive.troopsToPlace).toBe(5 + 4); // reserva inicial (5, ver buildReinforcementReadyMatch) + 1ª troca (4)
    expect(final!.cardDiscardPile.map((c) => c.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("dois processos tentando encerrar o mesmo turno ao mesmo tempo (objetivo já cumprido): só um declara vitória, nunca os dois", async () => {
    const matchId = randomUUID();
    const roomId = randomUUID();
    const activePlayerId = randomUUID();
    const otherPlayerId = randomUUID();
    const seed = buildRedeploymentReadyMatchWithCompletedObjective(matchId, roomId, activePlayerId, otherPlayerId);
    await roomRepository.save(buildRoom(roomId, activePlayerId));
    await new DrizzlePostgresMatchRepository(connectionA.db).save(seed);

    // As DUAS "instâncias de servidor" tentam encerrar o MESMO turno (mesma revisão 0) ao
    // mesmo tempo — exatamente a corrida que a seção 16 exige nunca produzir dois vencedores.
    const results = await Promise.allSettled([
      serviceA.skipRedeployment(activePlayerId, matchId, randomUUID(), 0),
      serviceB.skipRedeployment(activePlayerId, matchId, randomUUID(), 0),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "STALE_REVISION" });

    const final = await new DrizzlePostgresMatchRepository(connectionA.db).findById(matchId);
    expect(final!.phase).toBe("GAME_OVER");
    expect(final!.winnerId).toBe(activePlayerId);
    expect(final!.victoryReason).toBe("OBJECTIVE");
    expect(final!.winningObjectiveId).toBe("M07");
    expect(final!.revision).toBe(1);
  });
});
