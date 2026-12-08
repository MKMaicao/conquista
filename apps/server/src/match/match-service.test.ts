import { randomUUID } from "node:crypto";
import {
  DEFAULT_ROOM_SETTINGS,
  ROOM_COLOR_IDS,
  type Card,
  type LobbyPlayer,
  type LobbyState,
  type MatchState,
} from "@conquista/shared";
import { loadMapDefinition } from "@conquista/map-schema";
import { OBJECTIVE_CATALOG, POST_CONQUEST_MAX_ADVANCE, postConquestAdvanceRange, type ObjectiveId } from "@conquista/game-engine";
import type { MatchObjective } from "@conquista/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchDomainError } from "./errors.js";
import { InMemoryMatchRepository } from "./match-repository.js";
import { MatchService } from "./match-service.js";

const CLASSIC_MAP = loadMapDefinition("classic");

/** Coloca 1 tropa extra em cada território do jogador (a reserva inicial é sempre igual à
 * quantidade de territórios recebidos, então isso a esgota exatamente) e confirma —
 * suficiente para os testes de ataque/remanejamento chegarem à fase de turno; não testa a
 * distribuição em si (já coberta acima). Espalhar (em vez de empilhar tudo num só
 * território) deixa TODOS os territórios com troopCount 2, dando vários candidatos
 * válidos de origem para os testes de ataque/remanejamento em vez de só um. */
async function completeInitialDistribution(
  service: MatchService,
  match: MatchState,
): Promise<MatchState> {
  let current = match;
  for (const player of match.players) {
    const owned = current.territories.filter((t) => t.ownerId === player.playerId);
    for (const territory of owned) {
      const remaining = current.players.find((p) => p.playerId === player.playerId)!.troopsToPlace;
      if (remaining <= 0) break;
      current = await service.placeInitialTroops(
        player.playerId,
        match.matchId,
        randomUUID(),
        current.revision,
        territory.territoryId,
        1,
      );
    }
    current = await service.confirmInitialDistribution(
      player.playerId,
      match.matchId,
      randomUUID(),
      current.revision,
    );
  }
  return current;
}

/** A partir do início do turno do jogador ativo, coloca toda a reserva livre (bônus
 * regional é improvável logo após uma distribuição aleatória, então não é tratado aqui) e
 * confirma, chegando à fase de ataque. */
async function completeReinforcementPhase(
  service: MatchService,
  matchId: string,
): Promise<MatchState> {
  let current = await service.getMatch(matchId);
  const activeId = current.activePlayerId!;
  let active = current.players.find((p) => p.playerId === activeId)!;

  // Bônus regional (raro logo após uma distribuição aleatória, mas não impossível com
  // poucos jogadores controlando mais território cada) só pode ir dentro da própria região.
  for (const [regionId, amount] of Object.entries(active.regionReinforcements)) {
    if (amount <= 0) continue;
    const regionTerritoryIds = new Set(CLASSIC_MAP.regionsById.get(regionId)?.territoryIds ?? []);
    const territory = current.territories.find(
      (t) => t.ownerId === activeId && regionTerritoryIds.has(t.territoryId),
    );
    if (!territory) continue;
    current = await service.placeReinforcement(activeId, matchId, randomUUID(), current.revision, territory.territoryId, amount);
    active = current.players.find((p) => p.playerId === activeId)!;
  }

  if (active.troopsToPlace > 0) {
    const owned = current.territories.find((t) => t.ownerId === activeId)!;
    current = await service.placeReinforcement(
      activeId,
      matchId,
      randomUUID(),
      current.revision,
      owned.territoryId,
      active.troopsToPlace,
    );
  }
  return service.confirmReinforcements(activeId, matchId, randomUUID(), current.revision);
}

/** Acha um par (origem do atacante, alvo inimigo) diretamente adjacente no mapa oficial,
 * com a origem tendo pelo menos 2 tropas — suficiente para iniciar um ataque válido. */
function findAttackablePair(
  match: MatchState,
  attackerId: string,
): { originId: string; targetId: string; targetOwnerId: string } {
  // Prioriza origens mais fortes primeiro: com ATTACKER_SWEEP_SEED, um 1v1 (a única
  // combinação forçada por uma origem com exatamente 2 tropas) é um empate — e empate
  // favorece a defesa —, então uma origem "fraca" nunca consegue conquistar nada com essa
  // seed. Origens com 3+ tropas podem usar 2-3 dados, que essa seed sempre vence.
  const candidates = [...match.territories]
    .filter((t) => t.ownerId === attackerId && t.troopCount >= 2)
    .sort((a, b) => b.troopCount - a.troopCount);
  for (const origin of candidates) {
    const territory = CLASSIC_MAP.territoriesById.get(origin.territoryId);
    if (!territory) continue;
    for (const neighbor of territory.neighbors) {
      const target = match.territories.find((t) => t.territoryId === neighbor.territoryId);
      if (target?.ownerId && target.ownerId !== attackerId) {
        return { originId: origin.territoryId, targetId: target.territoryId, targetOwnerId: target.ownerId };
      }
    }
  }
  throw new Error("Nenhum par atacável encontrado — ajuste a seed do teste");
}

/** Retorna uma cópia da partida com as contagens de tropas dos territórios informados
 * sobrescritas — usado para forçar cenários de combate exatos (ex.: "origem com 4 tropas
 * contra alvo com 3") sem depender de uma seed que produza essa distribuição por acaso. Só
 * mexe em territórios, preservando dono e todo o resto do estado; quem chama ainda precisa
 * `repository.save()` o resultado (é um atalho de MONTAGEM de cenário de teste, não uma ação
 * de jogo real). */
function forceTroopCounts(match: MatchState, troopCountByTerritoryId: Record<string, number>): MatchState {
  return {
    ...match,
    territories: match.territories.map((t) =>
      t.territoryId in troopCountByTerritoryId ? { ...t, troopCount: troopCountByTerritoryId[t.territoryId]! } : t,
    ),
  };
}

/** Sobrescreve a mão de um jogador (e, opcionalmente, o monte/descarte/índice de troca da
 * partida) — mesmo atalho de MONTAGEM de cenário já usado por `forceTroopCounts` para
 * territórios, aqui para cartas (Fase 6). Quem chama ainda precisa `repository.save()` o
 * resultado. */
function forcePlayerHand(
  match: MatchState,
  playerId: string,
  hand: Card[],
  overrides: Partial<Pick<MatchState, "cardDeck" | "cardDiscardPile" | "tradeIndex">> = {},
): MatchState {
  return {
    ...match,
    players: match.players.map((p) =>
      p.playerId === playerId ? { ...p, hand, cardCount: hand.length } : p,
    ),
    ...overrides,
  };
}

function card(id: string, symbol: Card["symbol"]): Card {
  return { id, symbol };
}

/** Acha dois territórios do próprio jogador diretamente adjacentes entre si (caminho de
 * comprimento 1, sempre válido para remanejamento) — territórios do mesmo jogador logo
 * após a distribuição inicial ficam espalhados aleatoriamente pelo mapa, então nem sempre
 * há um caminho entre dois territórios próprios quaisquer. */
function findOwnedAdjacentPair(
  match: MatchState,
  playerId: string,
): { originId: string; destinationId: string } | undefined {
  for (const origin of match.territories) {
    if (origin.ownerId !== playerId || origin.troopCount < 2) continue;
    const territory = CLASSIC_MAP.territoriesById.get(origin.territoryId);
    if (!territory) continue;
    for (const neighbor of territory.neighbors) {
      const destination = match.territories.find((t) => t.territoryId === neighbor.territoryId);
      if (destination?.ownerId === playerId) {
        return { originId: origin.territoryId, destinationId: destination.territoryId };
      }
    }
  }
  return undefined;
}

/** Seed cujos resultados de dados foram verificados manualmente (ver docs/DECISIONS.md):
 * o atacante vence todos os pares comparados em qualquer combinação de dados (2v1, 2v2,
 * 3v1, 3v2, 3v3), exceto 1v1, onde há empate — e empate favorece a defesa (o atacante
 * perde a tropa). Não é uma seed "sortuda" descoberta por acaso: foi buscada
 * propositalmente para dar testes determinísticos de conquista e de derrota do atacante. */
const ATTACKER_SWEEP_SEED = 5;

function buildRoom(playerCount: number, overrides: Partial<LobbyState> = {}): LobbyState {
  const players: LobbyPlayer[] = Array.from({ length: playerCount }, (_, i) => ({
    id: `player-${i + 1}`,
    nickname: `Jogador ${i + 1}`,
    avatarId: "avatar-01",
    seat: i + 1,
    colorId: ROOM_COLOR_IDS[i] ?? null,
    role: i === 0 ? "HOST" : "PLAYER",
    status: "CONNECTED",
    ready: true,
  }));

  return {
    roomId: randomUUID(),
    roomCode: "ABC123",
    revision: playerCount,
    hostPlayerId: "player-1",
    visibility: "PUBLIC",
    players,
    closedSeats: [],
    selectedMapId: "classic",
    settings: DEFAULT_ROOM_SETTINGS,
    ...overrides,
  };
}

describe("MatchService.createMatch", () => {
  it.each([2, 4, 8])("distribui o mapa de forma justa para %d jogadores", async (playerCount) => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(playerCount);

    const match = await service.createMatch(room, { randomSeed: 42 });

    expect(match.phase).toBe("INITIAL_DISTRIBUTION");
    expect(match.revision).toBe(0);
    expect(match.players).toHaveLength(playerCount);
    expect(new Set(match.turnOrder)).toEqual(new Set(room.players.map((p) => p.id)));

    expect(match.territories).toHaveLength(CLASSIC_MAP.baseTerritoryCount);
    expect(match.territories.every((t) => t.troopCount === 1)).toBe(true);

    const counts = match.players.map((p) => p.troopsToPlace);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(CLASSIC_MAP.baseTerritoryCount);

    expect(match.log).toHaveLength(1);
    expect(match.log[0]?.type).toBe("MATCH_STARTED");
  });

  it("inclui os territórios da Antártida quando antarcticaEnabled está ligado", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(4, { settings: { ...DEFAULT_ROOM_SETTINGS, antarcticaEnabled: true } });

    const match = await service.createMatch(room, { randomSeed: 1 });

    expect(match.territories).toHaveLength(CLASSIC_MAP.territoryCount);
  });

  it("rejeita criar uma segunda partida para a mesma sala", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(3);
    await service.createMatch(room, { randomSeed: 1 });

    await expect(service.createMatch(room, { randomSeed: 2 })).rejects.toMatchObject({
      code: "MATCH_ALREADY_EXISTS",
    });
  });

  it("rejeita criar partida com menos de dois participantes sentados", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(1);
    await expect(service.createMatch(room, { randomSeed: 1 })).rejects.toThrow(MatchDomainError);
  });

  it("atribui uma cor de reserva a jogadores que ficaram prontos sem escolher cor", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(3, {
      players: [
        { id: "player-1", nickname: "A", avatarId: "a", seat: 1, colorId: null, role: "HOST", status: "CONNECTED", ready: true },
        { id: "player-2", nickname: "B", avatarId: "a", seat: 2, colorId: "cyan", role: "PLAYER", status: "CONNECTED", ready: true },
        { id: "player-3", nickname: "C", avatarId: "a", seat: 3, colorId: null, role: "PLAYER", status: "CONNECTED", ready: true },
      ],
    });

    const match = await service.createMatch(room, { randomSeed: 7 });

    const colors = match.players.map((p) => p.colorId);
    expect(new Set(colors).size).toBe(3);
    expect(colors).not.toContain(null);
  });

  it("é reprodutível com a mesma seed", async () => {
    const roomA = buildRoom(4);
    const roomB = { ...roomA, roomId: randomUUID() };
    const serviceA = new MatchService(new InMemoryMatchRepository());
    const serviceB = new MatchService(new InMemoryMatchRepository());

    const matchA = await serviceA.createMatch(roomA, { randomSeed: 99 });
    const matchB = await serviceB.createMatch(roomB, { randomSeed: 99 });

    expect(matchA.turnOrder).toEqual(matchB.turnOrder);
    expect(matchA.territories.map((t) => [t.territoryId, t.ownerId])).toEqual(
      matchB.territories.map((t) => [t.territoryId, t.ownerId]),
    );
  });
});

