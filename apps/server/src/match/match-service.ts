import { randomUUID } from "node:crypto";
import { loadMapDefinition, type MapDefinition } from "@conquista/map-schema";
import {
  MIN_PARTICIPANTS_TO_START,
  ROOM_COLOR_IDS,
  type Card,
  type LobbyPlayer,
  type LobbyState,
  type MatchLogEntry,
  type MatchObjective,
  type MatchPlayer,
  type MatchPlayerConnectionStatus,
  type MatchState,
  type ObjectiveId,
  type ObjectiveRequirement,
  type PendingConquest,
  type RoomColorId,
  type TerritoryState,
  type VictoryReason,
} from "@conquista/shared";
import {
  areTerritoriesAdjacent,
  assignObjectives,
  adjustedTerritoryTarget,
  automaticAttackerDiceCount,
  automaticDefenderDiceCount,
  BASIC_CONTINENT_IDS,
  calculateBaseReinforcements,
  calculateIndividualTarget,
  calculateRegionReinforcements,
  controlsAllTerritoriesInContinents,
  controlsContinentsPlusAnyThird,
  controlsContinentsPlusExtraTerritories,
  createCardDeck,
  createSeededRandom,
  drawCard,
  generateRandomSeed,
  hasConnectedBlockWithAnyContinentThresholds,
  hasEliminatedTargetPersonally,
  hasOwnedPath,
  hasSustainedDomination,
  hasTerritoryCount,
  hasTerritoryCountWithAllContinentMinimums,
  hasTerritoryCountWithAnyContinentThresholds,
  hasTerritoryCountWithMinTroops,
  isValidCardSet,
  mustTradeCards,
  OBJECTIVE_CATALOG,
  postConquestAdvanceRange,
  resolveBattleRoll,
  shuffle,
  tradeValueForIndex,
  type BasicContinentId,
  type BattleRoll,
  type RandomSource,
} from "@conquista/game-engine";
import { MatchDomainError } from "./errors.js";
import type { MatchRepository } from "./match-repository.js";

export const DEFAULT_DISTRIBUTION_TIMEOUT_MS = 120_000;

function isSeatedParticipant(player: LobbyPlayer): boolean {
  return player.role === "HOST" || player.role === "PLAYER";
}

function makeLogEntry(type: string, message: string): MatchLogEntry {
  return { id: randomUUID(), type, message, createdAt: new Date().toISOString() };
}

function nicknameOf(match: MatchState, playerId: string): string {
  return match.players.find((p) => p.playerId === playerId)?.nickname ?? playerId;
}

function ownerByTerritoryId(match: MatchState): Map<string, string | null> {
  return new Map(match.territories.map((t) => [t.territoryId, t.ownerId]));
}

function territoryCountOf(match: MatchState, playerId: string): number {
  return match.territories.filter((t) => t.ownerId === playerId).length;
}

function ownedTerritoryIdsOf(match: MatchState, playerId: string): Set<string> {
  return new Set(match.territories.filter((t) => t.ownerId === playerId).map((t) => t.territoryId));
}

const CONTINENT_LABELS: Readonly<Record<BasicContinentId, string>> = {
  africa: "África",
  asia: "Ásia",
  europe: "Europa",
  north_america: "América do Norte",
  oceania: "Oceania",
  south_america: "América do Sul",
};

function continentRequirement(map: MapDefinition, ownedTerritoryIds: ReadonlySet<string>, continentId: BasicContinentId): ObjectiveRequirement {
  const totalInContinent = map.territories.filter((t) => t.continentId === continentId).length;
  const ownedInContinent = map.territories.filter((t) => t.continentId === continentId && ownedTerritoryIds.has(t.id)).length;
  return { label: CONTINENT_LABELS[continentId], current: ownedInContinent, target: totalInContinent, met: ownedInContinent >= totalInContinent };
}

/**
 * Seção 15 (Fase 7): recalcula o progresso de um objetivo do ZERO a partir do estado ATUAL da
 * partida — nunca armazenado de forma incremental, nunca pode divergir do território/jogadores
 * reais. Só monta a apresentação (rótulos, current/target/met); toda a LÓGICA de avaliação vem
 * das funções puras de `@conquista/game-engine` (nunca reimplementada aqui).
 */
function buildObjectiveProgress(
  map: MapDefinition,
  match: MatchState,
  playerId: string,
  objectiveId: ObjectiveId,
  targetPlayerId: string | null,
  individualTarget: number | null,
): { completed: boolean; requirements: ObjectiveRequirement[] } {
  const definition = OBJECTIVE_CATALOG[objectiveId];
  const ownedTerritoryIds = ownedTerritoryIdsOf(match, playerId);

  switch (definition.category) {
    case "CONTROL_CONTINENTS": {
      const met = controlsAllTerritoriesInContinents(map, ownedTerritoryIds, definition.continentIds);
      return {
        completed: met,
        requirements: definition.continentIds.map((id) => continentRequirement(map, ownedTerritoryIds, id)),
      };
    }
    case "CONTROL_CONTINENTS_PLUS_EXTRA_TERRITORIES": {
      const met = controlsContinentsPlusExtraTerritories(map, ownedTerritoryIds, definition.continentIds, definition.extraTerritoryCount);
      const continentSet = new Set<string>(definition.continentIds);
      const extraOwned = [...ownedTerritoryIds].filter((id) => !continentSet.has(map.territoriesById.get(id)!.continentId)).length;
      return {
        completed: met,
        requirements: [
          ...definition.continentIds.map((id) => continentRequirement(map, ownedTerritoryIds, id)),
          { label: "Territórios fora desses continentes", current: extraOwned, target: definition.extraTerritoryCount, met: extraOwned >= definition.extraTerritoryCount },
        ],
      };
    }
    case "CONTROL_CONTINENTS_PLUS_ANY_THIRD": {
      const met = controlsContinentsPlusAnyThird(map, ownedTerritoryIds, definition.fixedContinentIds);
      const fixedSet = new Set<string>(definition.fixedContinentIds);
      const thirdMet = BASIC_CONTINENT_IDS.filter((id) => !fixedSet.has(id)).some((id) =>
        controlsAllTerritoriesInContinents(map, ownedTerritoryIds, [id]),
      );
      return {
        completed: met,
        requirements: [
          ...definition.fixedContinentIds.map((id) => continentRequirement(map, ownedTerritoryIds, id)),
          { label: "Um terceiro continente à sua escolha", current: thirdMet ? 1 : 0, target: 1, met: thirdMet },
        ],
      };
    }
    case "TERRITORY_COUNT": {
      const target = individualTarget!;
      const met = hasTerritoryCount(ownedTerritoryIds.size, target);
      return { completed: met, requirements: [{ label: "Territórios controlados", current: ownedTerritoryIds.size, target, met }] };
    }
    case "TERRITORY_COUNT_WITH_MIN_TROOPS": {
      const target = individualTarget!;
      const qualifying = match.territories.filter((t) => t.ownerId === playerId && t.troopCount >= definition.minTroopsPerTerritory).length;
      const met = hasTerritoryCountWithMinTroops(match.territories, playerId, target, definition.minTroopsPerTerritory);
      return {
        completed: met,
        requirements: [{ label: `Territórios com ao menos ${definition.minTroopsPerTerritory} tropas`, current: qualifying, target, met }],
      };
    }
    case "TERRITORY_COUNT_WITH_ALL_CONTINENT_MINIMUMS": {
      const target = individualTarget!;
      const met = hasTerritoryCountWithAllContinentMinimums(map, ownedTerritoryIds, target, definition.minPerContinent);
      return {
        completed: met,
        requirements: [
          { label: "Territórios controlados", current: ownedTerritoryIds.size, target, met: ownedTerritoryIds.size >= target },
          ...BASIC_CONTINENT_IDS.map((id) => {
            const r = continentRequirement(map, ownedTerritoryIds, id);
            return { ...r, target: definition.minPerContinent, met: r.current >= definition.minPerContinent };
          }),
        ],
      };
    }
    case "TERRITORY_COUNT_WITH_ANY_CONTINENT_THRESHOLDS": {
      const target = individualTarget!;
      const met = hasTerritoryCountWithAnyContinentThresholds(map, ownedTerritoryIds, target, definition.minPerContinent, definition.continentsNeeded);
      const qualifyingCount = BASIC_CONTINENT_IDS.filter((id) => continentRequirement(map, ownedTerritoryIds, id).current >= definition.minPerContinent).length;
      return {
        completed: met,
        requirements: [
          { label: "Territórios controlados", current: ownedTerritoryIds.size, target, met: ownedTerritoryIds.size >= target },
          {
            label: `Continentes com ao menos ${definition.minPerContinent} territórios`,
            current: qualifyingCount,
            target: definition.continentsNeeded,
            met: qualifyingCount >= definition.continentsNeeded,
          },
        ],
      };
    }
    case "CONNECTED_BLOCK_WITH_ANY_CONTINENT_THRESHOLDS": {
      const target = individualTarget!;
      const owners = ownerByTerritoryId(match);
      const met = hasConnectedBlockWithAnyContinentThresholds(map, owners, playerId, target, definition.minPerContinent, definition.continentsNeeded);
      return {
        completed: met,
        requirements: [
          {
            label: `Bloco conectado de territórios (com ${definition.minPerContinent} em cada um de ${definition.continentsNeeded} continentes)`,
            current: ownedTerritoryIds.size,
            target,
            met,
          },
        ],
      };
    }
    case "ELIMINATE_RIVAL": {
      const target = match.players.find((p) => p.playerId === targetPlayerId)!;
      if (target.isEliminated && target.eliminatedByPlayerId !== playerId) {
        const alternativeTarget = adjustedTerritoryTarget(definition, individualTarget!)!;
        const met = hasTerritoryCount(ownedTerritoryIds.size, alternativeTarget);
        return {
          completed: met,
          requirements: [
            { label: `Controlar ${alternativeTarget} territórios (alvo eliminado por outro jogador)`, current: ownedTerritoryIds.size, target: alternativeTarget, met },
          ],
        };
      }
      const met = hasEliminatedTargetPersonally(target, playerId);
      return { completed: met, requirements: [{ label: `Eliminar ${target.nickname}`, current: met ? 1 : 0, target: 1, met }] };
    }
  }
}

