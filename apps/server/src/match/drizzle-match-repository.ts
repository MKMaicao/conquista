import {
  matchLogEntries,
  matchPlayers,
  matchProcessedActions,
  matchTerritories,
  matches,
  type Database,
} from "@conquista/db";
import {
  MatchStateSchema,
  type Card,
  type MatchObjective,
  type MatchPlayer,
  type MatchPlayerConnectionStatus,
  type MatchLogEntry,
  type MatchPhase,
  type MatchState,
  type ObjectiveId,
  type PendingConquest,
  type RoomColorId,
  type RoomSettings,
  type TerritoryState,
  type VictoryReason,
} from "@conquista/shared";
import { and, asc, eq } from "drizzle-orm";
import { MatchDomainError } from "./errors.js";
import type { MatchRepository } from "./match-repository.js";

type MatchRow = typeof matches.$inferSelect;
type MatchPlayerRow = typeof matchPlayers.$inferSelect;
type MatchTerritoryRow = typeof matchTerritories.$inferSelect;
type MatchLogRow = typeof matchLogEntries.$inferSelect;

function toMatchState(
  matchRow: MatchRow,
  playerRows: MatchPlayerRow[],
  territoryRows: MatchTerritoryRow[],
  logRows: MatchLogRow[],
): MatchState {
  const state: MatchState = {
    matchId: matchRow.matchId,
    roomId: matchRow.roomId,
    mapId: matchRow.mapId,
    revision: matchRow.revision,
    phase: matchRow.phase as MatchPhase,
    activePlayerId: matchRow.activePlayerId,
    turnOrder: matchRow.turnOrder,
    players: playerRows.map(
      (row): MatchPlayer => ({
        playerId: row.playerId,
        nickname: row.nickname,
        avatarId: row.avatarId,
        colorId: row.colorId as RoomColorId,
        turnOrder: row.turnOrder,
        status: row.status as MatchPlayerConnectionStatus,
        isEliminated: row.isEliminated,
        troopsToPlace: row.troopsToPlace,
        hasConfirmedInitialDistribution: row.hasConfirmedInitialDistribution,
        regionReinforcements: row.regionReinforcements,
        hand: row.hand as Card[],
        // Nunca persistido à parte — sempre derivado de hand.length para não poder divergir.
        cardCount: row.hand.length,
        hasConqueredThisTurn: row.hasConqueredThisTurn,
        objective: (row.objective as MatchObjective | null) ?? null,
        eliminatedByPlayerId: row.eliminatedByPlayerId,
      }),
    ),
    territories: territoryRows.map(
      (row): TerritoryState => ({
        territoryId: row.territoryId,
        ownerId: row.ownerId,
        troopCount: row.troopCount,
      }),
    ),
    settings: matchRow.settings as RoomSettings,
    log: logRows.map(
      (row): MatchLogEntry => ({
        id: row.id,
        type: row.type,
        message: row.message,
        createdAt: row.createdAt.toISOString(),
      }),
    ),
    turnNumber: matchRow.turnNumber,
    turnDeadline: matchRow.turnDeadline?.toISOString() ?? null,
    pendingConquest: (matchRow.pendingConquest as PendingConquest | null) ?? null,
    winnerId: matchRow.winnerId,
    victoryReason: (matchRow.victoryReason as VictoryReason | null) ?? null,
    winningObjectiveId: (matchRow.winningObjectiveId as ObjectiveId | null) ?? null,
    victoryAt: matchRow.victoryAt?.toISOString() ?? null,
    tradeIndex: matchRow.tradeIndex,
    cardDeck: matchRow.cardDeck as Card[],
    cardDiscardPile: matchRow.cardDiscardPile as Card[],
  };
  return MatchStateSchema.parse(state);
}

export class DrizzlePostgresMatchRepository implements MatchRepository {
  constructor(private readonly db: Database) {}