describe("MatchService — distribuição inicial (colocar tropas e confirmar)", () => {
  async function setUp(playerCount = 2) {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(playerCount);
    const match = await service.createMatch(room, { randomSeed: 5 });
    return { service, match };
  }

  it("coloca tropas em território próprio e reduz a reserva", async () => {
    const { service, match } = await setUp();
    const player = match.players[0]!;
    const territory = match.territories.find((t) => t.ownerId === player.playerId)!;

    const updated = await service.placeInitialTroops(
      player.playerId,
      match.matchId,
      randomUUID(),
      match.revision,
      territory.territoryId,
      1,
    );

    const updatedPlayer = updated.players.find((p) => p.playerId === player.playerId)!;
    const updatedTerritory = updated.territories.find(
      (t) => t.territoryId === territory.territoryId,
    )!;
    expect(updatedPlayer.troopsToPlace).toBe(player.troopsToPlace - 1);
    expect(updatedTerritory.troopCount).toBe(territory.troopCount + 1);
    expect(updated.revision).toBe(match.revision + 1);
  });

  it("rejeita colocar tropas em território de outro jogador", async () => {
    const { service, match } = await setUp();
    const [me, other] = match.players;
    const enemyTerritory = match.territories.find((t) => t.ownerId === other!.playerId)!;

    await expect(
      service.placeInitialTroops(
        me!.playerId,
        match.matchId,
        randomUUID(),
        match.revision,
        enemyTerritory.territoryId,
        1,
      ),
    ).rejects.toMatchObject({ code: "NOT_YOUR_TERRITORY" });
  });

  it("rejeita colocar mais tropas do que a reserva", async () => {
    const { service, match } = await setUp();
    const player = match.players[0]!;
    const territory = match.territories.find((t) => t.ownerId === player.playerId)!;

    await expect(
      service.placeInitialTroops(
        player.playerId,
        match.matchId,
        randomUUID(),
        match.revision,
        territory.territoryId,
        player.troopsToPlace + 1,
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_RESERVE" });
  });

  it("rejeita revisão desatualizada e ação duplicada", async () => {
    const { service, match } = await setUp();
    const player = match.players[0]!;
    const territory = match.territories.find((t) => t.ownerId === player.playerId)!;
    const actionId = randomUUID();

    await service.placeInitialTroops(player.playerId, match.matchId, actionId, match.revision, territory.territoryId, 1);

    await expect(
      service.placeInitialTroops(player.playerId, match.matchId, randomUUID(), match.revision, territory.territoryId, 1),
    ).rejects.toMatchObject({ code: "STALE_REVISION" });

    await expect(
      service.placeInitialTroops(player.playerId, match.matchId, actionId, match.revision, territory.territoryId, 1),
    ).rejects.toThrow();
  });

  it("dois comandos concorrentes com a mesma expectedRevision não aplicam os dois nem perdem a mudança um do outro", async () => {
    // Sem serialização por partida, duas chamadas disparadas ao mesmo tempo (sem aguardar uma
    // pela outra) interlaçam entre os `await`s de `getMatch`/`guardMutation`/`save`: ambas leem a
    // MESMA revisão, ambas passam pela checagem (que só compara em memória), e a que grava por
    // último sobrescreve o snapshot inteiro da partida com base na sua própria leitura ANTIGA —
    // apagando silenciosamente a mudança da primeira ("lost update"), mesmo as duas tendo
    // expectedRevision correto no momento em que leram. Bug real encontrado e corrigido no gate
    // da Fase 5 (ver docs/DECISIONS.md) — este teste existe para não deixar a serialização em
    // `withMatchLock` regredir silenciosamente.
    const { service, match } = await setUp();
    const player = match.players[0]!;
    const ownedTerritories = match.territories.filter((t) => t.ownerId === player.playerId);
    expect(ownedTerritories.length).toBeGreaterThanOrEqual(2);
    const territoryA = ownedTerritories[0]!;
    const territoryB = ownedTerritories[1]!;

    const results = await Promise.allSettled([
      service.placeInitialTroops(player.playerId, match.matchId, randomUUID(), match.revision, territoryA.territoryId, 1),
      service.placeInitialTroops(player.playerId, match.matchId, randomUUID(), match.revision, territoryB.territoryId, 1),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "STALE_REVISION" });

    const finalMatch = await service.getMatch(match.matchId);
    const finalPlayer = finalMatch.players.find((p) => p.playerId === player.playerId)!;
    expect(finalPlayer.troopsToPlace).toBe(player.troopsToPlace - 1);
    expect(finalPlayer.troopsToPlace).toBeGreaterThanOrEqual(0);

    // Exatamente UM dos dois territórios ganhou a tropa extra — nenhuma tropa "sumiu" nem foi
    // duplicada, e nenhum território ficou com contagem negativa.
    const finalA = finalMatch.territories.find((t) => t.territoryId === territoryA.territoryId)!;
    const finalB = finalMatch.territories.find((t) => t.territoryId === territoryB.territoryId)!;
    const gains = [finalA.troopCount - territoryA.troopCount, finalB.troopCount - territoryB.troopCount];
    expect(gains.sort()).toEqual([0, 1]);
    expect(finalA.troopCount).toBeGreaterThanOrEqual(0);
    expect(finalB.troopCount).toBeGreaterThanOrEqual(0);
  });

  it("rejeita confirmar com reserva ainda não distribuída", async () => {
    const { service, match } = await setUp();
    const player = match.players[0]!;
    await expect(
      service.confirmInitialDistribution(player.playerId, match.matchId, randomUUID(), match.revision),
    ).rejects.toMatchObject({ code: "INVALID_PAYLOAD" });
  });

  it("avança para TURN_REINFORCEMENT quando todos confirmam e capitais estão desligadas", async () => {
    const { service, match } = await setUp(2);
    let current = match;
    for (const player of match.players) {
      const owned = current.territories.filter((t) => t.ownerId === player.playerId);
      let revision = current.revision;
      for (const territory of owned) {
        current = await service.placeInitialTroops(
          player.playerId,
          match.matchId,
          randomUUID(),
          revision,
          territory.territoryId,
          1,
        );
        revision = current.revision;
      }
      current = await service.confirmInitialDistribution(
        player.playerId,
        match.matchId,
        randomUUID(),
        current.revision,
      );
    }
    expect(current.phase).toBe("TURN_REINFORCEMENT");
    expect(current.log.some((e) => e.type === "INITIAL_DISTRIBUTION_COMPLETED")).toBe(true);
  });

  it("avança para CAPITAL_SELECTION quando todos confirmam e capitais estão ligadas", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2, { settings: { ...DEFAULT_ROOM_SETTINGS, capitalsEnabled: true } });
    const match = await service.createMatch(room, { randomSeed: 3 });

    let current = match;
    for (const player of match.players) {
      const owned = current.territories.filter((t) => t.ownerId === player.playerId);
      let revision = current.revision;
      for (const territory of owned) {
        current = await service.placeInitialTroops(player.playerId, match.matchId, randomUUID(), revision, territory.territoryId, 1);
        revision = current.revision;
      }
      current = await service.confirmInitialDistribution(player.playerId, match.matchId, randomUUID(), current.revision);
    }
    expect(current.phase).toBe("CAPITAL_SELECTION");
  });

  it("rejeita confirmar duas vezes", async () => {
    const { service, match } = await setUp();
    const player = match.players[0]!;
    const owned = match.territories.filter((t) => t.ownerId === player.playerId);
    let current = match;
    for (const territory of owned) {
      current = await service.placeInitialTroops(player.playerId, match.matchId, randomUUID(), current.revision, territory.territoryId, 1);
    }
    current = await service.confirmInitialDistribution(player.playerId, match.matchId, randomUUID(), current.revision);

    await expect(
      service.confirmInitialDistribution(player.playerId, match.matchId, randomUUID(), current.revision),
    ).rejects.toMatchObject({ code: "ALREADY_CONFIRMED" });
  });
});

