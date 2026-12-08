import type { MatchState } from "@conquista/shared";
import { MatchDomainError } from "./errors.js";

export interface MatchRepository {
  /**
   * Persiste a partida; se `processedActionId` for informado, registra a ação na mesma
   * operação. `expectedRevision`, quando informado, torna a gravação condicional: a
   * implementação deve verificar atomicamente que a revisão ATUAL da partida (a que já está
   * persistida) ainda é `expectedRevision` antes de escrever, e rejeitar com
   * `MatchDomainError("STALE_REVISION", ...)` sem aplicar NENHUMA parte da mudança se não for
   * mais — essa é a proteção real contra `lost update` entre gravações concorrentes (mesmo de
   * processos de servidor diferentes), não só a fila em memória de `MatchService`.
   */
  save(match: MatchState, processedActionId?: string, expectedRevision?: number): Promise<void>;
  findById(matchId: string): Promise<MatchState | undefined>;
  findByRoomId(roomId: string): Promise<MatchState | undefined>;
  hasProcessedAction(matchId: string, actionId: string): Promise<boolean>;
}

export class InMemoryMatchRepository implements MatchRepository {
  private readonly matchesById = new Map<string, MatchState>();
  private readonly matchIdByRoomId = new Map<string, string>();
  private readonly processedActionsByMatch = new Map<string, Set<string>>();

  async save(match: MatchState, processedActionId?: string, expectedRevision?: number): Promise<void> {
    if (expectedRevision !== undefined) {
      const current = this.matchesById.get(match.matchId);
      if (!current || current.revision !== expectedRevision) {
        throw new MatchDomainError(
          "STALE_REVISION",
          `Revisão esperada ${expectedRevision}, mas a partida já foi alterada por outra operação.`,
        );
      }
    }
    this.matchesById.set(match.matchId, match);
    this.matchIdByRoomId.set(match.roomId, match.matchId);
    if (processedActionId) {
      const seen = this.processedActionsByMatch.get(match.matchId) ?? new Set<string>();
      seen.add(processedActionId);
      this.processedActionsByMatch.set(match.matchId, seen);
    }
  }

  async findById(matchId: string): Promise<MatchState | undefined> {
    return this.matchesById.get(matchId);
  }

  async findByRoomId(roomId: string): Promise<MatchState | undefined> {
    const matchId = this.matchIdByRoomId.get(roomId);
    return matchId ? this.matchesById.get(matchId) : undefined;
  }

  async hasProcessedAction(matchId: string, actionId: string): Promise<boolean> {
    return this.processedActionsByMatch.get(matchId)?.has(actionId) ?? false;
  }
}