/** Escolhe a próxima fase depois que todos confirmam a distribuição inicial. CAPITAL_SELECTION
 * ainda não tem lógica de servidor (fora do escopo da Fase 5 — não foi pedida); uma sala com
 * capitais ativadas fica parada nessa fase até essa lógica existir, gap pré-existente desde a
 * Fase 4 e documentado em docs/DECISIONS.md. */
function nextPhaseAfterDistribution(match: MatchState): "CAPITAL_SELECTION" | null {
  return match.settings.capitalsEnabled ? "CAPITAL_SELECTION" : null;
}

export interface AttackResult {
  match: MatchState;
  roll: BattleRoll;
  conquered: boolean;
  eliminatedPlayerId: string | null;
}

export interface TradeCardsResult {
  match: MatchState;
  tradeValue: number;
}

/** Resultado de uma ação que pode encerrar o turno (remanejar ou pular o remanejamento) —
 * `cardGrantedPlayerId` é o jogador que acabou de receber uma carta normal por ter
 * conquistado (seção 12), ou `null` quando ninguém recebeu. Só existe para o gateway poder
 * emitir o broadcast público opcional `match:card-granted`; o dado real (a carta em si) já
 * está em `match`, sempre. */
export interface EndTurnResult {
  match: MatchState;
  cardGrantedPlayerId: string | null;
}

export interface MatchServiceOptions {
  distributionTimeoutMs?: number;
}

export interface CreateMatchOptions {
  /** Só para testes: torna a distribuição de territórios/ordem de turno reproduzível. */
  randomSeed?: number;
}

export class MatchService {
  private readonly distributionTimeoutMs: number;
  private readonly pendingDistributionTimers = new Map<string, NodeJS.Timeout>();
  private readonly pendingTurnTimers = new Map<string, NodeJS.Timeout>();
  private readonly matchLocks = new Map<string, Promise<void>>();
  private onAutoResolved?: (match: MatchState) => void;

  constructor(
    private readonly repository: MatchRepository,
    options: MatchServiceOptions = {},
  ) {
    this.distributionTimeoutMs = options.distributionTimeoutMs ?? DEFAULT_DISTRIBUTION_TIMEOUT_MS;
  }