describe("MatchService — timeout de preparação (120s) e distribuição automática de AFK", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("distribui automaticamente a reserva de quem não confirmou a tempo, priorizando territórios com menos tropas", async () => {
    const service = new MatchService(new InMemoryMatchRepository(), { distributionTimeoutMs: 1_000 });
    const onAutoResolved = vi.fn();
    service.setAutoResolvedListener(onAutoResolved);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 11 });

    await vi.advanceTimersByTimeAsync(1_001);

    const finalMatch = await service.getMatch(match.matchId);
    expect(finalMatch.players.every((p) => p.hasConfirmedInitialDistribution)).toBe(true);
    expect(finalMatch.players.every((p) => p.status === "AFK")).toBe(true);
    expect(onAutoResolved).toHaveBeenCalledTimes(1);
    expect(finalMatch.log.some((e) => e.type === "AFK_AUTO_DISTRIBUTION")).toBe(true);

    // Fase 5: com todos AFK ao final da preparação, o servidor já inicia o primeiro turno
    // (turnOrder[0]) mesmo que esse jogador também esteja ausente — sem isso, o pulo
    // automático entre jogadores ausentes recursaria pra sempre. O outro jogador continua
    // com reserva zerada, esperando a própria vez.
    expect(finalMatch.phase).toBe("TURN_REINFORCEMENT");
    expect(finalMatch.activePlayerId).toBe(finalMatch.turnOrder[0]);
    const active = finalMatch.players.find((p) => p.playerId === finalMatch.activePlayerId)!;
    const waiting = finalMatch.players.find((p) => p.playerId !== finalMatch.activePlayerId)!;
    expect(active.troopsToPlace).toBeGreaterThan(0);
    expect(waiting.troopsToPlace).toBe(0);

    // Cada território do jogador recebeu no máximo 1 tropa extra (reserva == número de
    // territórios), então a distribuição automática nivela tudo em exatamente 2 tropas.
    for (const territory of finalMatch.territories) {
      expect(territory.troopCount).toBe(2);
    }
  });

  it("não reatribui automaticamente quem já confirmou antes do prazo", async () => {
    const service = new MatchService(new InMemoryMatchRepository(), { distributionTimeoutMs: 1_000 });
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 13 });

    const [confirmedPlayer, stragglerPlayer] = match.players;
    let current = match;
    for (const territory of current.territories.filter((t) => t.ownerId === confirmedPlayer!.playerId)) {
      current = await service.placeInitialTroops(confirmedPlayer!.playerId, match.matchId, randomUUID(), current.revision, territory.territoryId, 1);
    }
    current = await service.confirmInitialDistribution(confirmedPlayer!.playerId, match.matchId, randomUUID(), current.revision);

    await vi.advanceTimersByTimeAsync(1_001);

    const finalMatch = await service.getMatch(match.matchId);
    const confirmed = finalMatch.players.find((p) => p.playerId === confirmedPlayer!.playerId)!;
    const straggler = finalMatch.players.find((p) => p.playerId === stragglerPlayer!.playerId)!;
    expect(confirmed.status).toBe("CONNECTED");
    expect(straggler.status).toBe("AFK");
  });

  it("cancela o temporizador quando todos confirmam antes do prazo", async () => {
    const service = new MatchService(new InMemoryMatchRepository(), { distributionTimeoutMs: 1_000 });
    const onAutoResolved = vi.fn();
    service.setAutoResolvedListener(onAutoResolved);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 17 });

    let current = match;
    for (const player of match.players) {
      for (const territory of current.territories.filter((t) => t.ownerId === player.playerId)) {
        current = await service.placeInitialTroops(player.playerId, match.matchId, randomUUID(), current.revision, territory.territoryId, 1);
      }
      current = await service.confirmInitialDistribution(player.playerId, match.matchId, randomUUID(), current.revision);
    }

    await vi.advanceTimersByTimeAsync(5_000);
    expect(onAutoResolved).not.toHaveBeenCalled();
  });
});

describe("MatchService — Fase 5: reforço de turno", () => {
  it("inicia o primeiro turno com reforço base calculado e fase TURN_REINFORCEMENT", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(4);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const afterDistribution = await completeInitialDistribution(service, match);

    expect(afterDistribution.phase).toBe("TURN_REINFORCEMENT");
    expect(afterDistribution.activePlayerId).toBe(afterDistribution.turnOrder[0]);
    expect(afterDistribution.turnNumber).toBe(1);
    expect(afterDistribution.turnDeadline).not.toBeNull();
    const active = afterDistribution.players.find((p) => p.playerId === afterDistribution.activePlayerId)!;
    expect(active.troopsToPlace).toBeGreaterThanOrEqual(3); // MIN_BASE_REINFORCEMENTS
  });

  it("coloca reforço em território próprio e avança para TURN_ATTACK ao confirmar com reserva zerada", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const afterDistribution = await completeInitialDistribution(service, match);
    const updated = await completeReinforcementPhase(service, match.matchId);

    expect(updated.phase).toBe("TURN_ATTACK");
    const active = updated.players.find((p) => p.playerId === afterDistribution.activePlayerId)!;
    expect(active.troopsToPlace).toBe(0);
  });

  it("rejeita colocar reforço em território alheio", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const afterDistribution = await completeInitialDistribution(service, match);
    const activeId = afterDistribution.activePlayerId!;
    const enemyTerritory = afterDistribution.territories.find((t) => t.ownerId !== activeId)!;

    await expect(
      service.placeReinforcement(activeId, match.matchId, randomUUID(), afterDistribution.revision, enemyTerritory.territoryId, 1),
    ).rejects.toMatchObject({ code: "NOT_YOUR_TERRITORY" });
  });

  it("rejeita reforço de quem não é o jogador da vez", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const afterDistribution = await completeInitialDistribution(service, match);
    const waitingId = afterDistribution.players.find((p) => p.playerId !== afterDistribution.activePlayerId)!.playerId;
    const ownTerritory = afterDistribution.territories.find((t) => t.ownerId === waitingId)!;

    await expect(
      service.placeReinforcement(waitingId, match.matchId, randomUUID(), afterDistribution.revision, ownTerritory.territoryId, 1),
    ).rejects.toMatchObject({ code: "NOT_YOUR_TURN" });
  });

  it("rejeita colocar mais tropas do que a reserva disponível", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const afterDistribution = await completeInitialDistribution(service, match);
    const activeId = afterDistribution.activePlayerId!;
    const active = afterDistribution.players.find((p) => p.playerId === activeId)!;
    const ownTerritory = afterDistribution.territories.find((t) => t.ownerId === activeId)!;

    await expect(
      service.placeReinforcement(activeId, match.matchId, randomUUID(), afterDistribution.revision, ownTerritory.territoryId, active.troopsToPlace + 1),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_RESERVE" });
  });

  it("rejeita confirmar reforço com reserva ainda não distribuída", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const afterDistribution = await completeInitialDistribution(service, match);
    const activeId = afterDistribution.activePlayerId!;

    await expect(
      service.confirmReinforcements(activeId, match.matchId, randomUUID(), afterDistribution.revision),
    ).rejects.toMatchObject({ code: "INVALID_PAYLOAD" });
  });
});