  /**
   * `expectedRevision`, quando informado, transforma a gravação numa atualização otimista real
   * de banco (`UPDATE ... WHERE matchId = ? AND revision = expectedRevision`, checando a linha
   * afetada) em vez do upsert incondicional de antes — a ÚNICA proteção contra concorrência que
   * existia era a fila em memória por `matchId` (`MatchService.withMatchLock`), que não serve de
   * nada com duas instâncias do servidor (dois processos, dois `Map`s separados, nenhum dos dois
   * sabe da existência do outro). Com dois processos escrevendo ao mesmo tempo na MESMA partida
   * e MESMA revisão esperada, o Postgres serializa as duas transações pelo lock de linha
   * implícito do UPDATE; a que commitar primeiro muda a revisão da linha, e o WHERE da segunda
   * (ainda mirando a revisão antiga) não encontra mais nenhuma linha — 0 linhas afetadas vira um
   * `STALE_REVISION` de verdade, e a transação inteira (territórios/jogadores/log) é desfeita via
   * rollback, nunca sobrescrevendo silenciosamente o que a primeira gravou. Omitir
   * `expectedRevision` (só usado na criação da partida, quando a linha ainda não existe) mantém
   * o upsert incondicional de sempre.
   */
  async save(match: MatchState, processedActionId?: string, expectedRevision?: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      const matchValues = {
        matchId: match.matchId,
        roomId: match.roomId,
        mapId: match.mapId,
        revision: match.revision,
        phase: match.phase,
        activePlayerId: match.activePlayerId,
        turnOrder: match.turnOrder,
        settings: match.settings,
        turnNumber: match.turnNumber,
        turnDeadline: match.turnDeadline ? new Date(match.turnDeadline) : null,
        pendingConquest: match.pendingConquest,
        winnerId: match.winnerId,
        victoryReason: match.victoryReason,
        winningObjectiveId: match.winningObjectiveId,
        victoryAt: match.victoryAt ? new Date(match.victoryAt) : null,
        tradeIndex: match.tradeIndex,
        cardDeck: match.cardDeck,
        cardDiscardPile: match.cardDiscardPile,
        updatedAt: new Date(),
      };
      const { matchId, ...updatable } = matchValues;
      if (expectedRevision === undefined) {
        await tx
          .insert(matches)
          .values({ matchId, ...updatable })
          .onConflictDoUpdate({ target: matches.matchId, set: updatable });
      } else {
        const affected = await tx
          .update(matches)
          .set(updatable)
          .where(and(eq(matches.matchId, matchId), eq(matches.revision, expectedRevision)))
          .returning({ matchId: matches.matchId });
        if (affected.length === 0) {
          throw new MatchDomainError(
            "STALE_REVISION",
            `Revisão esperada ${expectedRevision}, mas a partida já foi alterada por outra operação.`,
          );
        }
      }

      await tx.delete(matchPlayers).where(eq(matchPlayers.matchId, match.matchId));
      if (match.players.length > 0) {
        await tx.insert(matchPlayers).values(
          match.players.map((p) => ({
            matchId: match.matchId,
            playerId: p.playerId,
            nickname: p.nickname,
            avatarId: p.avatarId,
            colorId: p.colorId,
            turnOrder: p.turnOrder,
            status: p.status,
            isEliminated: p.isEliminated,
            troopsToPlace: p.troopsToPlace,
            hasConfirmedInitialDistribution: p.hasConfirmedInitialDistribution,
            regionReinforcements: p.regionReinforcements,
            hand: p.hand,
            hasConqueredThisTurn: p.hasConqueredThisTurn,
            objective: p.objective,
            eliminatedByPlayerId: p.eliminatedByPlayerId,
          })),
        );
      }

      await tx.delete(matchTerritories).where(eq(matchTerritories.matchId, match.matchId));
      if (match.territories.length > 0) {
        await tx.insert(matchTerritories).values(
          match.territories.map((t) => ({
            matchId: match.matchId,
            territoryId: t.territoryId,
            ownerId: t.ownerId,
            troopCount: t.troopCount,
          })),
        );
      }

      await tx.delete(matchLogEntries).where(eq(matchLogEntries.matchId, match.matchId));
      if (match.log.length > 0) {
        await tx.insert(matchLogEntries).values(
          match.log.map((entry) => ({
            id: entry.id,
            matchId: match.matchId,
            type: entry.type,
            message: entry.message,
            createdAt: new Date(entry.createdAt),
          })),
        );
      }

      if (processedActionId) {
        await tx
          .insert(matchProcessedActions)
          .values({ matchId: match.matchId, actionId: processedActionId })
          .onConflictDoNothing();
      }
    });
  }

  async findById(matchId: string): Promise<MatchState | undefined> {
    const [matchRow] = await this.db
      .select()
      .from(matches)
      .where(eq(matches.matchId, matchId))
      .limit(1);
    if (!matchRow) return undefined;

    // Postgres não garante a ordem das linhas sem ORDER BY: sem isso, a mesma partida
    // salva uma vez podia voltar do banco com jogadores/territórios/log em ordem
    // diferente da original, quebrando comparações e (no caso do log) a ordem
    // cronológica exibida ao jogador.
    const [playerRows, territoryRows, logRows] = await Promise.all([
      this.db
        .select()
        .from(matchPlayers)
        .where(eq(matchPlayers.matchId, matchId))
        .orderBy(asc(matchPlayers.turnOrder)),
      this.db
        .select()
        .from(matchTerritories)
        .where(eq(matchTerritories.matchId, matchId))
        .orderBy(asc(matchTerritories.territoryId)),
      this.db
        .select()
        .from(matchLogEntries)
        .where(eq(matchLogEntries.matchId, matchId))
        .orderBy(asc(matchLogEntries.createdAt)),
    ]);

    return toMatchState(matchRow, playerRows, territoryRows, logRows);
  }

  async findByRoomId(roomId: string): Promise<MatchState | undefined> {
    const [matchRow] = await this.db
      .select()
      .from(matches)
      .where(eq(matches.roomId, roomId))
      .limit(1);
    if (!matchRow) return undefined;
    return this.findById(matchRow.matchId);
  }

  async hasProcessedAction(matchId: string, actionId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ actionId: matchProcessedActions.actionId })
      .from(matchProcessedActions)
      .where(
        and(
          eq(matchProcessedActions.matchId, matchId),
          eq(matchProcessedActions.actionId, actionId),
        ),
      )
      .limit(1);
    return !!row;
  }
}
