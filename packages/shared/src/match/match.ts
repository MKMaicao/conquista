import { z } from "zod";
import { RoomSettingsSchema } from "../lobby/settings.js";
import { CardSchema } from "./cards.js";
import { PendingConquestSchema } from "./combat.js";
import { MatchLogEntrySchema } from "./log.js";
import { ObjectiveIdSchema } from "./objectives.js";
import { MatchPlayerSchema } from "./player.js";
import { TerritoryStateSchema } from "./territory.js";

/** Motivo do encerramento formal da partida (seção 15, Fase 7) — `null` enquanto `phase` não
 * for `GAME_OVER`. */
export const VictoryReasonSchema = z.enum(["OBJECTIVE", "DOMINATION", "ELIMINATION"]);
export type VictoryReason = z.infer<typeof VictoryReasonSchema>;

/**
 * Máquina de estados completa da partida, conforme a seção 8 do prompt mestre (menos
 * WAITING_ROOM, que é responsabilidade do LobbyState, não do MatchState). Só
 * INITIAL_DISTRIBUTION tem lógica de servidor implementada na Fase 4 — as demais só existem
 * no contrato para o campo `phase` já nascer com os valores certos e não precisar de mudança
 * de contrato quando essas fases ganharem implementação (ver LIMITES DA FASE 4).
 */
export const MATCH_PHASES = [
  "INITIAL_DISTRIBUTION",
  "CAPITAL_SELECTION",
  "TURN_REINFORCEMENT",
  "TURN_AERIAL_OPERATION",
  "TURN_ATTACK",
  "TURN_REDEPLOYMENT",
  "TURN_END",
  "GAME_OVER",
] as const;
export const MatchPhaseSchema = z.enum(MATCH_PHASES);
export type MatchPhase = z.infer<typeof MatchPhaseSchema>;

export const MatchStateSchema = z
  .object({
    matchId: z.string().min(1),
    roomId: z.string().min(1),
    mapId: z.string().min(1),
    revision: z.number().int().nonnegative(),
    phase: MatchPhaseSchema,
    /** Jogador da vez; null durante a distribuição inicial (todos agem na própria ordem). */
    activePlayerId: z.string().min(1).nullable(),
    turnOrder: z.array(z.string().min(1)).min(1),
    players: z.array(MatchPlayerSchema).min(1),
    territories: z.array(TerritoryStateSchema).min(1),
    /** Cópia congelada das configurações do lobby no momento em que a partida começou. */
    settings: RoomSettingsSchema,
    log: z.array(MatchLogEntrySchema),
    /** Incrementa a cada turno concluído (por qualquer motivo — voluntário, AFK, remanejamento). Só para histórico/telemetria. */
    turnNumber: z.number().int().nonnegative(),
    /** Prazo do turno corrente em ISO-8601; um único relógio por turno (seção 16), não reiniciado por fase. Null fora de fases de turno (distribuição inicial, fim de jogo). */
    turnDeadline: z.string().datetime().nullable(),
    /** Conquista pendente de movimentação obrigatória (seção 10) — bloqueia qualquer outra ação de ataque/remanejamento até ser resolvida. */
    pendingConquest: PendingConquestSchema.nullable(),
    /** Vencedor quando phase === GAME_OVER; null em qualquer outro momento. */
    winnerId: z.string().min(1).nullable(),
    /** Motivo e detalhes do encerramento formal (seção 15, Fase 7) — os três sempre nascem e
     * morrem juntos com `winnerId`/`phase === GAME_OVER`. `winningObjectiveId` só é não-nulo
     * quando `victoryReason === "OBJECTIVE"`. */
    victoryReason: VictoryReasonSchema.nullable(),
    winningObjectiveId: ObjectiveIdSchema.nullable(),
    victoryAt: z.string().datetime().nullable(),
    /** Posição global da próxima troca de cartas (seção 12, Fase 6) — pertence à partida, não
     * a um jogador; avança a cada troca confirmada por QUALQUER participante. 0 = nenhuma
     * troca feita ainda nesta partida (valor da próxima troca = 4). */
    tradeIndex: z.number().int().nonnegative(),
    /** Monte de compra (ordem importa — o topo é o índice 0) e descarte das cartas normais.
     * Sempre vazios em qualquer cópia enviada pela rede — nenhum viewer precisa ver os
     * IDs/símbolos de cartas que não estão na própria mão; só a cópia autoritativa do
     * servidor os mantém preenchidos (ver `apps/server/src/match/match-view.ts`). */
    cardDeck: z.array(CardSchema),
    cardDiscardPile: z.array(CardSchema),
  })
  .superRefine((match, ctx) => {
    const playerIds = match.players.map((p) => p.playerId);
    if (new Set(playerIds).size !== playerIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Dois jogadores da partida não podem ter o mesmo playerId",
        path: ["players"],
      });
    }

    const playerIdSet = new Set(playerIds);
    if (
      match.turnOrder.length !== playerIds.length ||
      !match.turnOrder.every((id) => playerIdSet.has(id))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "turnOrder precisa conter exatamente os mesmos jogadores de players",
        path: ["turnOrder"],
      });
    }

    if (match.activePlayerId !== null && !playerIdSet.has(match.activePlayerId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "activePlayerId precisa corresponder a um jogador da partida",
        path: ["activePlayerId"],
      });
    }

    const territoryIds = match.territories.map((t) => t.territoryId);
    if (new Set(territoryIds).size !== territoryIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Dois territórios da partida não podem ter o mesmo territoryId",
        path: ["territories"],
      });
    }

    for (const territory of match.territories) {
      if (territory.ownerId !== null && !playerIdSet.has(territory.ownerId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Território ${territory.territoryId} pertence a um jogador inexistente`,
          path: ["territories"],
        });
      }
    }

    if (match.winnerId !== null && !playerIdSet.has(match.winnerId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "winnerId precisa corresponder a um jogador da partida",
        path: ["winnerId"],
      });
    }

    const hasVictory = match.winnerId !== null;
    if (hasVictory !== (match.victoryReason !== null) || hasVictory !== (match.victoryAt !== null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "winnerId, victoryReason e victoryAt precisam nascer e morrer juntos",
        path: ["victoryReason"],
      });
    }
    if (match.winningObjectiveId !== null && match.victoryReason !== "OBJECTIVE") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "winningObjectiveId só pode ser definido quando victoryReason é OBJECTIVE",
        path: ["winningObjectiveId"],
      });
    }
  });

export type MatchState = z.infer<typeof MatchStateSchema>;