describe("MatchService — Fase 5: ataque e conquista", () => {
  async function setupAttackReady(playerCount: number, seed: number) {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(playerCount);
    const match = await service.createMatch(room, { randomSeed: seed });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    return { service, match, afterReinforcement };
  }

  it("valida origem e destino: rejeita atacar a partir de território alheio", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const enemyTerritory = afterReinforcement.territories.find((t) => t.ownerId !== afterReinforcement.activePlayerId)!;
    const ownTerritory = afterReinforcement.territories.find((t) => t.ownerId === afterReinforcement.activePlayerId)!;

    await expect(
      service.attack(afterReinforcement.activePlayerId!, match.matchId, randomUUID(), afterReinforcement.revision, enemyTerritory.territoryId, ownTerritory.territoryId),
    ).rejects.toMatchObject({ code: "NOT_YOUR_TERRITORY" });
  });

  it("rejeita atacar território próprio", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const { originId } = findAttackablePair(afterReinforcement, afterReinforcement.activePlayerId!);
    const anotherOwn = afterReinforcement.territories.find(
      (t) => t.ownerId === afterReinforcement.activePlayerId && t.territoryId !== originId,
    );
    if (!anotherOwn) return; // mapa pequeno demais para este cenário nesta seed; não é o foco do teste

    await expect(
      service.attack(afterReinforcement.activePlayerId!, match.matchId, randomUUID(), afterReinforcement.revision, originId, anotherOwn.territoryId),
    ).rejects.toMatchObject({ code: "NOT_YOUR_TERRITORY" });
  });

  it("rejeita atacar território não adjacente", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const origin = afterReinforcement.territories.find((t) => t.ownerId === activeId && t.troopCount >= 2)!;
    const originNeighborIds = new Set(CLASSIC_MAP.territoriesById.get(origin.territoryId)!.neighbors.map((n) => n.territoryId));
    const nonAdjacentEnemy = afterReinforcement.territories.find(
      (t) => t.ownerId && t.ownerId !== activeId && !originNeighborIds.has(t.territoryId),
    )!;

    await expect(
      service.attack(activeId, match.matchId, randomUUID(), afterReinforcement.revision, origin.territoryId, nonAdjacentEnemy.territoryId),
    ).rejects.toMatchObject({ code: "NOT_ADJACENT" });
  });

  it("rejeita atacar com menos de duas tropas na origem", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    // Território recém-distribuído: garante 1 tropa só forçando um remanejamento não é
    // trivial aqui, então testamos via um território com troopCount real de 1 se existir.
    const singleTroopOwn = afterReinforcement.territories.find((t) => t.ownerId === activeId && t.troopCount === 1);
    if (!singleTroopOwn) return; // toda a reserva foi empilhada num só território nesta seed

    const territory = CLASSIC_MAP.territoriesById.get(singleTroopOwn.territoryId)!;
    const enemyNeighbor = territory.neighbors
      .map((n) => afterReinforcement.territories.find((t) => t.territoryId === n.territoryId))
      .find((t) => t?.ownerId && t.ownerId !== activeId);
    if (!enemyNeighbor) return;

    await expect(
      service.attack(activeId, match.matchId, randomUUID(), afterReinforcement.revision, singleTroopOwn.territoryId, enemyNeighbor.territoryId),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_TROOPS" });
    void originId;
    void targetId;
  });

  it("resolve uma rolagem aplicando baixas simultâneas dos dois lados", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    const originBefore = afterReinforcement.territories.find((t) => t.territoryId === originId)!;
    const targetBefore = afterReinforcement.territories.find((t) => t.territoryId === targetId)!;

    const result = await service.attack(
      activeId, match.matchId, randomUUID(), afterReinforcement.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED },
    );

    const originAfter = result.match.territories.find((t) => t.territoryId === originId)!;
    expect(originAfter.troopCount).toBe(originBefore.troopCount - result.roll.attackerLosses);
    expect(result.match.revision).toBe(afterReinforcement.revision + 1);
    const attackLogEntry = result.match.log.find((e) => e.type === "ATTACK_RESOLVED")!;
    expect(attackLogEntry).toBeDefined();
    // Iteração 5.8: o HUD compacto esconde os dados por padrão (popover "Ver dados") — o log
    // precisa continuar registrando o resultado COMPLETO da rolagem, não só as baixas agregadas.
    for (const die of result.roll.attackerDice) expect(attackLogEntry.message).toContain(String(die));
    for (const die of result.roll.defenderDice) expect(attackLogEntry.message).toContain(String(die));

    if (!result.conquered) {
      const targetAfter = result.match.territories.find((t) => t.territoryId === targetId)!;
      expect(targetAfter.troopCount).toBe(Math.max(0, targetBefore.troopCount - result.roll.defenderLosses));
      expect(targetAfter.ownerId).toBe(targetBefore.ownerId);
    }
  });

  it("empate no 1v1 favorece a defesa: atacante perde a tropa, defensor não perde nada", async () => {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    // Força exatamente 2 tropas na origem (1 dado automático) e 1 no alvo (1 dado automático)
    // — com ATTACKER_SWEEP_SEED, um 1v1 é sempre empate, e empate favorece a defesa.
    const forced = forceTroopCounts(afterReinforcement, { [originId]: 2, [targetId]: 1 });
    await repository.save(forced);

    const result = await service.attack(
      activeId, match.matchId, randomUUID(), forced.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED },
    );

    expect(result.roll.attackerDice).toHaveLength(1);
    expect(result.roll.defenderDice).toHaveLength(1);
    expect(result.roll.attackerLosses).toBe(1);
    expect(result.roll.defenderLosses).toBe(0);
    expect(result.conquered).toBe(false);
    const originAfter = result.match.territories.find((t) => t.territoryId === originId)!;
    const targetAfter = result.match.territories.find((t) => t.territoryId === targetId)!;
    expect(originAfter.troopCount).toBe(1);
    expect(targetAfter.troopCount).toBe(1);
  });

  describe("dados automáticos (Iteração 5.5): quantidade sempre calculada pelo servidor", () => {
    /** Recalcula as baixas esperadas a partir dos dados REAIS devolvidos pelo servidor (nunca
     * prevê o resultado de antemão) — cada teste abaixo existe para confirmar a QUANTIDADE de
     * dados usada em cada combinação de tropas, não para reafirmar a matemática de combate (já
     * coberta em `resolveBattleRoll`, no game-engine). */
    function expectedLossesFromDice(attackerDice: number[], defenderDice: number[]) {
      const pairs = Math.min(attackerDice.length, defenderDice.length);
      let attackerLosses = 0;
      let defenderLosses = 0;
      for (let i = 0; i < pairs; i += 1) {
        if (attackerDice[i]! > defenderDice[i]!) defenderLosses += 1;
        else attackerLosses += 1;
      }
      return { attackerLosses, defenderLosses };
    }

    async function attackWithForcedTroops(originTroops: number, targetTroops: number) {
      const repository = new InMemoryMatchRepository();
      const service = new MatchService(repository);
      const room = buildRoom(2);
      const match = await service.createMatch(room, { randomSeed: 3 });
      await completeInitialDistribution(service, match);
      const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
      const activeId = afterReinforcement.activePlayerId!;
      const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
      const forced = forceTroopCounts(afterReinforcement, { [originId]: originTroops, [targetId]: targetTroops });
      await repository.save(forced);
      const result = await service.attack(activeId, match.matchId, randomUUID(), forced.revision, originId, targetId, {
        randomSeed: ATTACKER_SWEEP_SEED,
      });
      return result;
    }

    it.each([
      { label: "1 dado de ataque contra 1 de defesa", originTroops: 2, targetTroops: 1, attackerDice: 1, defenderDice: 1 },
      { label: "1 dado de ataque contra 3 de defesa", originTroops: 2, targetTroops: 3, attackerDice: 1, defenderDice: 3 },
      { label: "2 dados de ataque contra 3 de defesa", originTroops: 3, targetTroops: 3, attackerDice: 2, defenderDice: 3 },
      { label: "3 dados de ataque contra 1 de defesa", originTroops: 4, targetTroops: 1, attackerDice: 3, defenderDice: 1 },
      { label: "3 dados de ataque contra 2 de defesa", originTroops: 4, targetTroops: 2, attackerDice: 3, defenderDice: 2 },
      { label: "3 dados de ataque contra 3 de defesa", originTroops: 4, targetTroops: 3, attackerDice: 3, defenderDice: 3 },
    ])("$label", async ({ originTroops, targetTroops, attackerDice, defenderDice }) => {
      const result = await attackWithForcedTroops(originTroops, targetTroops);
      expect(result.roll.attackerDice).toHaveLength(attackerDice);
      expect(result.roll.defenderDice).toHaveLength(defenderDice);
      const expected = expectedLossesFromDice(result.roll.attackerDice, result.roll.defenderDice);
      expect(result.roll.attackerLosses).toBe(expected.attackerLosses);
      expect(result.roll.defenderLosses).toBe(expected.defenderLosses);
    });

    it("rejeita ataque de uma origem com apenas 1 tropa (nem chega a calcular dados)", async () => {
      const repository = new InMemoryMatchRepository();
      const service = new MatchService(repository);
      const room = buildRoom(2);
      const match = await service.createMatch(room, { randomSeed: 3 });
      await completeInitialDistribution(service, match);
      const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
      const activeId = afterReinforcement.activePlayerId!;
      const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
      const forced = forceTroopCounts(afterReinforcement, { [originId]: 1 });
      await repository.save(forced);

      await expect(
        service.attack(activeId, match.matchId, randomUUID(), forced.revision, originId, targetId),
      ).rejects.toMatchObject({ code: "INSUFFICIENT_TROOPS" });
    });

    it("um payload de ataque não tem campo de quantidade de dados — o TypeScript nem permite passar um", async () => {
      // Prova em nível de tipo/assinatura: `attack()` não aceita mais um parâmetro de
      // quantidade de dados depois de `targetTerritoryId` (o único parâmetro extra é
      // `options: { randomSeed?: number }`, usado só para determinismo em teste). A validação
      // de que um `attackerDiceCount` vindo de um payload bruto (fora do TypeScript, ex.: um
      // cliente desatualizado falando com o socket diretamente) é ignorado com segurança está
      // em `packages/shared/src/match/actions.test.ts`.
      const result = await attackWithForcedTroops(4, 3);
      expect(result.roll.attackerDice).toHaveLength(3);
    });

    it.each(["CONNECTED", "AFK", "DISCONNECTED", "ABANDONED"] as const)(
      "defesa automática usa o máximo de dados permitido independente do status do defensor (%s)",
      async (defenderStatus) => {
        const repository = new InMemoryMatchRepository();
        const service = new MatchService(repository);
        const room = buildRoom(2);
        const match = await service.createMatch(room, { randomSeed: 3 });
        await completeInitialDistribution(service, match);
        const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
        const activeId = afterReinforcement.activePlayerId!;
        const defenderId = afterReinforcement.players.find((p) => p.playerId !== activeId)!.playerId;
        const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
        const forced: MatchState = {
          ...forceTroopCounts(afterReinforcement, { [originId]: 4, [targetId]: 3 }),
          players: afterReinforcement.players.map((p) => (p.playerId === defenderId ? { ...p, status: defenderStatus } : p)),
        };
        await repository.save(forced);

        const result = await service.attack(activeId, match.matchId, randomUUID(), forced.revision, originId, targetId, {
          randomSeed: ATTACKER_SWEEP_SEED,
        });

        // 3 tropas no alvo → 3 dados de defesa, sempre — a automação nunca lê `player.status`.
        expect(result.roll.defenderDice).toHaveLength(3);
      },
    );
  });

  it("conquista transfere a posse, zera o alvo e cria pendingConquest com min/max corretos", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    // Repete a rolagem-varredura até zerar o alvo (com a seed determinística, cada rolagem
    // é uma vitória total do atacante — o número de rolagens necessárias depende só de
    // quantas tropas o alvo tinha).
    let current = afterReinforcement;
    let result;
    let guard = 0;
    do {
      result = await service.attack(
        activeId, match.matchId, randomUUID(), current.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED },
      );
      current = result.match;
      guard += 1;
    } while (!result.conquered && guard < 10);

    expect(result.conquered).toBe(true);
    const target = current.territories.find((t) => t.territoryId === targetId)!;
    expect(target.ownerId).toBe(activeId);
    expect(target.troopCount).toBe(0);
    expect(current.pendingConquest).toMatchObject({ originTerritoryId: originId, conqueredTerritoryId: targetId, minTroops: 1 });
    expect(current.pendingConquest!.maxTroops).toBeGreaterThanOrEqual(1);
    expect(current.log.some((e) => e.type === "TERRITORY_CONQUERED")).toBe(true);
  });

  it("bloqueia novos ataques enquanto houver conquista pendente de movimentação", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    let current = afterReinforcement;
    let result;
    let guard = 0;
    do {
      result = await service.attack(activeId, match.matchId, randomUUID(), current.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED });
      current = result.match;
      guard += 1;
    } while (!result.conquered && guard < 10);
    expect(result.conquered).toBe(true);

    await expect(
      service.attack(activeId, match.matchId, randomUUID(), current.revision, originId, targetId),
    ).rejects.toMatchObject({ code: "PENDING_CONQUEST_MOVE" });
  });

  it("movimentação pós-conquista: valida o intervalo e move as tropas corretamente", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    let current = afterReinforcement;
    let result;
    let guard = 0;
    do {
      result = await service.attack(activeId, match.matchId, randomUUID(), current.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED });
      current = result.match;
      guard += 1;
    } while (!result.conquered && guard < 10);
    const { maxTroops } = current.pendingConquest!;
    // Iteração 5.7: o teto do avanço pós-conquista é min(4, tropas da origem - 1) — com uma
    // origem forte (bem mais que 5 tropas), maxTroops trava em 4 bem antes de esvaziar a
    // origem, então "mover maxTroops" não deixa mais necessariamente só 1 tropa para trás.
    const originBeforeMove = current.territories.find((t) => t.territoryId === originId)!;

    await expect(
      service.postConquestMove(activeId, match.matchId, randomUUID(), current.revision, maxTroops + 1),
    ).rejects.toMatchObject({ code: "INVALID_TROOP_COUNT" });

    const moved = await service.postConquestMove(activeId, match.matchId, randomUUID(), current.revision, maxTroops);
    expect(moved.pendingConquest).toBeNull();
    const origin = moved.territories.find((t) => t.territoryId === originId)!;
    const target = moved.territories.find((t) => t.territoryId === targetId)!;
    expect(origin.troopCount).toBe(originBeforeMove.troopCount - maxTroops);
    expect(target.troopCount).toBe(maxTroops);
  });

  it("elimina o defensor ao perder o último território e declara vitória quando só sobra um jogador (2 jogadores)", async () => {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const defenderId = afterReinforcement.players.find((p) => p.playerId !== activeId)!.playerId;
    const pair = findAttackablePair(afterReinforcement, activeId);

    // Em vez de simular uma campanha território por território (frágil e lento, sem testar
    // nada além da conquista simples já coberta acima), monta diretamente o cenário do
    // último território do defensor: só resta `pair.targetId`, com 1 tropa, adjacente a um
    // território forte do atacante — e ataca uma vez para verificar eliminação + vitória.
    const contrived: MatchState = {
      ...afterReinforcement,
      territories: afterReinforcement.territories.map((t) => {
        if (t.territoryId === pair.targetId) return { ...t, troopCount: 1 };
        if (t.territoryId === pair.originId) return { ...t, troopCount: 3 };
        if (t.ownerId === defenderId) return { ...t, ownerId: activeId };
        return t;
      }),
    };
    await repository.save(contrived);

    const result = await service.attack(
      activeId, match.matchId, randomUUID(), contrived.revision, pair.originId, pair.targetId, { randomSeed: ATTACKER_SWEEP_SEED },
    );

    expect(result.conquered).toBe(true);
    expect(result.eliminatedPlayerId).toBe(defenderId);
    const defender = result.match.players.find((p) => p.playerId === defenderId)!;
    expect(defender.isEliminated).toBe(true);
    expect(result.match.log.some((e) => e.type === "PLAYER_ELIMINATED")).toBe(true);

    // Só restava esse adversário: vitória imediata (seção 15).
    expect(result.match.phase).toBe("GAME_OVER");
    expect(result.match.winnerId).toBe(activeId);
    expect(result.match.activePlayerId).toBeNull();
    expect(result.match.log.some((e) => e.type === "GAME_OVER")).toBe(true);
  });
});