  /**
   * Serializa TODA leitura-modificação-escrita de uma mesma partida (ações de jogador via
   * socket E as resoluções automáticas de timeout de distribuição/turno), sem o que dois
   * disparos concorrentes para o mesmo `matchId` podem ambos ler a mesma revisão, passar pelo
   * `guardMutation` (que só compara a revisão lida em memória, sem nenhum lock no banco) e
   * escrever por cima um do outro — o `save()` reescreve a tabela de territórios inteira a
   * partir do snapshot em memória de quem chamou, então quem grava por último apaga
   * silenciosamente a mudança de quem gravou primeiro ("lost update"), mesmo com os dois
   * `expectedRevision` corretos no momento em que cada um foi lido. Bug real encontrado e
   * confirmado no gate da Fase 5 (dois `PLACE_REINFORCEMENTS` concorrentes na mesma revisão
   * aplicaram os dois em vez de um rejeitar o outro — ver docs/DECISIONS.md). V1 roda um único
   * processo de servidor (sem Redis/microserviços, ver CLAUDE.md), então uma fila em memória por
   * `matchId` já resolve; encadeia cada nova chamada atrás da anterior (que nunca rejeita, só
   * para não travar a fila) e propaga o resultado/erro real de `fn` para quem chamou.
   */
  private async withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.matchLocks.get(matchId) ?? Promise.resolve();
    let result: T;
    let error: unknown;
    let failed = false;
    const run = previous.then(async () => {
      try {
        result = await fn();
      } catch (e) {
        failed = true;
        error = e;
      }
    });
    this.matchLocks.set(matchId, run);
    await run;
    if (this.matchLocks.get(matchId) === run) this.matchLocks.delete(matchId);
    if (failed) throw error;
    return result!;
  }

  /** Chamado quando um timeout (preparação ou turno) resolve automaticamente algo sem uma ação de jogador. */
  setAutoResolvedListener(listener: (match: MatchState) => void): void {
    this.onAutoResolved = listener;
  }

  async createMatch(room: LobbyState, options: CreateMatchOptions = {}): Promise<MatchState> {
    const existing = await this.repository.findByRoomId(room.roomId);
    if (existing) {
      throw new MatchDomainError("MATCH_ALREADY_EXISTS", "Esta sala já tem uma partida em andamento");
    }

    const participants = room.players.filter(isSeatedParticipant);
    if (participants.length < MIN_PARTICIPANTS_TO_START) {
      throw new MatchDomainError(
        "INVALID_PAYLOAD",
        `São necessários ao menos ${MIN_PARTICIPANTS_TO_START} participantes para iniciar a partida`,
      );
    }

    const map = loadMapDefinition(room.selectedMapId);
    const eligibleTerritories = room.settings.antarcticaEnabled
      ? map.territories
      : map.territories.filter((t) => !t.isAntarctic);

    const random: RandomSource = createSeededRandom(options.randomSeed ?? generateRandomSeed());

    // "Sortear a ordem dos jogadores" (seção 7.6 do prompt mestre).
    const turnOrder = shuffle(participants, random).map((p) => p.id);

    // "Distribuir os territórios aleatoriamente, com diferença máxima de um território entre
    // os jogadores": embaralha os territórios e distribui em round-robin pela ordem de turno.
    const shuffledTerritories = shuffle(eligibleTerritories, random);
    const territoryIdsByPlayer = new Map<string, string[]>(turnOrder.map((id) => [id, []]));
    const territories: TerritoryState[] = shuffledTerritories.map((territory, index) => {
      const ownerId = turnOrder[index % turnOrder.length]!;
      territoryIdsByPlayer.get(ownerId)!.push(territory.id);
      return { territoryId: territory.id, ownerId, troopCount: 1 }; // "Colocar uma tropa em cada território distribuído."
    });

    const usedColors = new Set(
      participants.map((p) => p.colorId).filter((c): c is RoomColorId => c !== null),
    );
    const fallbackColors = ROOM_COLOR_IDS.filter((c) => !usedColors.has(c));

    // Seção 15 (Fase 7): sorteio de objetivo secreto, um por jogador, só no modo
    // SECRET_OBJECTIVES — mesma fonte de aleatoriedade seedável do resto da criação da partida.
    // Nenhum módulo especial (capitais/fortaleza/aéreo) está ligado nesta versão, então o
    // conjunto elegível já exclui M12-M15 automaticamente (ver `isObjectiveEligible`).
    const objectiveAssignments =
      room.settings.victoryMode === "SECRET_OBJECTIVES"
        ? new Map(
            assignObjectives(turnOrder, new Set(), random).map((a) => [a.playerId, a]),
          )
        : null;

    const players: MatchPlayer[] = turnOrder.map((playerId, index) => {
      const lobbyPlayer = participants.find((p) => p.id === playerId)!;
      // Um jogador pode ter ficado pronto sem escolher cor no lobby; a partida precisa de
      // uma cor definitiva para cada jogador, então atribuímos a primeira ainda livre.
      const colorId = lobbyPlayer.colorId ?? fallbackColors.shift() ?? ROOM_COLOR_IDS[0]!;
      const ownedTerritoryCount = territoryIdsByPlayer.get(playerId)!.length;

      let objective: MatchObjective | null = null;
      const assignment = objectiveAssignments?.get(playerId);
      if (assignment) {
        const definition = OBJECTIVE_CATALOG[assignment.objectiveId];
        // "territóriosIniciais+10", calculado uma vez aqui e congelado dali em diante (nunca
        // recalculado) — só a meta TOTAL é ajustada por categoria (`adjustedTerritoryTarget`);
        // `null` para M01-M06, que só exigem continentes, sem meta numérica própria.
        const rawIndividualTarget = calculateIndividualTarget(ownedTerritoryCount);
        const individualTarget = adjustedTerritoryTarget(definition, rawIndividualTarget);
        objective = {
          objectiveId: assignment.objectiveId,
          targetPlayerId: assignment.targetPlayerId,
          individualTarget,
          completed: false,
          requirements: [],
        };
      }

      return {
        playerId,
        nickname: lobbyPlayer.nickname,
        avatarId: lobbyPlayer.avatarId,
        colorId,
        turnOrder: index,
        status: lobbyPlayer.status,
        isEliminated: false,
        // "Dar a cada jogador uma reserva inicial igual à quantidade de territórios que recebeu."
        troopsToPlace: ownedTerritoryCount,
        hasConfirmedInitialDistribution: false,
        regionReinforcements: {},
        hand: [],
        cardCount: 0,
        hasConqueredThisTurn: false,
        objective,
        eliminatedByPlayerId: null,
      };
    });

    const matchId = randomUUID();
    // Fase 6 — baralho de cartas normais (seção 12): embaralhado com a MESMA fonte de
    // aleatoriedade seedável da ordem de turno/distribuição de territórios acima, para a
    // partida inteira continuar reproduzível em teste com `randomSeed`.
    const cardDeck = createCardDeck(random, matchId);

    let match: MatchState = {
      matchId,
      roomId: room.roomId,
      mapId: room.selectedMapId,
      revision: 0,
      phase: "INITIAL_DISTRIBUTION",
      activePlayerId: null,
      turnOrder,
      players,
      territories,
      settings: room.settings,
      log: [
        makeLogEntry(
          "MATCH_STARTED",
          `A partida começou com ${players.length} jogadores. Distribuam suas tropas iniciais.`,
        ),
      ],
      turnNumber: 0,
      turnDeadline: null,
      pendingConquest: null,
      winnerId: null,
      victoryReason: null,
      winningObjectiveId: null,
      victoryAt: null,
      tradeIndex: 0,
      cardDeck,
      cardDiscardPile: [],
    };

    // Progresso inicial de cada objetivo (territórios já distribuídos acima) — mesma função
    // pura usada durante toda a partida, nunca uma versão simplificada só para o começo.
    if (objectiveAssignments) {
      for (const playerId of turnOrder) {
        match = this.refreshObjective(match, playerId, map);
      }
    }

    await this.repository.save(match);
    this.scheduleDistributionTimeout(match.matchId);
    return match;
  }

  async getMatch(matchId: string): Promise<MatchState> {
    const match = await this.repository.findById(matchId);
    if (!match) throw new MatchDomainError("MATCH_NOT_FOUND", "Partida não encontrada");
    return match;
  }

  async getMatchByRoomId(roomId: string): Promise<MatchState | undefined> {
    return this.repository.findByRoomId(roomId);
  }

  requireParticipant(match: MatchState, playerId: string): MatchPlayer {
    const player = match.players.find((p) => p.playerId === playerId);
    if (!player) {
      throw new MatchDomainError("NOT_A_PARTICIPANT", "Jogador não participa desta partida");
    }
    return player;
  }

  private async guardMutation(
    match: MatchState,
    actionId: string,
    expectedRevision: number,
  ): Promise<void> {
    if (expectedRevision !== match.revision) {
      throw new MatchDomainError(
        "STALE_REVISION",
        `Revisão esperada ${expectedRevision}, mas a atual é ${match.revision}`,
      );
    }
    if (await this.repository.hasProcessedAction(match.matchId, actionId)) {
      throw new MatchDomainError("DUPLICATE_ACTION", "Esta ação já foi processada");
    }
  }

  // ── Distribuição inicial (Fase 4, inalterado) ────────────────────────────────────────

  async placeInitialTroops(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    territoryId: string,
    troopCount: number,
  ): Promise<MatchState> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getMatch(matchId);
      await this.guardMutation(match, actionId, expectedRevision);

      if (match.phase !== "INITIAL_DISTRIBUTION") {
        throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na distribuição inicial");
      }
      const player = this.requireParticipant(match, playerId);
      if (player.hasConfirmedInitialDistribution) {
        throw new MatchDomainError("ALREADY_CONFIRMED", "Você já confirmou sua distribuição");
      }
      const territory = match.territories.find((t) => t.territoryId === territoryId);
      if (!territory || territory.ownerId !== playerId) {
        throw new MatchDomainError("NOT_YOUR_TERRITORY", "Este território não é seu");
      }
      if (troopCount > player.troopsToPlace) {
        throw new MatchDomainError("INSUFFICIENT_RESERVE", "Reserva insuficiente para essa jogada");
      }

      const territories = match.territories.map((t) =>
        t.territoryId === territoryId ? { ...t, troopCount: t.troopCount + troopCount } : t,
      );
      const players = match.players.map((p) =>
        p.playerId === playerId ? { ...p, troopsToPlace: p.troopsToPlace - troopCount } : p,
      );

      const updated: MatchState = { ...match, territories, players, revision: match.revision + 1 };
      await this.repository.save(updated, actionId, match.revision);
      return updated;
    });
  }

  async confirmInitialDistribution(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<MatchState> {
    return this.withMatchLock(matchId, () =>
      this.confirmInitialDistributionLocked(playerId, matchId, actionId, expectedRevision),
    );
  }

  private async confirmInitialDistributionLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<MatchState> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "INITIAL_DISTRIBUTION") {
      throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na distribuição inicial");
    }
    const player = this.requireParticipant(match, playerId);
    if (player.hasConfirmedInitialDistribution) {
      throw new MatchDomainError("ALREADY_CONFIRMED", "Você já confirmou sua distribuição");
    }
    if (player.troopsToPlace > 0) {
      throw new MatchDomainError(
        "INVALID_PAYLOAD",
        "Distribua toda a reserva antes de confirmar",
      );
    }

    const players = match.players.map((p) =>
      p.playerId === playerId ? { ...p, hasConfirmedInitialDistribution: true } : p,
    );
    const map = loadMapDefinition(match.mapId);
    const updated = this.applyDistributionProgress(
      { ...match, players, revision: match.revision + 1 },
      map,
    );
    await this.repository.save(updated, undefined, match.revision);
    if (updated.phase !== "INITIAL_DISTRIBUTION") {
      this.cancelDistributionTimeout(matchId);
    }
    return updated;
  }

  private applyDistributionProgress(match: MatchState, map: MapDefinition): MatchState {
    const allConfirmed = match.players.every((p) => p.hasConfirmedInitialDistribution);
    if (!allConfirmed) return match;
    const withLog: MatchState = {
      ...match,
      log: [
        ...match.log,
        makeLogEntry(
          "INITIAL_DISTRIBUTION_COMPLETED",
          "Todos os jogadores concluíram a distribuição inicial.",
        ),
      ],
    };
    const capitalPhase = nextPhaseAfterDistribution(withLog);
    if (capitalPhase) return { ...withLog, phase: capitalPhase };
    return this.beginTurnFor(withLog, match.turnOrder[0]!, map);
  }

  private cancelDistributionTimeout(matchId: string): void {
    const timer = this.pendingDistributionTimers.get(matchId);
    if (timer) {
      clearTimeout(timer);
      this.pendingDistributionTimers.delete(matchId);
    }
  }

  private scheduleDistributionTimeout(matchId: string): void {
    this.cancelDistributionTimeout(matchId);
    const timer = setTimeout(() => {
      this.pendingDistributionTimers.delete(matchId);
      // STALE_REVISION aqui só pode significar que outro processo/ação já resolveu esta
      // partida entre o disparo do timer e a tentativa de gravar — nada a fazer além de
      // ignorar (o resultado real já está persistido por quem venceu a corrida). Qualquer
      // outro erro é inesperado; loga em vez de derrubar o processo por uma rejeição sem dono.
      this.finalizeDistributionTimeout(matchId).catch((error: unknown) => {
        if (error instanceof MatchDomainError && error.code === "STALE_REVISION") return;
        console.error("[match-service] finalizeDistributionTimeout falhou", error);
      });
    }, this.distributionTimeoutMs);
    timer.unref?.();
    this.pendingDistributionTimers.set(matchId, timer);
  }

  /**
   * Prazo de preparação esgotado (padrão 120s — seção 16 do prompt mestre): quem não
   * confirmou vira AFK e recebe distribuição automática nos próprios territórios com menos
   * tropas, empatando pela ordem estável de ID.
   */
  private async finalizeDistributionTimeout(matchId: string): Promise<void> {
    return this.withMatchLock(matchId, () => this.finalizeDistributionTimeoutLocked(matchId));
  }

  private async finalizeDistributionTimeoutLocked(matchId: string): Promise<void> {
    const match = await this.repository.findById(matchId);
    if (!match || match.phase !== "INITIAL_DISTRIBUTION") return;

    const stragglers = match.players.filter((p) => !p.hasConfirmedInitialDistribution);
    if (stragglers.length === 0) return;

    let territories = match.territories;
    let players = match.players;
    const log = [...match.log];

    for (const straggler of stragglers) {
      const ownTerritoryIds = territories
        .filter((t) => t.ownerId === straggler.playerId)
        .map((t) => t.territoryId)
        .sort((a, b) => a.localeCompare(b)); // ordem estável de ID

      let remaining = straggler.troopsToPlace;
      while (remaining > 0 && ownTerritoryIds.length > 0) {
        let targetId = ownTerritoryIds[0]!;
        let targetTroops = territories.find((t) => t.territoryId === targetId)!.troopCount;
        for (const id of ownTerritoryIds) {
          const troops = territories.find((t) => t.territoryId === id)!.troopCount;
          if (troops < targetTroops) {
            targetId = id;
            targetTroops = troops;
          }
        }
        territories = territories.map((t) =>
          t.territoryId === targetId ? { ...t, troopCount: t.troopCount + 1 } : t,
        );
        remaining -= 1;
      }

      players = players.map((p) =>
        p.playerId === straggler.playerId
          ? { ...p, status: "AFK", troopsToPlace: 0, hasConfirmedInitialDistribution: true }
          : p,
      );
      log.push(
        makeLogEntry(
          "AFK_AUTO_DISTRIBUTION",
          `${straggler.nickname} estava ausente na preparação; o servidor distribuiu a reserva automaticamente.`,
        ),
      );
    }

    const map = loadMapDefinition(match.mapId);
    const updated = this.applyDistributionProgress(
      { ...match, players, territories, log, revision: match.revision + 1 },
      map,
    );
    await this.repository.save(updated, undefined, match.revision);
    this.onAutoResolved?.(updated);
  }

  // ── Turno terrestre: reforço, ataque, remanejamento (Fase 5) ─────────────────────────

  /**
   * Inicia o turno de `playerId`: calcula reforço base + bônus regional (seção 9), define
   * o prazo do turno (um único relógio por turno — seção 16) e agenda o timeout. Se o
   * jogador já está AFK/ABANDONED, pula o turno dele imediatamente sem esperar o
   * cronômetro de novo (mesma seção).
   */
  private beginTurnFor(
    match: MatchState,
    playerId: string,
    map: MapDefinition,
    options: { visited?: Set<string>; forceActive?: boolean } = {},
  ): MatchState {
    // Seção 15: Dominação sustentada é verificada "no início de todo turno" — inclusive o
    // primeiro turno da partida e turnos resolvidos automaticamente por AFK (nenhum destes
    // chama `beginTurnFor` por outro caminho). Sem estado "pendente": como só um jogador age
    // por turno, reavaliar aqui é operacionalmente idêntico a "manter até o início do próximo
    // turno" (ver docs/DECISIONS.md, Fase 7 Bloco 7.0).
    if (match.settings.victoryMode === "DOMINATION") {
      const totalTerritories = match.territories.length;
      const dominator = match.players.find(
        (p) => !p.isEliminated && hasSustainedDomination(territoryCountOf(match, p.playerId), totalTerritories),
      );
      if (dominator) {
        return this.declareVictory(match, dominator.playerId, "DOMINATION", null);
      }
    }

    const owners = ownerByTerritoryId(match);
    const territoryCount = territoryCountOf(match, playerId);
    const base = calculateBaseReinforcements(territoryCount);
    const regionBonuses = calculateRegionReinforcements(map, playerId, owners);
    const regionReinforcements = Object.fromEntries(
      regionBonuses.map((r) => [r.regionId, r.amount]),
    );
    const totalRegionBonus = regionBonuses.reduce((sum, r) => sum + r.amount, 0);

    const players = match.players.map((p) =>
      p.playerId === playerId
        ? { ...p, troopsToPlace: base, regionReinforcements, hasConqueredThisTurn: false }
        : p,
    );

    const regionSummary = totalRegionBonus > 0 ? ` + ${totalRegionBonus} de bônus regional` : "";
    const updated: MatchState = {
      ...match,
      players,
      phase: "TURN_REINFORCEMENT",
      activePlayerId: playerId,
      turnNumber: match.turnNumber + 1,
      turnDeadline: new Date(Date.now() + match.settings.turnDurationSeconds * 1000).toISOString(),
      pendingConquest: null,
      log: [
        ...match.log,
        makeLogEntry(
          "TURN_STARTED",
          `Turno de ${nicknameOf(match, playerId)}: ${base} reforço(s) livre(s)${regionSummary}.`,
        ),
      ],
    };

    const player = updated.players.find((p) => p.playerId === playerId)!;
    if (!options.forceActive && (player.status === "AFK" || player.status === "ABANDONED")) {
      return this.forceEndTurnForAFK(updated, playerId, map, options.visited ?? new Set([playerId]));
    }

    this.scheduleTurnTimeout(updated.matchId, playerId, updated.turnDeadline!);
    return updated;
  }

  /** Verifica "eliminar todos os adversários" (seção 15) — vitória imediata. */
  private checkForGameOver(match: MatchState): MatchState {
    const alive = match.players.filter((p) => !p.isEliminated);
    if (alive.length > 1) return match;
    const winner = alive[0];
    if (winner) return this.declareVictory(match, winner.playerId, "ELIMINATION", null);
    // Inatingível em prática (a partida sempre começa com >=2 jogadores — MIN_PARTICIPANTS_TO_START),
    // mas preservado como estado terminal seguro caso `alive.length` chegue a zero.
    this.cancelTurnTimeout(match.matchId);
    return {
      ...match,
      phase: "GAME_OVER",
      activePlayerId: null,
      turnDeadline: null,
      pendingConquest: null,
      winnerId: null,
      victoryReason: null,
      winningObjectiveId: null,
      victoryAt: null,
      log: [...match.log, makeLogEntry("GAME_OVER", "A partida terminou.")],
    };
  }

  /**
   * Único ponto que encerra a partida (seção 16: "encerramento idempotente", "só um vencedor
   * pode ser registrado"). Cancela o cronômetro de turno (não há mais turnos depois disto),
   * bloqueia implicitamente qualquer ação nova porque toda ação exige `match.phase` igual à
   * fase esperada e nenhuma delas aceita `"GAME_OVER"`.
   */
  private declareVictory(
    match: MatchState,
    winnerId: string,
    reason: VictoryReason,
    objectiveId: ObjectiveId | null,
  ): MatchState {
    this.cancelTurnTimeout(match.matchId);
    const winner = match.players.find((p) => p.playerId === winnerId);
    const reasonText =
      reason === "DOMINATION"
        ? "dominação sustentada (60% do mapa)"
        : reason === "OBJECTIVE"
          ? "cumprimento do objetivo secreto"
          : "eliminação de todos os adversários";
    return {
      ...match,
      phase: "GAME_OVER",
      activePlayerId: null,
      turnDeadline: null,
      pendingConquest: null,
      winnerId,
      victoryReason: reason,
      winningObjectiveId: objectiveId,
      victoryAt: new Date().toISOString(),
      log: [
        ...match.log,
        makeLogEntry("GAME_OVER", `${winner?.nickname ?? winnerId} venceu a partida — ${reasonText}.`),
      ],
    };
  }

  /**
   * Recalcula o progresso do objetivo secreto de `playerId` do zero (nunca incremental) e
   * grava de volta no estado — só para EXIBIÇÃO em tempo real (seção 16: progresso visível
   * durante a partida). Nunca declara vitória sozinho; quem decide o MOMENTO da verificação de
   * vitória é sempre `advanceToNextPlayer` (seção 15: "verificar a missão no fim do turno do
   * dono"), nunca uma conquista isolada no meio do turno.
   */
  private refreshObjective(match: MatchState, playerId: string, map: MapDefinition): MatchState {
    const player = match.players.find((p) => p.playerId === playerId);
    if (!player?.objective) return match;
    const { completed, requirements } = buildObjectiveProgress(
      map,
      match,
      playerId,
      player.objective.objectiveId,
      player.objective.targetPlayerId,
      player.objective.individualTarget,
    );
    const updatedObjective: MatchObjective = { ...player.objective, completed, requirements };
    const players = match.players.map((p) =>
      p.playerId === playerId ? { ...p, objective: updatedObjective } : p,
    );
    return { ...match, players };
  }

  /** Reforços perdidos, sem redistribuição (regra geral de turno — diferente da exceção de preparação), e passa a vez. */
  private forceEndTurnForAFK(
    match: MatchState,
    playerId: string,
    map: MapDefinition,
    visited: Set<string>,
  ): MatchState {
    const player = match.players.find((p) => p.playerId === playerId)!;
    const players = match.players.map((p) =>
      p.playerId === playerId ? { ...p, troopsToPlace: 0, regionReinforcements: {} } : p,
    );
    const log = [
      ...match.log,
      makeLogEntry(
        "TURN_SKIPPED_AFK",
        `${player.nickname} está ausente; o turno foi encerrado automaticamente (reforços perdidos).`,
      ),
    ];
    return this.advanceToNextPlayer({ ...match, players, log }, map, visited);
  }

  /**
   * Passa a vez ao próximo jogador vivo na ordem de turno, ou declara vitória se restar só
   * um. `visited` detecta quando já demos a volta completa sem achar ninguém que não esteja
   * AFK/ABANDONED (todos os jogadores vivos ausentes ao mesmo tempo) — sem isso, o pulo
   * automático de turno recursaria para sempre entre os mesmos jogadores ausentes. Nesse
   * caso, ativa o próximo da ordem mesmo assim, com um cronômetro normal: se ninguém
   * reconectar, o próprio timeout do turno resolve o pulo seguinte mais tarde.
   */
  private advanceToNextPlayer(
    match: MatchState,
    map: MapDefinition,
    visited: Set<string> = new Set(),
  ): MatchState {
    // Encerramento idempotente (seção 16): uma partida já finalizada nunca deveria chegar aqui
    // de novo, mas a guarda evita reabrir turno/estado caso algum caminho futuro chame isto
    // depois do fim de jogo.
    if (match.phase === "GAME_OVER") return match;

    this.cancelTurnTimeout(match.matchId);

    const withCardGrant = match.activePlayerId
      ? this.grantConquestCardIfEarned(match, match.activePlayerId)
      : match;

    // Seção 15: "verificar a missão no fim do turno do dono" — mesmo passo da concessão de
    // carta acima, sempre sobre quem está ENCERRANDO o turno (não o próximo a jogar).
    const withObjectiveRefresh =
      withCardGrant.activePlayerId && withCardGrant.settings.victoryMode === "SECRET_OBJECTIVES"
        ? this.refreshObjective(withCardGrant, withCardGrant.activePlayerId, map)
        : withCardGrant;

    const departingObjective = withObjectiveRefresh.activePlayerId
      ? withObjectiveRefresh.players.find((p) => p.playerId === withObjectiveRefresh.activePlayerId)?.objective
      : null;
    if (departingObjective?.completed) {
      return this.declareVictory(
        withObjectiveRefresh,
        withObjectiveRefresh.activePlayerId!,
        "OBJECTIVE",
        departingObjective.objectiveId,
      );
    }

    const afterGameOver = this.checkForGameOver(withObjectiveRefresh);
    if (afterGameOver.phase === "GAME_OVER") return afterGameOver;

    if (withObjectiveRefresh.activePlayerId) visited.add(withObjectiveRefresh.activePlayerId);

    const currentIndex = withObjectiveRefresh.turnOrder.indexOf(withObjectiveRefresh.activePlayerId!);
    const orderLength = withObjectiveRefresh.turnOrder.length;
    for (let step = 1; step <= orderLength; step += 1) {
      const candidateId = withObjectiveRefresh.turnOrder[(currentIndex + step) % orderLength]!;
      const candidate = withObjectiveRefresh.players.find((p) => p.playerId === candidateId)!;
      if (candidate.isEliminated) continue;
      if (visited.has(candidateId)) {
        return this.beginTurnFor(withObjectiveRefresh, candidateId, map, { forceActive: true });
      }
      return this.beginTurnFor(withObjectiveRefresh, candidateId, map, { visited });
    }
    return withObjectiveRefresh; // inatingível: checkForGameOver já garante >1 jogador vivo aqui
  }

  /**
   * Seção 12 (Fase 6): concede no máximo uma carta normal ao jogador que está encerrando o
   * turno, só se `hasConqueredThisTurn` estiver marcado (ver `attackLocked`). Funciona
   * igualmente para fim de turno voluntário (remanejamento/pular remanejamento) e para AFK no
   * meio do turno (`finalizeTurnTimeoutLocked` → `forceEndTurnForAFK` → aqui): um jogador que
   * nunca chegou a atacar simplesmente nunca teve o flag marcado, então nunca recebe carta —
   * sem precisar checar `status` aqui. Reembaralha o descarte automaticamente se o monte
   * acabar (seção 12).
   */
  private grantConquestCardIfEarned(match: MatchState, playerId: string): MatchState {
    const player = match.players.find((p) => p.playerId === playerId);
    if (!player || !player.hasConqueredThisTurn) return match;

    const random = createSeededRandom(generateRandomSeed());
    const { card, deck, discardPile } = drawCard(match.cardDeck, match.cardDiscardPile, random);
    const players = match.players.map((p) =>
      p.playerId === playerId ? { ...p, hand: [...p.hand, card], cardCount: p.cardCount + 1 } : p,
    );
    return {
      ...match,
      players,
      cardDeck: deck,
      cardDiscardPile: discardPile,
      log: [
        ...match.log,
        makeLogEntry("CARD_GRANTED", `${nicknameOf(match, playerId)} recebeu uma carta por conquistar um território neste turno.`),
      ],
    };
  }

  private cancelTurnTimeout(matchId: string): void {
    const timer = this.pendingTurnTimers.get(matchId);
    if (timer) {
      clearTimeout(timer);
      this.pendingTurnTimers.delete(matchId);
    }
  }

  private scheduleTurnTimeout(matchId: string, playerId: string, deadlineIso: string): void {
    this.cancelTurnTimeout(matchId);
    const delay = Math.max(0, new Date(deadlineIso).getTime() - Date.now());
    const timer = setTimeout(() => {
      this.pendingTurnTimers.delete(matchId);
      this.finalizeTurnTimeout(matchId, playerId).catch((error: unknown) => {
        if (error instanceof MatchDomainError && error.code === "STALE_REVISION") return;
        console.error("[match-service] finalizeTurnTimeout falhou", error);
      });
    }, delay);
    timer.unref?.();
    this.pendingTurnTimers.set(matchId, timer);
  }

  /**
   * Prazo do turno esgotado (seção 16): marca o jogador como AFK e encerra o turno
   * imediatamente — reforços pendentes são perdidos, sem ataque nem remanejamento.
   */
  private async finalizeTurnTimeout(matchId: string, playerId: string): Promise<void> {
    return this.withMatchLock(matchId, () => this.finalizeTurnTimeoutLocked(matchId, playerId));
  }

  private async finalizeTurnTimeoutLocked(matchId: string, playerId: string): Promise<void> {
    const match = await this.repository.findById(matchId);
    if (!match || match.activePlayerId !== playerId) return;
    if (!["TURN_REINFORCEMENT", "TURN_ATTACK", "TURN_REDEPLOYMENT"].includes(match.phase)) return;

    const map = loadMapDefinition(match.mapId);
    const players = match.players.map((p) =>
      p.playerId === playerId ? { ...p, status: "AFK" as MatchPlayerConnectionStatus } : p,
    );
    const marked: MatchState = {
      ...match,
      players,
      log: [
        ...match.log,
        makeLogEntry(
          "TURN_TIMEOUT",
          `${nicknameOf(match, playerId)} não agiu a tempo e foi marcado como ausente.`,
        ),
      ],
    };
    const resolved = this.forceEndTurnForAFK(marked, playerId, map, new Set([playerId]));
    const updated: MatchState = { ...resolved, revision: match.revision + 1 };
    await this.repository.save(updated, undefined, match.revision);
    this.onAutoResolved?.(updated);
  }

  async placeReinforcement(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    territoryId: string,
    troopCount: number,
  ): Promise<MatchState> {
    return this.withMatchLock(matchId, () =>
      this.placeReinforcementLocked(playerId, matchId, actionId, expectedRevision, territoryId, troopCount),
    );
  }

  private async placeReinforcementLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    territoryId: string,
    troopCount: number,
  ): Promise<MatchState> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "TURN_REINFORCEMENT") {
      throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na fase de reforço");
    }
    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }
    const player = this.requireParticipant(match, playerId);
    const territory = match.territories.find((t) => t.territoryId === territoryId);
    if (!territory || territory.ownerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TERRITORY", "Este território não é seu");
    }

    const map = loadMapDefinition(match.mapId);
    const regionId = map.territoriesById.get(territoryId)?.regionId;
    const regionAvailable = regionId ? (player.regionReinforcements[regionId] ?? 0) : 0;
    const totalAvailable = player.troopsToPlace + regionAvailable;
    if (troopCount > totalAvailable) {
      throw new MatchDomainError("INSUFFICIENT_RESERVE", "Reserva insuficiente para essa jogada");
    }

    // Reforço regional é gasto primeiro (só pode ir dentro da própria região de qualquer
    // forma); o restante sai da reserva livre.
    const fromRegion = Math.min(troopCount, regionAvailable);
    const fromFree = troopCount - fromRegion;

    const territories = match.territories.map((t) =>
      t.territoryId === territoryId ? { ...t, troopCount: t.troopCount + troopCount } : t,
    );
    const players = match.players.map((p) => {
      if (p.playerId !== playerId) return p;
      const nextRegion = { ...p.regionReinforcements };
      if (regionId && fromRegion > 0) {
        const remaining = (nextRegion[regionId] ?? 0) - fromRegion;
        if (remaining > 0) nextRegion[regionId] = remaining;
        else delete nextRegion[regionId];
      }
      return { ...p, troopsToPlace: p.troopsToPlace - fromFree, regionReinforcements: nextRegion };
    });

    const updated: MatchState = { ...match, territories, players, revision: match.revision + 1 };
    await this.repository.save(updated, actionId, match.revision);
    return updated;
  }

  async confirmReinforcements(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<MatchState> {
    return this.withMatchLock(matchId, () =>
      this.confirmReinforcementsLocked(playerId, matchId, actionId, expectedRevision),
    );
  }

  private async confirmReinforcementsLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<MatchState> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "TURN_REINFORCEMENT") {
      throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na fase de reforço");
    }
    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }
    const player = this.requireParticipant(match, playerId);
    const regionRemaining = Object.values(player.regionReinforcements).reduce((a, b) => a + b, 0);
    if (player.troopsToPlace > 0 || regionRemaining > 0) {
      throw new MatchDomainError("INVALID_PAYLOAD", "Distribua toda a reserva antes de confirmar");
    }
    // Seção 12 (Fase 6): com 5 cartas ou mais no início do turno, a troca é obrigatória antes
    // de confirmar o reforço (ver prova combinatória em docs/DECISIONS.md — sempre existe um
    // conjunto válido a partir de 5 cartas, então basta checar a quantidade aqui).
    if (mustTradeCards(player.cardCount)) {
      throw new MatchDomainError(
        "MANDATORY_TRADE_PENDING",
        "Troque um conjunto de 3 cartas antes de confirmar o reforço",
      );
    }

    const updated: MatchState = {
      ...match,
      phase: "TURN_ATTACK",
      revision: match.revision + 1,
      log: [
        ...match.log,
        makeLogEntry("REINFORCEMENTS_CONFIRMED", `${player.nickname} concluiu o reforço.`),
      ],
    };
    await this.repository.save(updated, actionId, match.revision);
    return updated;
  }

  /**
   * Troca de um conjunto de 3 cartas (seção 12, Fase 6). Só durante a própria fase de
   * reforço do jogador ativo, ANTES de confirmar o fim do reforço (seção 8: "permitir troca
   * de cartas normais" vem antes de "distribuir todos os reforços" na ordem do turno) — nunca
   * durante ataque, remanejamento ou turno de outro jogador. Pode ser chamada mais de uma vez
   * no mesmo turno enquanto o jogador ainda tiver um conjunto válido (sem limite documentado
   * de "uma troca por turno"), embora isso raramente aconteça na prática: o ganho de no
   * máximo uma carta por turno mantém a mão perto de 5 na maior parte do tempo.
   */
  async tradeCards(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    cardIds: string[],
  ): Promise<TradeCardsResult> {
    return this.withMatchLock(matchId, () =>
      this.tradeCardsLocked(playerId, matchId, actionId, expectedRevision, cardIds),
    );
  }

  private async tradeCardsLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    cardIds: string[],
  ): Promise<TradeCardsResult> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "TURN_REINFORCEMENT") {
      throw new MatchDomainError("PHASE_MISMATCH", "Só é possível trocar cartas na fase de reforço");
    }
    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }
    const player = this.requireParticipant(match, playerId);

    const uniqueIds = new Set(cardIds);
    if (uniqueIds.size !== 3) {
      throw new MatchDomainError("INVALID_PAYLOAD", "Escolha exatamente 3 cartas diferentes");
    }
    const selected = cardIds.map((id) => player.hand.find((card) => card.id === id));
    if (selected.some((card) => !card)) {
      throw new MatchDomainError("CARD_NOT_IN_HAND", "Uma ou mais cartas não estão na sua mão");
    }
    const symbols = selected.map((card) => card!.symbol);
    if (!isValidCardSet(symbols)) {
      throw new MatchDomainError(
        "INVALID_CARD_SET",
        "O conjunto precisa ser três símbolos iguais ou um de cada símbolo",
      );
    }

    const tradeValue = tradeValueForIndex(match.tradeIndex);
    const players = match.players.map((p) => {
      if (p.playerId !== playerId) return p;
      const remainingHand = p.hand.filter((card) => !uniqueIds.has(card.id));
      return { ...p, hand: remainingHand, cardCount: remainingHand.length, troopsToPlace: p.troopsToPlace + tradeValue };
    });

    const updated: MatchState = {
      ...match,
      players,
      tradeIndex: match.tradeIndex + 1,
      cardDiscardPile: [...match.cardDiscardPile, ...(selected as Card[])],
      revision: match.revision + 1,
      log: [
        ...match.log,
        makeLogEntry(
          "CARDS_TRADED",
          `${player.nickname} trocou um conjunto de cartas e recebeu ${tradeValue} reforço(s).`,
        ),
      ],
    };
    await this.repository.save(updated, actionId, match.revision);
    return { match: updated, tradeValue };
  }

  async attack(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    originTerritoryId: string,
    targetTerritoryId: string,
    options: { randomSeed?: number } = {},
  ): Promise<AttackResult> {
    return this.withMatchLock(matchId, () =>
      this.attackLocked(playerId, matchId, actionId, expectedRevision, originTerritoryId, targetTerritoryId, options),
    );
  }

  private async attackLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    originTerritoryId: string,
    targetTerritoryId: string,
    options: { randomSeed?: number } = {},
  ): Promise<AttackResult> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "TURN_ATTACK") {
      throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na fase de ataque");
    }
    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }
    if (match.pendingConquest) {
      throw new MatchDomainError(
        "PENDING_CONQUEST_MOVE",
        "Mova as tropas para o território conquistado antes de continuar",
      );
    }

    const origin = match.territories.find((t) => t.territoryId === originTerritoryId);
    if (!origin || origin.ownerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TERRITORY", "O território de origem não é seu");
    }
    const target = match.territories.find((t) => t.territoryId === targetTerritoryId);
    if (!target || target.ownerId === null || target.ownerId === playerId) {
      throw new MatchDomainError("NOT_YOUR_TERRITORY", "O alvo precisa pertencer a outro jogador");
    }

    const map = loadMapDefinition(match.mapId);
    if (!areTerritoriesAdjacent(map, originTerritoryId, targetTerritoryId)) {
      throw new MatchDomainError("NOT_ADJACENT", "Origem e alvo não estão conectados");
    }
    if (origin.troopCount < 2) {
      throw new MatchDomainError(
        "INSUFFICIENT_TROOPS",
        "A origem precisa de pelo menos duas tropas para atacar",
      );
    }

    // Iteração 5.5 — dados automáticos: nem o atacante nem o defensor escolhem a quantidade de
    // dados. Os dois usam sempre o máximo permitido pelas próprias tropas, calculado aqui a
    // partir do estado real da partida — nunca de um campo enviado pelo cliente (o payload de
    // ataque nem tem mais esse campo, ver AttackActionSchema). Isso vale igualmente para
    // qualquer status de jogador (conectado, desconectado, AFK ou ABANDONED): a automação nunca
    // olha `player.status`, então o comportamento já é o mesmo em todos os casos.
    const attackerDiceCount = automaticAttackerDiceCount(origin.troopCount);
    const defenderDiceCount = automaticDefenderDiceCount(target.troopCount);
    const random = createSeededRandom(options.randomSeed ?? generateRandomSeed());
    const roll = resolveBattleRoll(attackerDiceCount, defenderDiceCount, random);

    let territories = match.territories.map((t) => {
      if (t.territoryId === originTerritoryId) {
        return { ...t, troopCount: t.troopCount - roll.attackerLosses };
      }
      if (t.territoryId === targetTerritoryId) {
        return { ...t, troopCount: Math.max(0, t.troopCount - roll.defenderLosses) };
      }
      return t;
    });

    const defenderId = target.ownerId;
    const updatedTarget = territories.find((t) => t.territoryId === targetTerritoryId)!;
    const conquered = updatedTarget.troopCount <= 0;

    let pendingConquest: PendingConquest | null = null;
    let eliminatedPlayerId: string | null = null;
    let players = match.players;
    let cardDiscardPile = match.cardDiscardPile;
    const log = [
      ...match.log,
      makeLogEntry(
        "ATTACK_RESOLVED",
        // Iteração 5.8: o HUD compacto esconde os dados por padrão atrás do popover "Ver
        // dados" — o log passa a ser o único registro sempre visível do resultado completo da
        // rolagem, não só das baixas agregadas, então os valores dos dados entram na mensagem.
        `${nicknameOf(match, playerId)} atacou ${nicknameOf(match, defenderId)} (${originTerritoryId} → ${targetTerritoryId}): dados atacante [${roll.attackerDice.join(", ")}] × dados defensor [${roll.defenderDice.join(", ")}] — atacante perdeu ${roll.attackerLosses}, defensor perdeu ${roll.defenderLosses}.`,
      ),
    ];

    if (conquered) {
      // Matematicamente garantido: uma rolagem só zera o alvo quando o atacante vence
      // todos os pares comparados, ou seja, o atacante não perde tropa nenhuma NESSA
      // rolagem — a origem sempre sobra com pelo menos as 2 tropas mínimas exigidas para
      // iniciar o ataque, então minTroops/maxTroops abaixo nunca ficam com o intervalo vazio.
      const originAfterBattle = territories.find((t) => t.territoryId === originTerritoryId)!;
      territories = territories.map((t) =>
        t.territoryId === targetTerritoryId ? { ...t, ownerId: playerId, troopCount: 0 } : t,
      );
      // Iteração 5.7: o avanço obrigatório pós-conquista tem um teto próprio
      // (POST_CONQUEST_MAX_ADVANCE, ver packages/game-engine/src/conquest.ts), diferente do
      // remanejamento comum — que continua limitado só por troopCount - 1 da origem, sem teto
      // fixo (ver `redeployLocked` mais abaixo, inalterado).
      const { minTroops, maxTroops } = postConquestAdvanceRange(originAfterBattle.troopCount);
      pendingConquest = {
        originTerritoryId,
        conqueredTerritoryId: targetTerritoryId,
        minTroops,
        maxTroops,
      };
      log.push(
        makeLogEntry(
          "TERRITORY_CONQUERED",
          `${nicknameOf(match, playerId)} conquistou ${targetTerritoryId}.`,
        ),
      );
      // Seção 12 (Fase 6): no máximo uma carta normal ao FIM do turno, só se o jogador
      // conquistou ao menos um território — a concessão em si acontece em
      // `advanceToNextPlayer`, aqui só marcamos que a condição foi satisfeita. Marcar a cada
      // conquista (não só na primeira do turno) é inofensivo: o flag é booleano, uma segunda
      // conquista no mesmo turno não concede uma segunda carta.
      players = players.map((p) => (p.playerId === playerId ? { ...p, hasConqueredThisTurn: true } : p));

      const defenderRemaining = territories.filter((t) => t.ownerId === defenderId).length;
      if (defenderRemaining === 0) {
        // Seção 12: "ao eliminar um jogador, descartar suas cartas na regra inicial" — vão
        // para o descarte, nunca para quem eliminou.
        const defender = players.find((p) => p.playerId === defenderId)!;
        cardDiscardPile = [...cardDiscardPile, ...defender.hand];
        players = players.map((p) =>
          p.playerId === defenderId
            ? { ...p, isEliminated: true, hand: [], cardCount: 0, eliminatedByPlayerId: playerId }
            : p,
        );
        eliminatedPlayerId = defenderId;
        log.push(
          makeLogEntry("PLAYER_ELIMINATED", `${nicknameOf(match, defenderId)} foi eliminado.`),
        );
      }
    }

    let updated: MatchState = {
      ...match,
      territories,
      players,
      pendingConquest,
      cardDiscardPile,
      log,
      revision: match.revision + 1,
    };
    // Progresso ao vivo (seção 16): só reflete o que já mudou de dono nesta jogada, nunca
    // decide vitória aqui — o momento de verificação continua sendo o fim do turno do dono
    // (`advanceToNextPlayer`), mesmo quando a conquista já cumpre o objetivo tecnicamente.
    if (conquered && match.settings.victoryMode === "SECRET_OBJECTIVES") {
      updated = this.refreshObjective(updated, playerId, map);
    }
    if (eliminatedPlayerId) {
      updated = this.checkForGameOver(updated);
    }

    await this.repository.save(updated, actionId, match.revision);
    return { match: updated, roll, conquered, eliminatedPlayerId };
  }

  async postConquestMove(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    troopCount: number,
  ): Promise<MatchState> {
    return this.withMatchLock(matchId, () =>
      this.postConquestMoveLocked(playerId, matchId, actionId, expectedRevision, troopCount),
    );
  }

  private async postConquestMoveLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    troopCount: number,
  ): Promise<MatchState> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }
    if (!match.pendingConquest) {
      throw new MatchDomainError("INVALID_PAYLOAD", "Não há conquista pendente de movimentação");
    }
    const { originTerritoryId, conqueredTerritoryId, minTroops, maxTroops } = match.pendingConquest;
    if (troopCount < minTroops || troopCount > maxTroops) {
      throw new MatchDomainError(
        "INVALID_TROOP_COUNT",
        `Mova entre ${minTroops} e ${maxTroops} tropas`,
      );
    }

    const territories = match.territories.map((t) => {
      if (t.territoryId === originTerritoryId) return { ...t, troopCount: t.troopCount - troopCount };
      if (t.territoryId === conqueredTerritoryId) return { ...t, troopCount: t.troopCount + troopCount };
      return t;
    });

    const updated: MatchState = {
      ...match,
      territories,
      pendingConquest: null,
      revision: match.revision + 1,
    };
    await this.repository.save(updated, actionId, match.revision);
    return updated;
  }

  async endAttackPhase(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<MatchState> {
    return this.withMatchLock(matchId, () => this.endAttackPhaseLocked(playerId, matchId, actionId, expectedRevision));
  }

  private async endAttackPhaseLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<MatchState> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "TURN_ATTACK") {
      throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na fase de ataque");
    }
    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }
    if (match.pendingConquest) {
      throw new MatchDomainError(
        "PENDING_CONQUEST_MOVE",
        "Mova as tropas para o território conquistado antes de continuar",
      );
    }

    const updated: MatchState = {
      ...match,
      phase: "TURN_REDEPLOYMENT",
      revision: match.revision + 1,
      log: [
        ...match.log,
        makeLogEntry("ATTACK_PHASE_ENDED", `${nicknameOf(match, playerId)} encerrou os ataques.`),
      ],
    };
    await this.repository.save(updated, actionId, match.revision);
    return updated;
  }

  async redeploy(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    originTerritoryId: string,
    destinationTerritoryId: string,
    troopCount: number,
  ): Promise<EndTurnResult> {
    return this.withMatchLock(matchId, () =>
      this.redeployLocked(playerId, matchId, actionId, expectedRevision, originTerritoryId, destinationTerritoryId, troopCount),
    );
  }

  private async redeployLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
    originTerritoryId: string,
    destinationTerritoryId: string,
    troopCount: number,
  ): Promise<EndTurnResult> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "TURN_REDEPLOYMENT") {
      throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na fase de remanejamento");
    }
    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }
    if (originTerritoryId === destinationTerritoryId) {
      throw new MatchDomainError("INVALID_PAYLOAD", "Origem e destino precisam ser diferentes");
    }
    const origin = match.territories.find((t) => t.territoryId === originTerritoryId);
    const destination = match.territories.find((t) => t.territoryId === destinationTerritoryId);
    if (!origin || origin.ownerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TERRITORY", "O território de origem não é seu");
    }
    if (!destination || destination.ownerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TERRITORY", "O território de destino não é seu");
    }
    if (troopCount >= origin.troopCount) {
      throw new MatchDomainError(
        "INSUFFICIENT_TROOPS",
        "Precisa deixar ao menos uma tropa na origem",
      );
    }

    const map = loadMapDefinition(match.mapId);
    const owners = ownerByTerritoryId(match);
    if (!hasOwnedPath(map, owners, playerId, originTerritoryId, destinationTerritoryId)) {
      throw new MatchDomainError(
        "NO_OWNED_PATH",
        "Não existe caminho só por territórios seus entre a origem e o destino",
      );
    }

    const territories = match.territories.map((t) => {
      if (t.territoryId === originTerritoryId) return { ...t, troopCount: t.troopCount - troopCount };
      if (t.territoryId === destinationTerritoryId) return { ...t, troopCount: t.troopCount + troopCount };
      return t;
    });
    const withMove: MatchState = {
      ...match,
      territories,
      log: [
        ...match.log,
        makeLogEntry(
          "REDEPLOYMENT",
          `${nicknameOf(match, playerId)} remanejou ${troopCount} tropa(s) de ${originTerritoryId} para ${destinationTerritoryId}.`,
        ),
      ],
    };
    // "Depois de confirmar, encerrar a possibilidade de novos ataques" — o remanejamento
    // sempre encerra o turno (é o último passo antes do próximo jogador). O flag já reflete
    // se ESTE jogador conquistou em algum momento do turno que está terminando agora — lido
    // ANTES de `advanceToNextPlayer` resetar tudo para quem for começar o próximo turno.
    const cardGrantedPlayerId = match.players.find((p) => p.playerId === playerId)!.hasConqueredThisTurn
      ? playerId
      : null;
    const updated: MatchState = {
      ...this.advanceToNextPlayer(withMove, map),
      revision: match.revision + 1,
    };
    await this.repository.save(updated, actionId, match.revision);
    return { match: updated, cardGrantedPlayerId };
  }

  async skipRedeployment(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<EndTurnResult> {
    return this.withMatchLock(matchId, () => this.skipRedeploymentLocked(playerId, matchId, actionId, expectedRevision));
  }

  private async skipRedeploymentLocked(
    playerId: string,
    matchId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<EndTurnResult> {
    const match = await this.getMatch(matchId);
    await this.guardMutation(match, actionId, expectedRevision);

    if (match.phase !== "TURN_REDEPLOYMENT") {
      throw new MatchDomainError("PHASE_MISMATCH", "A partida não está na fase de remanejamento");
    }
    if (match.activePlayerId !== playerId) {
      throw new MatchDomainError("NOT_YOUR_TURN", "Não é a sua vez");
    }

    const map = loadMapDefinition(match.mapId);
    const withLog: MatchState = {
      ...match,
      log: [
        ...match.log,
        makeLogEntry(
          "REDEPLOYMENT_SKIPPED",
          `${nicknameOf(match, playerId)} encerrou o turno sem remanejar.`,
        ),
      ],
    };
    const cardGrantedPlayerId = match.players.find((p) => p.playerId === playerId)!.hasConqueredThisTurn
      ? playerId
      : null;
    const updated: MatchState = {
      ...this.advanceToNextPlayer(withLog, map),
      revision: match.revision + 1,
    };
    await this.repository.save(updated, actionId, match.revision);
    return { match: updated, cardGrantedPlayerId };
  }

  /** Sem período de tolerância aqui de propósito: essa regra é específica do host do lobby
   * (Iteração 3.3). Uma queda de conexão durante a partida só marca o status; reconectar
   * (match:join) já devolve o snapshot atual normalmente. O relógio do turno (se houver)
   * continua contando — reconectar antes dele expirar retoma o controle com o tempo
   * restante, exatamente como pede a seção 16; não precisa de lógica extra aqui. */
  async setConnectionStatus(
    matchId: string,
    playerId: string,
    status: MatchPlayerConnectionStatus,
  ): Promise<MatchState | undefined> {
    return this.withMatchLock(matchId, () => this.setConnectionStatusLocked(matchId, playerId, status));
  }

  private async setConnectionStatusLocked(
    matchId: string,
    playerId: string,
    status: MatchPlayerConnectionStatus,
  ): Promise<MatchState | undefined> {
    const match = await this.repository.findById(matchId);
    if (!match) return undefined;
    const player = match.players.find((p) => p.playerId === playerId);
    if (!player || player.status === status) return match;

    const players = match.players.map((p) => (p.playerId === playerId ? { ...p, status } : p));
    // Reconexão (volta para CONNECTED vindo de qualquer outro status) fica registrada no log —
    // seção 12 do polimento visual pede isso explicitamente para o histórico da partida.
    // Desconexão pura não gera entrada própria (o AFK/TURN_TIMEOUT do turno já cobre a
    // consequência que importa para os outros jogadores).
    const log =
      status === "CONNECTED" && player.status !== "CONNECTED"
        ? [...match.log, makeLogEntry("PLAYER_RECONNECTED", `${player.nickname} reconectou.`)]
        : match.log;
    const updated: MatchState = { ...match, players, log, revision: match.revision + 1 };
    await this.repository.save(updated, undefined, match.revision);
    return updated;
  }

  closeAllPendingTimers(): void {
    for (const matchId of this.pendingDistributionTimers.keys()) {
      this.cancelDistributionTimeout(matchId);
    }
    for (const matchId of this.pendingTurnTimers.keys()) {
      this.cancelTurnTimeout(matchId);
    }
  }
}