describe("MatchService — Fase 5: remanejamento e fim de turno", () => {
  async function setupAttackReady(playerCount: number, seed: number) {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(playerCount);
    const match = await service.createMatch(room, { randomSeed: seed });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    return { service, match, afterReinforcement };
  }

  it("encerra a fase de ataque voluntariamente e avança para TURN_REDEPLOYMENT", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;

    const updated = await service.endAttackPhase(activeId, match.matchId, randomUUID(), afterReinforcement.revision);
    expect(updated.phase).toBe("TURN_REDEPLOYMENT");
  });

  it("pular o remanejamento encerra o turno e passa a vez ao próximo jogador", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const afterAttackPhase = await service.endAttackPhase(activeId, match.matchId, randomUUID(), afterReinforcement.revision);

    const { match: updated } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), afterAttackPhase.revision);
    expect(updated.phase).toBe("TURN_REINFORCEMENT");
    expect(updated.activePlayerId).not.toBe(activeId);
    expect(updated.turnNumber).toBe(2);
  });

  it("remaneja tropas por um caminho só de territórios próprios e encerra o turno", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 5);
    const activeId = afterReinforcement.activePlayerId!;
    const afterAttackPhase = await service.endAttackPhase(activeId, match.matchId, randomUUID(), afterReinforcement.revision);

    const pair = findOwnedAdjacentPair(afterAttackPhase, activeId);
    if (!pair) return; // nenhum par adjacente do mesmo dono nesta seed; não é o foco do teste
    const origin = afterAttackPhase.territories.find((t) => t.territoryId === pair.originId)!;
    const destination = afterAttackPhase.territories.find((t) => t.territoryId === pair.destinationId)!;

    const { match: updated } = await service.redeploy(
      activeId, match.matchId, randomUUID(), afterAttackPhase.revision, origin.territoryId, destination.territoryId, 1,
    );
    expect(updated.phase).toBe("TURN_REINFORCEMENT");
    expect(updated.activePlayerId).not.toBe(activeId);
    const originAfter = updated.territories.find((t) => t.territoryId === origin.territoryId)!;
    const destAfter = updated.territories.find((t) => t.territoryId === destination.territoryId)!;
    expect(originAfter.troopCount).toBe(origin.troopCount - 1);
    expect(destAfter.troopCount).toBe(destination.troopCount + 1);
    expect(updated.log.some((e) => e.type === "REDEPLOYMENT")).toBe(true);
  });

  it("rejeita remanejamento que não deixa ao menos uma tropa na origem", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(2, 5);
    const activeId = afterReinforcement.activePlayerId!;
    const afterAttackPhase = await service.endAttackPhase(activeId, match.matchId, randomUUID(), afterReinforcement.revision);
    const origin = afterAttackPhase.territories.find((t) => t.ownerId === activeId && t.troopCount >= 2)!;
    const destination = afterAttackPhase.territories.find((t) => t.ownerId === activeId && t.territoryId !== origin.territoryId)!;

    await expect(
      service.redeploy(activeId, match.matchId, randomUUID(), afterAttackPhase.revision, origin.territoryId, destination.territoryId, origin.troopCount),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_TROOPS" });
  });

  it("rejeita remanejamento sem caminho só por territórios próprios", async () => {
    const { service, match, afterReinforcement } = await setupAttackReady(4, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const afterAttackPhase = await service.endAttackPhase(activeId, match.matchId, randomUUID(), afterReinforcement.revision);
    const ownIds = new Set(afterAttackPhase.territories.filter((t) => t.ownerId === activeId).map((t) => t.territoryId));

    // Acha dois territórios próprios sem vizinhança direta e sem caminho por territórios
    // próprios entre eles (mapa grande com 4 jogadores intercalados: bem provável de existir).
    const ownTerritories = afterAttackPhase.territories.filter((t) => ownIds.has(t.territoryId) && t.troopCount >= 1);
    let originId: string | undefined;
    let destinationId: string | undefined;
    outer: for (const a of ownTerritories) {
      for (const b of ownTerritories) {
        if (a.territoryId === b.territoryId) continue;
        const visited = new Set([a.territoryId]);
        const queue = [a.territoryId];
        let reachable = false;
        while (queue.length > 0) {
          const cur = queue.shift()!;
          if (cur === b.territoryId) { reachable = true; break; }
          for (const n of CLASSIC_MAP.territoriesById.get(cur)!.neighbors) {
            if (visited.has(n.territoryId) || !ownIds.has(n.territoryId)) continue;
            visited.add(n.territoryId);
            queue.push(n.territoryId);
          }
        }
        if (!reachable) { originId = a.territoryId; destinationId = b.territoryId; break outer; }
      }
    }
    if (!originId || !destinationId) return; // territórios do jogador ficaram todos conectados nesta seed

    await expect(
      service.redeploy(activeId, match.matchId, randomUUID(), afterAttackPhase.revision, originId, destinationId, 1),
    ).rejects.toMatchObject({ code: "NO_OWNED_PATH" });
  });
});

describe("MatchService — Fase 5: timeout de turno e pulo automático de AFK", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("marca o jogador ativo como AFK quando o prazo do turno expira e passa a vez", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2, { settings: { ...DEFAULT_ROOM_SETTINGS, turnDurationSeconds: 60 } });
    const match = await service.createMatch(room, { randomSeed: 3 });
    const onAutoResolved = vi.fn();
    service.setAutoResolvedListener(onAutoResolved);

    const afterDistribution = await completeInitialDistribution(service, match);
    const activeId = afterDistribution.activePlayerId!;

    await vi.advanceTimersByTimeAsync(60_001);

    const updated = await service.getMatch(match.matchId);
    const skipped = updated.players.find((p) => p.playerId === activeId)!;
    expect(skipped.status).toBe("AFK");
    expect(skipped.troopsToPlace).toBe(0); // reforço perdido, sem redistribuição (regra geral de turno)
    expect(updated.activePlayerId).not.toBe(activeId);
    expect(updated.turnNumber).toBe(2);
    expect(updated.log.some((e) => e.type === "TURN_TIMEOUT")).toBe(true);
    expect(onAutoResolved).toHaveBeenCalledTimes(1);
  });

  it("um jogador já AFK tem o turno pulado de novo sem esperar o cronômetro", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(3, { settings: { ...DEFAULT_ROOM_SETTINGS, turnDurationSeconds: 60 } });
    const match = await service.createMatch(room, { randomSeed: 3 });
    const afterDistribution = await completeInitialDistribution(service, match);
    const firstActiveId = afterDistribution.activePlayerId!;

    // Primeiro jogador estoura o prazo e vira AFK.
    await vi.advanceTimersByTimeAsync(60_001);
    const afterFirstTimeout = await service.getMatch(match.matchId);
    const secondActiveId = afterFirstTimeout.activePlayerId!;
    expect(secondActiveId).not.toBe(firstActiveId);

    // Segundo jogador age normalmente (reserva zerada + confirma), passando a vez ao terceiro.
    const afterSecondTurn = await completeReinforcementPhase(service, match.matchId);
    const afterSecondAttackPhase = await service.endAttackPhase(secondActiveId, match.matchId, randomUUID(), afterSecondTurn.revision);
    const { match: afterThirdBegins } = await service.skipRedeployment(secondActiveId, match.matchId, randomUUID(), afterSecondAttackPhase.revision);
    expect(afterThirdBegins.activePlayerId).not.toBe(firstActiveId);
    expect(afterThirdBegins.activePlayerId).not.toBe(secondActiveId);

    // Terceiro jogador também age normalmente — a volta completa chega de novo no
    // primeiro jogador (ainda AFK), que precisa ser pulado instantaneamente, sem novo
    // cronômetro, e o turno seguinte já deve ter avançado (de volta ao segundo jogador).
    const thirdActiveId = afterThirdBegins.activePlayerId!;
    const afterThirdTurn = await completeReinforcementPhase(service, match.matchId);
    const afterThirdAttackPhase = await service.endAttackPhase(thirdActiveId, match.matchId, randomUUID(), afterThirdTurn.revision);
    const { match: afterFullCircle } = await service.skipRedeployment(thirdActiveId, match.matchId, randomUUID(), afterThirdAttackPhase.revision);

    expect(afterFullCircle.activePlayerId).toBe(secondActiveId);
    const firstPlayer = afterFullCircle.players.find((p) => p.playerId === firstActiveId)!;
    expect(firstPlayer.status).toBe("AFK");
    // Duas entradas são esperadas: uma quando o próprio timeout o marcou AFK e encerrou
    // aquele turno, e outra quando a roda completou e seu turno seguinte foi pulado de
    // novo instantaneamente (sem esperar cronômetro) — dois turnos distintos, dois pulos.
    expect(afterFullCircle.log.filter((e) => e.type === "TURN_SKIPPED_AFK")).toHaveLength(2);
  });
});

describe("MatchService — status de conexão", () => {
  it("registra reconexão no log ao voltar para CONNECTED, mas não ao desconectar", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const playerId = match.players[0]!.playerId;

    const afterDisconnect = await service.setConnectionStatus(match.matchId, playerId, "DISCONNECTED");
    expect(afterDisconnect!.log.some((e) => e.type === "PLAYER_RECONNECTED")).toBe(false);

    const afterReconnect = await service.setConnectionStatus(match.matchId, playerId, "CONNECTED");
    expect(afterReconnect!.log.filter((e) => e.type === "PLAYER_RECONNECTED")).toHaveLength(1);
  });

  it("não faz nada (nem gasta revisão) quando o status já é o mesmo", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    const playerId = match.players[0]!.playerId;

    const result = await service.setConnectionStatus(match.matchId, playerId, "CONNECTED");
    expect(result!.revision).toBe(match.revision);
  });
});

describe("MatchService — Iteração 5.7: limite do avanço pós-conquista", () => {
  /** Injeta diretamente um estado de "acabou de conquistar" com a origem numa contagem de
   * tropas exata — em vez de simular a rolagem real (que, com a seed determinística deste
   * arquivo, sempre resolve 1 dado contra 1 dado como empate, tornando impossível produzir uma
   * conquista real com origem de exatamente 2 tropas). O que estas provas verificam é a
   * VALIDAÇÃO do avanço (`postConquestAdvanceRange` + `postConquestMoveLocked`), não a mecânica
   * de ataque em si (já coberta exaustivamente acima). */
  async function setUpPendingConquest(originTroops: number) {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);

    const contrived: MatchState = {
      ...afterReinforcement,
      territories: afterReinforcement.territories.map((t) => {
        if (t.territoryId === originId) return { ...t, troopCount: originTroops };
        if (t.territoryId === targetId) return { ...t, ownerId: activeId, troopCount: 0 };
        return t;
      }),
      pendingConquest: {
        originTerritoryId: originId,
        conqueredTerritoryId: targetId,
        ...postConquestAdvanceRange(originTroops),
      },
    };
    await repository.save(contrived);
    return { service, match, activeId, originId, targetId, contrived };
  }

  it.each([
    { originTroops: 2, expectedMax: 1 },
    { originTroops: 3, expectedMax: 2 },
    { originTroops: 4, expectedMax: 3 },
    { originTroops: 5, expectedMax: 4 },
    { originTroops: 10, expectedMax: 4 },
  ])("origem com $originTroops tropas → máximo $expectedMax (POST_CONQUEST_MAX_ADVANCE = 4)", async ({ originTroops, expectedMax }) => {
    const { service, match, activeId, originId, targetId, contrived } = await setUpPendingConquest(originTroops);
    expect(contrived.pendingConquest!.maxTroops).toBe(expectedMax);
    expect(contrived.pendingConquest!.minTroops).toBe(1);

    const moved = await service.postConquestMove(activeId, match.matchId, randomUUID(), contrived.revision, expectedMax);
    expect(moved.pendingConquest).toBeNull();
    expect(moved.territories.find((t) => t.territoryId === originId)!.troopCount).toBe(originTroops - expectedMax);
    expect(moved.territories.find((t) => t.territoryId === targetId)!.troopCount).toBe(expectedMax);
  });

  it("rejeita avançar 0 tropas (mínimo é 1)", async () => {
    const { service, match, activeId, contrived } = await setUpPendingConquest(5);
    await expect(
      service.postConquestMove(activeId, match.matchId, randomUUID(), contrived.revision, 0),
    ).rejects.toMatchObject({ code: "INVALID_TROOP_COUNT" });
  });

  it("rejeita avançar 5 tropas mesmo com origem forte o bastante (payload manipulado tentando furar o teto de 4)", async () => {
    const { service, match, activeId, contrived } = await setUpPendingConquest(10);
    expect(contrived.pendingConquest!.maxTroops).toBe(POST_CONQUEST_MAX_ADVANCE);
    await expect(
      service.postConquestMove(activeId, match.matchId, randomUUID(), contrived.revision, 5),
    ).rejects.toMatchObject({ code: "INVALID_TROOP_COUNT" });
  });

  it("rejeita uma tentativa que deixaria a origem vazia (origem com 2 tropas, tentando mover as 2)", async () => {
    const { service, match, activeId, contrived } = await setUpPendingConquest(2);
    expect(contrived.pendingConquest!.maxTroops).toBe(1);
    await expect(
      service.postConquestMove(activeId, match.matchId, randomUUID(), contrived.revision, 2),
    ).rejects.toMatchObject({ code: "INVALID_TROOP_COUNT" });
  });

  it("rejeita actionId duplicado", async () => {
    const { service, match, activeId, contrived } = await setUpPendingConquest(6);
    const actionId = randomUUID();
    await service.postConquestMove(activeId, match.matchId, actionId, contrived.revision, 2);
    await expect(
      service.postConquestMove(activeId, match.matchId, actionId, contrived.revision, 2),
    ).rejects.toThrow();
  });

  it("rejeita expectedRevision desatualizado", async () => {
    const { service, match, activeId, contrived } = await setUpPendingConquest(6);
    await expect(
      service.postConquestMove(activeId, match.matchId, randomUUID(), contrived.revision - 1, 2),
    ).rejects.toMatchObject({ code: "STALE_REVISION" });
  });

  it("não altera a regra normal de remanejamento — continua limitada só por troopCount - 1, sem o teto de 4", async () => {
    // Constrói um cenário de remanejamento comum (fora de qualquer conquista) com uma origem de
    // 10 tropas adjacente a outro território próprio — o teto de 4 é exclusivo do avanço
    // pós-conquista (ver postConquestAdvanceRange); o remanejamento nunca deveria vê-lo.
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const pair = findOwnedAdjacentPair(afterReinforcement, activeId);
    if (!pair) return; // mapa/seed sem par próprio adjacente disponível nesta rodada específica

    const afterEndAttack = await service.endAttackPhase(activeId, match.matchId, randomUUID(), afterReinforcement.revision);
    const forced = forceTroopCounts(afterEndAttack, { [pair.originId]: 10 });
    await repository.save(forced);

    const { match: moved } = await service.redeploy(activeId, match.matchId, randomUUID(), forced.revision, pair.originId, pair.destinationId, 9);
    expect(moved.territories.find((t) => t.territoryId === pair.originId)!.troopCount).toBe(1);
    expect(moved.territories.find((t) => t.territoryId === pair.destinationId)!.troopCount).toBeGreaterThanOrEqual(9);
  });
});

describe("MatchService — Fase 6: cartas normais (seção 12)", () => {
  async function setupReinforcementReady(playerCount: number, seed: number) {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(playerCount);
    const match = await service.createMatch(room, { randomSeed: seed });
    await completeInitialDistribution(service, match);
    // A distribuição inicial termina em TURN_REINFORCEMENT automaticamente (ver
    // applyDistributionProgress/beginTurnFor) — sem confirmar ainda, útil para testar troca
    // ANTES de confirmar o reforço (completeReinforcementPhase, usado nos outros testes desta
    // suíte, já confirma e avança para TURN_ATTACK).
    const afterReinforcement = await service.getMatch(match.matchId);
    return { repository, service, match, afterReinforcement };
  }

  it("troca um conjunto de 3 iguais: credita o valor da progressão, descarta as cartas e avança o tradeIndex", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const hand = [card("a", "INFANTRY"), card("b", "INFANTRY"), card("c", "INFANTRY")];
    const forced = forcePlayerHand(afterReinforcement, activeId, hand);
    await repository.save(forced);
    const troopsBefore = forced.players.find((p) => p.playerId === activeId)!.troopsToPlace;

    const result = await service.tradeCards(activeId, match.matchId, randomUUID(), forced.revision, ["a", "b", "c"]);

    expect(result.tradeValue).toBe(4); // primeira troca da partida (tradeIndex 0 → valor 4)
    expect(result.match.tradeIndex).toBe(1);
    const player = result.match.players.find((p) => p.playerId === activeId)!;
    expect(player.hand).toEqual([]);
    expect(player.cardCount).toBe(0);
    expect(player.troopsToPlace).toBe(troopsBefore + 4);
    expect(result.match.cardDiscardPile.map((c) => c.id).sort()).toEqual(["a", "b", "c"]);
    expect(result.match.log.some((e) => e.type === "CARDS_TRADED")).toBe(true);
  });

  it("rejeita repetir o mesmo actionId de uma troca — nenhuma recompensa duplicada por repetição de comando", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const hand = [card("a", "INFANTRY"), card("b", "INFANTRY"), card("c", "INFANTRY")];
    const forced = forcePlayerHand(afterReinforcement, activeId, hand);
    await repository.save(forced);
    const actionId = randomUUID();

    const first = await service.tradeCards(activeId, match.matchId, actionId, forced.revision, ["a", "b", "c"]);
    expect(first.match.tradeIndex).toBe(1);

    // Reenviar a MESMA ação (mesmo actionId) — mesmo que o cliente repita o comando (ex.: retry
    // de rede), o servidor nunca deve creditar a troca uma segunda vez.
    await expect(
      service.tradeCards(activeId, match.matchId, actionId, forced.revision, ["a", "b", "c"]),
    ).rejects.toThrow();

    const current = await repository.findById(match.matchId);
    expect(current!.tradeIndex).toBe(1); // não avançou de novo
    expect(current!.players.find((p) => p.playerId === activeId)!.troopsToPlace).toBe(
      first.match.players.find((p) => p.playerId === activeId)!.troopsToPlace,
    );
  });

  it("troca um de cada símbolo (também um conjunto válido)", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const hand = [card("a", "INFANTRY"), card("b", "CAVALRY"), card("c", "ARTILLERY")];
    const forced = forcePlayerHand(afterReinforcement, activeId, hand);
    await repository.save(forced);

    const result = await service.tradeCards(activeId, match.matchId, randomUUID(), forced.revision, ["a", "b", "c"]);
    expect(result.tradeValue).toBe(4);
  });

  it("usa a progressão global (não por jogador): a segunda troca da partida vale 6, mesmo trocada por outro jogador", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const hand = [card("a", "CAVALRY"), card("b", "CAVALRY"), card("c", "CAVALRY")];
    const forced = forcePlayerHand(afterReinforcement, activeId, hand, { tradeIndex: 1 });
    await repository.save(forced);

    const result = await service.tradeCards(activeId, match.matchId, randomUUID(), forced.revision, ["a", "b", "c"]);
    expect(result.tradeValue).toBe(6);
    expect(result.match.tradeIndex).toBe(2);
  });

  it("rejeita um conjunto inválido (dois iguais e um diferente, sem coringa)", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const hand = [card("a", "INFANTRY"), card("b", "INFANTRY"), card("c", "CAVALRY")];
    const forced = forcePlayerHand(afterReinforcement, activeId, hand);
    await repository.save(forced);

    await expect(
      service.tradeCards(activeId, match.matchId, randomUUID(), forced.revision, ["a", "b", "c"]),
    ).rejects.toMatchObject({ code: "INVALID_CARD_SET" });
  });

  it("rejeita uma carta que não está na mão do jogador", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const hand = [card("a", "INFANTRY"), card("b", "INFANTRY"), card("c", "INFANTRY")];
    const forced = forcePlayerHand(afterReinforcement, activeId, hand);
    await repository.save(forced);

    await expect(
      service.tradeCards(activeId, match.matchId, randomUUID(), forced.revision, ["a", "b", "fantasma"]),
    ).rejects.toMatchObject({ code: "CARD_NOT_IN_HAND" });
  });

  it("rejeita trocar cartas fora da fase de reforço", async () => {
    const { service, match } = await setupReinforcementReady(2, 3);
    const afterConfirm = await completeReinforcementPhase(service, match.matchId);
    expect(afterConfirm.phase).toBe("TURN_ATTACK");

    await expect(
      service.tradeCards(afterConfirm.activePlayerId!, match.matchId, randomUUID(), afterConfirm.revision, ["a", "b", "c"]),
    ).rejects.toMatchObject({ code: "PHASE_MISMATCH" });
  });

  it("rejeita trocar cartas fora da própria vez", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const otherId = afterReinforcement.players.find((p) => p.playerId !== activeId)!.playerId;
    const hand = [card("a", "INFANTRY"), card("b", "INFANTRY"), card("c", "INFANTRY")];
    const forced = forcePlayerHand(afterReinforcement, otherId, hand);
    await repository.save(forced);

    await expect(
      service.tradeCards(otherId, match.matchId, randomUUID(), forced.revision, ["a", "b", "c"]),
    ).rejects.toMatchObject({ code: "NOT_YOUR_TURN" });
  });

  it("bloqueia confirmar o reforço com 5+ cartas até trocar um conjunto (troca obrigatória)", async () => {
    const { repository, service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const hand = [
      card("a", "INFANTRY"),
      card("b", "INFANTRY"),
      card("c", "INFANTRY"),
      card("d", "CAVALRY"),
      card("e", "ARTILLERY"),
    ];
    let current = forcePlayerHand(afterReinforcement, activeId, hand);
    await repository.save(current);
    // Garante reserva livre zerada para isolar o bloqueio na troca obrigatória, não na reserva.
    current = { ...current, players: current.players.map((p) => (p.playerId === activeId ? { ...p, troopsToPlace: 0, regionReinforcements: {} } : p)) };
    await repository.save(current);

    await expect(
      service.confirmReinforcements(activeId, match.matchId, randomUUID(), current.revision),
    ).rejects.toMatchObject({ code: "MANDATORY_TRADE_PENDING" });

    const traded = await service.tradeCards(activeId, match.matchId, randomUUID(), current.revision, ["a", "b", "c"]);
    expect(traded.match.players.find((p) => p.playerId === activeId)!.cardCount).toBe(2);
    // Ainda sobrou a reserva ganha pela troca — distribui antes de poder confirmar.
    const afterTrade = traded.match.players.find((p) => p.playerId === activeId)!;
    const ownedTerritory = traded.match.territories.find((t) => t.ownerId === activeId)!;
    const placed = await service.placeReinforcement(
      activeId, match.matchId, randomUUID(), traded.match.revision, ownedTerritory.territoryId, afterTrade.troopsToPlace,
    );

    const confirmed = await service.confirmReinforcements(activeId, match.matchId, randomUUID(), placed.revision);
    expect(confirmed.phase).toBe("TURN_ATTACK");
  });

  it("concede exatamente uma carta ao fim do turno quando o jogador conquistou um território", async () => {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    const forced = forceTroopCounts(afterReinforcement, { [originId]: 10, [targetId]: 1 });
    await repository.save(forced);
    const deckSizeBefore = forced.cardDeck.length;

    const attackResult = await service.attack(
      activeId, match.matchId, randomUUID(), forced.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED },
    );
    expect(attackResult.conquered).toBe(true);
    expect(attackResult.match.players.find((p) => p.playerId === activeId)!.hasConqueredThisTurn).toBe(true);

    const pending = attackResult.match.pendingConquest!;
    const moved = await service.postConquestMove(activeId, match.matchId, randomUUID(), attackResult.match.revision, pending.minTroops);
    const afterEndAttack = await service.endAttackPhase(activeId, match.matchId, randomUUID(), moved.revision);
    const { match: afterTurn } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), afterEndAttack.revision);

    // O turno já passou para o outro jogador; o estado do ex-ativo (que conquistou) precisa
    // refletir a carta concedida antes da troca de activePlayerId.
    const conqueror = afterTurn.players.find((p) => p.playerId === activeId)!;
    expect(conqueror.cardCount).toBe(1);
    expect(conqueror.hand).toHaveLength(1);
    expect(afterTurn.cardDeck).toHaveLength(deckSizeBefore - 1);
    expect(afterTurn.log.some((e) => e.type === "CARD_GRANTED")).toBe(true);

    // hasConqueredThisTurn reinicia no início do PRÓXIMO turno do mesmo jogador (não imediatamente).
    expect(conqueror.hasConqueredThisTurn).toBe(true);
  });

  it("não concede carta nenhuma se o jogador não conquistou território no turno", async () => {
    const { service, match, afterReinforcement } = await setupReinforcementReady(2, 3);
    const activeId = afterReinforcement.activePlayerId!;
    const confirmed = await completeReinforcementPhase(service, match.matchId);
    const deckSizeBefore = confirmed.cardDeck.length;

    const afterEndAttack = await service.endAttackPhase(activeId, match.matchId, randomUUID(), confirmed.revision);
    const { match: afterTurn } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), afterEndAttack.revision);

    const player = afterTurn.players.find((p) => p.playerId === activeId)!;
    expect(player.cardCount).toBe(0);
    expect(afterTurn.cardDeck).toHaveLength(deckSizeBefore);
    expect(afterTurn.log.some((e) => e.type === "CARD_GRANTED")).toBe(false);
  });

  it("reseta hasConqueredThisTurn no início do turno seguinte do mesmo jogador", async () => {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    const forced = forceTroopCounts(afterReinforcement, { [originId]: 10, [targetId]: 1 });
    await repository.save(forced);

    const attackResult = await service.attack(
      activeId, match.matchId, randomUUID(), forced.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED },
    );
    const pending = attackResult.match.pendingConquest!;
    const moved = await service.postConquestMove(activeId, match.matchId, randomUUID(), attackResult.match.revision, pending.minTroops);
    const afterEndAttack = await service.endAttackPhase(activeId, match.matchId, randomUUID(), moved.revision);
    const { match: otherTurn } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), afterEndAttack.revision);
    const otherActiveId = otherTurn.activePlayerId!;
    expect(otherActiveId).not.toBe(activeId);

    // Fecha o turno do outro jogador sem atacar, devolvendo a vez ao conquistador original.
    const otherAfterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const otherAfterEndAttack = await service.endAttackPhase(otherActiveId, match.matchId, randomUUID(), otherAfterReinforcement.revision);
    const { match: backToConqueror } = await service.skipRedeployment(otherActiveId, match.matchId, randomUUID(), otherAfterEndAttack.revision);

    expect(backToConqueror.activePlayerId).toBe(activeId);
    expect(backToConqueror.players.find((p) => p.playerId === activeId)!.hasConqueredThisTurn).toBe(false);
  });

  it("descarta as cartas do jogador eliminado (nunca transfere para quem eliminou)", async () => {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const defenderId = afterReinforcement.players.find((p) => p.playerId !== activeId)!.playerId;
    const pair = findAttackablePair(afterReinforcement, activeId);
    const defenderHand = [card("x", "ARTILLERY"), card("y", "CAVALRY")];

    const contrived: MatchState = {
      ...forcePlayerHand(afterReinforcement, defenderId, defenderHand),
      territories: afterReinforcement.territories.map((t) => {
        if (t.territoryId === pair.targetId) return { ...t, troopCount: 1 };
        if (t.territoryId === pair.originId) return { ...t, troopCount: 3 };
        if (t.ownerId === defenderId) return { ...t, ownerId: activeId };
        return t;
      }),
    };
    await repository.save(contrived);

    const result = await service.attack(
      activeId, match.matchId, randomUUID(), contrived.revision, pair.originId, pair.targetId, { randomSeed: ATTACKER_SWEEP_SEED },
    );

    expect(result.eliminatedPlayerId).toBe(defenderId);
    const defender = result.match.players.find((p) => p.playerId === defenderId)!;
    expect(defender.hand).toEqual([]);
    expect(defender.cardCount).toBe(0);
    expect(result.match.cardDiscardPile.map((c) => c.id).sort()).toEqual(["x", "y"]);
    const attacker = result.match.players.find((p) => p.playerId === activeId)!;
    expect(attacker.hand).toEqual([]); // nunca transferidas para quem eliminou
  });

  it("reembaralha o descarte para formar um novo monte quando o monte acabar", async () => {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(2);
    const match = await service.createMatch(room, { randomSeed: 3 });
    await completeInitialDistribution(service, match);
    const afterReinforcement = await completeReinforcementPhase(service, match.matchId);
    const activeId = afterReinforcement.activePlayerId!;
    const { originId, targetId } = findAttackablePair(afterReinforcement, activeId);
    const oldDiscard = [card("old-1", "INFANTRY"), card("old-2", "CAVALRY"), card("old-3", "ARTILLERY")];
    const forced: MatchState = {
      ...forceTroopCounts(afterReinforcement, { [originId]: 10, [targetId]: 1 }),
      cardDeck: [],
      cardDiscardPile: oldDiscard,
    };
    await repository.save(forced);

    const attackResult = await service.attack(
      activeId, match.matchId, randomUUID(), forced.revision, originId, targetId, { randomSeed: ATTACKER_SWEEP_SEED },
    );
    const pending = attackResult.match.pendingConquest!;
    const moved = await service.postConquestMove(activeId, match.matchId, randomUUID(), attackResult.match.revision, pending.minTroops);
    const afterEndAttack = await service.endAttackPhase(activeId, match.matchId, randomUUID(), moved.revision);
    const { match: afterTurn } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), afterEndAttack.revision);

    const conqueror = afterTurn.players.find((p) => p.playerId === activeId)!;
    expect(conqueror.hand).toHaveLength(1);
    // As 3 cartas do descarte viraram o novo monte; uma foi comprada, sobrando 2 lá.
    expect(afterTurn.cardDeck).toHaveLength(2);
    expect(afterTurn.cardDiscardPile).toHaveLength(0);
    const allIds = [...afterTurn.cardDeck.map((c) => c.id), conqueror.hand[0]!.id].sort();
    expect(allIds).toEqual(["old-1", "old-2", "old-3"]);
  });
});

describe("MatchService — Fase 7: objetivos secretos, Dominação e encerramento formal (seção 15/16)", () => {
  async function setUpRedeploymentReady(playerCount: number, seed: number, overrides: Partial<LobbyState> = {}) {
    const repository = new InMemoryMatchRepository();
    const service = new MatchService(repository);
    const room = buildRoom(playerCount, overrides);
    const match = await service.createMatch(room, { randomSeed: seed });
    const afterDistribution = await completeInitialDistribution(service, match);
    return { repository, service, match, afterDistribution };
  }

  function individualTargetFor(objectiveId: ObjectiveId): number | null {
    const definition = OBJECTIVE_CATALOG[objectiveId];
    if ("baseTarget" in definition) return definition.baseTarget;
    if (definition.category === "ELIMINATE_RIVAL") return definition.alternativeBaseTarget;
    return null;
  }

  function objectiveFor(objectiveId: ObjectiveId, targetPlayerId: string | null): MatchObjective {
    return { objectiveId, targetPlayerId, individualTarget: individualTargetFor(objectiveId), completed: false, requirements: [] };
  }

  const ELIGIBLE_OBJECTIVE_IDS: ObjectiveId[] = ["M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10", "M11", "M16"];

  it.each(ELIGIBLE_OBJECTIVE_IDS)("declara vitória por objetivo ao fim do turno do dono quando %s é cumprido", async (objectiveId) => {
    const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(2, 3);
    const activeId = afterDistribution.activePlayerId!;
    const otherId = afterDistribution.players.find((p) => p.playerId !== activeId)!.playerId;

    let forced: MatchState = {
      ...afterDistribution,
      phase: "TURN_REDEPLOYMENT",
      players: afterDistribution.players.map((p) =>
        p.playerId === activeId ? { ...p, objective: objectiveFor(objectiveId, objectiveId === "M09" ? otherId : null) } : p,
      ),
    };
    if (objectiveId === "M09") {
      // Condição principal de M09: o próprio dono eliminou o rival indicado (ver avaliador
      // `hasEliminatedTargetPersonally` — forçar os dois campos aqui é equivalente a um combate
      // real, que já é testado exaustivamente em "Fase 5: ataque e conquista" acima).
      forced = {
        ...forced,
        players: forced.players.map((p) => (p.playerId === otherId ? { ...p, isEliminated: true, eliminatedByPlayerId: activeId } : p)),
      };
    } else {
      // Para as demais categorias, a forma mais simples de satisfazer QUALQUER uma delas contra
      // o avaliador puro de verdade (continentes inteiros, contagem, mínimo por continente,
      // bloco conectado) é dar ao dono o controle de TODO o mapa — nunca um mock da regra,
      // sempre o estado real que o avaliador lê (inclui troopCount 2 em tudo, suficiente para o
      // mínimo de 2 tropas de M08, já que `completeInitialDistribution` espalha 2 em cada
      // território de todo mundo).
      forced = { ...forced, territories: forced.territories.map((t) => ({ ...t, ownerId: activeId })) };
    }
    await repository.save(forced);

    const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

    expect(result.phase).toBe("GAME_OVER");
    expect(result.winnerId).toBe(activeId);
    expect(result.victoryReason).toBe("OBJECTIVE");
    expect(result.winningObjectiveId).toBe(objectiveId);
    expect(result.victoryAt).not.toBeNull();
  });

  it("M09: quando o alvo é eliminado por um terceiro, usa a meta territorial alternativa em vez de exigir eliminação pessoal", async () => {
    const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(3, 7);
    const activeId = afterDistribution.activePlayerId!;
    const [targetId, thirdPartyId] = afterDistribution.players.map((p) => p.playerId).filter((id) => id !== activeId);

    const forced: MatchState = {
      ...afterDistribution,
      phase: "TURN_REDEPLOYMENT",
      territories: afterDistribution.territories.map((t) => ({ ...t, ownerId: activeId })),
      players: afterDistribution.players.map((p) => {
        if (p.playerId === activeId) return { ...p, objective: objectiveFor("M09", targetId!) };
        if (p.playerId === targetId) return { ...p, isEliminated: true, eliminatedByPlayerId: thirdPartyId! };
        return p;
      }),
    };
    await repository.save(forced);

    const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

    expect(result.phase).toBe("GAME_OVER");
    expect(result.victoryReason).toBe("OBJECTIVE");
    expect(result.winningObjectiveId).toBe("M09");
  });

  it("M09: não declara vitória só por controlar territórios se o rival indicado ainda está vivo", async () => {
    const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(3, 7);
    const activeId = afterDistribution.activePlayerId!;
    const [targetId] = afterDistribution.players.map((p) => p.playerId).filter((id) => id !== activeId);

    const forced: MatchState = {
      ...afterDistribution,
      phase: "TURN_REDEPLOYMENT",
      territories: afterDistribution.territories.map((t) => ({ ...t, ownerId: activeId })),
      players: afterDistribution.players.map((p) => (p.playerId === activeId ? { ...p, objective: objectiveFor("M09", targetId!) } : p)),
    };
    await repository.save(forced);

    const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

    expect(result.phase).not.toBe("GAME_OVER");
  });

  it("calcula e congela individualTarget = max(baseFixo, territóriosIniciais + 10) na criação da partida", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(4);
    const match = await service.createMatch(room, { randomSeed: 21 });

    for (const player of match.players) {
      const initialCount = match.territories.filter((t) => t.ownerId === player.playerId).length;
      expect(player.objective).not.toBeNull();
      const definition = OBJECTIVE_CATALOG[player.objective!.objectiveId];
      const expected =
        "baseTarget" in definition
          ? Math.max(definition.baseTarget, initialCount + 10)
          : definition.category === "ELIMINATE_RIVAL"
            ? Math.max(definition.alternativeBaseTarget, initialCount + 10)
            : null;
      expect(player.objective!.individualTarget).toBe(expected);
    }
  });

  it("nunca sorteia M12-M15 (dependem de módulos não implementados em V1)", async () => {
    const service = new MatchService(new InMemoryMatchRepository());
    const room = buildRoom(8);
    const match = await service.createMatch(room, { randomSeed: 33 });

    for (const player of match.players) {
      expect(["M12", "M13", "M14", "M15"]).not.toContain(player.objective?.objectiveId);
    }
  });

  // Auditoria individual de M12-M15 (pedida explicitamente após o relatório do Bloco 7.4 citar
  // só M01-M11/M16 como "catálogo completo"). As quatro EXISTEM no catálogo com um avaliador
  // placeholder (category TERRITORY_COUNT, igual a M07) — nunca sorteadas em V1 (teste acima),
  // mas o avaliador por trás delas funciona de verdade se alguma vez forem atribuídas (prova que
  // o placeholder não está quebrado, só inatingível pelo sorteio normal). Ver auditoria completa
  // em docs/DECISIONS.md e nos testes de `packages/game-engine`/`packages/shared`.
  it.each(["M12", "M13", "M14", "M15"] as ObjectiveId[])(
    "%s: se fosse atribuído diretamente (nunca pelo sorteio normal), o avaliador placeholder declara vitória ao atingir a meta",
    async (objectiveId) => {
      const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(2, 3);
      const activeId = afterDistribution.activePlayerId!;

      const forced: MatchState = {
        ...afterDistribution,
        phase: "TURN_REDEPLOYMENT",
        territories: afterDistribution.territories.map((t) => ({ ...t, ownerId: activeId })),
        players: afterDistribution.players.map((p) =>
          p.playerId === activeId ? { ...p, objective: objectiveFor(objectiveId, null) } : p,
        ),
      };
      await repository.save(forced);

      const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

      expect(result.phase).toBe("GAME_OVER");
      expect(result.victoryReason).toBe("OBJECTIVE");
      expect(result.winningObjectiveId).toBe(objectiveId);
    },
  );

  it.each(["M12", "M13", "M14", "M15"] as ObjectiveId[])(
    "%s: não declara vitória enquanto a contagem de territórios não atinge a meta",
    async (objectiveId) => {
      const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(2, 3);
      const activeId = afterDistribution.activePlayerId!;

      const otherId = afterDistribution.players.find((p) => p.playerId !== activeId)!.playerId;
      const forced: MatchState = {
        ...afterDistribution,
        phase: "TURN_REDEPLOYMENT",
        // Dá quase todo o mapa ao OUTRO jogador, deixando o ativo com só 2 territórios —
        // bem abaixo da meta de 26, nunca bate por acidente (a distribuição original, 50/50
        // entre 2 jogadores, já passaria de 26 e não testaria nada).
        territories: afterDistribution.territories.map((t, index) => ({
          ...t,
          ownerId: index < 2 ? activeId : otherId,
        })),
        players: afterDistribution.players.map((p) =>
          p.playerId === activeId ? { ...p, objective: objectiveFor(objectiveId, null) } : p,
        ),
      };
      await repository.save(forced);

      const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

      expect(result.phase).not.toBe("GAME_OVER");
    },
  );

  it("Dominação sustentada: declara vitória no início do turno seguinte quando alguém já controla ≥60% do mapa", async () => {
    const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(2, 3, {
      settings: { ...DEFAULT_ROOM_SETTINGS, victoryMode: "DOMINATION" },
    });
    const activeId = afterDistribution.activePlayerId!;
    const dominationTarget = Math.ceil(afterDistribution.territories.length * 0.6);
    const dominantTerritoryIds = afterDistribution.territories.slice(0, dominationTarget).map((t) => t.territoryId);

    const forced: MatchState = {
      ...afterDistribution,
      phase: "TURN_REDEPLOYMENT",
      territories: afterDistribution.territories.map((t) =>
        dominantTerritoryIds.includes(t.territoryId) ? { ...t, ownerId: activeId } : t,
      ),
    };
    await repository.save(forced);

    // Termina o turno do próprio dominante — o INÍCIO do turno do PRÓXIMO jogador já detecta
    // os ≥60%, provando que a verificação roda no início de QUALQUER turno (seção 15), não só
    // no do candidato à vitória.
    const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

    expect(result.phase).toBe("GAME_OVER");
    expect(result.winnerId).toBe(activeId);
    expect(result.victoryReason).toBe("DOMINATION");
    expect(result.winningObjectiveId).toBeNull();
  });

  it("Dominação: não declara vitória se ninguém chega a 60% do mapa", async () => {
    const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(2, 3, {
      settings: { ...DEFAULT_ROOM_SETTINGS, victoryMode: "DOMINATION" },
    });
    const activeId = afterDistribution.activePlayerId!;
    const forced: MatchState = { ...afterDistribution, phase: "TURN_REDEPLOYMENT" };
    await repository.save(forced);

    const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

    expect(result.phase).not.toBe("GAME_OVER");
  });

  it("bloqueia qualquer ação nova depois do fim de jogo (encerramento idempotente)", async () => {
    const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(2, 3);
    const forced: MatchState = {
      ...afterDistribution,
      phase: "GAME_OVER",
      winnerId: afterDistribution.activePlayerId,
      victoryReason: "ELIMINATION",
      victoryAt: new Date().toISOString(),
    };
    await repository.save(forced);

    await expect(
      service.skipRedeployment(afterDistribution.activePlayerId!, match.matchId, randomUUID(), forced.revision),
    ).rejects.toMatchObject({ code: "PHASE_MISMATCH" });

    const current = await repository.findById(match.matchId);
    expect(current!.phase).toBe("GAME_OVER");
  });

  /**
   * ABANDONED (seção 16): desistência confirmada e irreversível, mas o jogador permanece "vivo"
   * para a condição de eliminação total ENQUANTO ainda possuir território — só `isEliminated`
   * (nunca `status`) decide quem conta como adversário restante. Não existe hoje nenhum gatilho
   * de produção que LEVE um jogador a `ABANDONED` (nenhum "Desistir da partida" implementado —
   * ver `packages/shared/src/match/player.ts`); este teste constrói o estado diretamente para
   * provar que o AVALIADOR já trata esse status corretamente quando ele existir. Lacuna
   * registrada em `docs/TASKS.md` (backlog da próxima fase de estabilidade).
   */
  it("ABANDONED: jogador abandonado continua contando como adversário vivo enquanto possuir território (nunca eliminado só pelo status)", async () => {
    const { repository, service, match, afterDistribution } = await setUpRedeploymentReady(3, 11);
    const activeId = afterDistribution.activePlayerId!;
    const [abandonedId, eliminatedId] = afterDistribution.players.map((p) => p.playerId).filter((id) => id !== activeId);

    const forced: MatchState = {
      ...afterDistribution,
      phase: "TURN_REDEPLOYMENT",
      players: afterDistribution.players.map((p) => {
        if (p.playerId === abandonedId) return { ...p, status: "ABANDONED" as const }; // território intacto
        if (p.playerId === eliminatedId) {
          return { ...p, isEliminated: true, eliminatedByPlayerId: activeId };
        }
        return p;
      }),
      // O eliminado de verdade perde território (coerente com `isEliminated: true`); o
      // abandonado mantém o que já tinha — ABANDONED nunca confisca território por si só.
      territories: afterDistribution.territories.map((t) =>
        t.ownerId === eliminatedId ? { ...t, ownerId: activeId } : t,
      ),
    };
    await repository.save(forced);

    const { match: result } = await service.skipRedeployment(activeId, match.matchId, randomUUID(), forced.revision);

    // Resta 1 jogador isEliminated=false além do ativo (o abandonado) — NÃO é vitória por
    // eliminação total, mesmo já havendo só 2 jogadores "funcionais" na mesa.
    expect(result.phase).not.toBe("GAME_OVER");
    const abandonedAfter = result.players.find((p) => p.playerId === abandonedId)!;
    expect(abandonedAfter.isEliminated).toBe(false);
    expect(abandonedAfter.status).toBe("ABANDONED");
    expect(result.territories.some((t) => t.ownerId === abandonedId)).toBe(true);
  });
});
