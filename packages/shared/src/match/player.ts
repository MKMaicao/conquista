import { z } from "zod";
import { RoomColorIdSchema } from "../lobby/color.js";
import { CardSchema } from "./cards.js";
import { MatchObjectiveSchema } from "./objectives.js";

/**
 * Independente de LobbyPlayerConnectionStatus de propósito: a partida é um domínio à parte,
 * com um quarto estado que não existe no lobby (ABANDONED = desistência confirmada,
 * irreversível na V1 — ver seção 16 do prompt mestre). Só CONNECTED/DISCONNECTED/AFK são
 * produzidos pela Fase 4; ABANDONED existe no contrato para quando "Desistir da partida" for
 * implementado, para não ser mais uma mudança de contrato depois.
 */
export const MatchPlayerConnectionStatusSchema = z.enum([
  "CONNECTED",
  "DISCONNECTED",
  "AFK",
  "ABANDONED",
]);
export type MatchPlayerConnectionStatus = z.infer<typeof MatchPlayerConnectionStatusSchema>;

export const MatchPlayerSchema = z.object({
  playerId: z.string().min(1),
  nickname: z.string().trim().min(1).max(24),
  avatarId: z.string().min(1),
  colorId: RoomColorIdSchema,
  /** Posição na ordem de turno (0-based), estável desde a distribuição de assentos no lobby. */
  turnOrder: z.number().int().nonnegative(),
  status: MatchPlayerConnectionStatusSchema,
  isEliminated: z.boolean(),
  /** Tropas na reserva, ainda não posicionadas em nenhum território (livres, sem
   * restrição de onde colocar — reaproveitado tanto pela distribuição inicial quanto
   * pelo reforço de início de turno, Fase 5). */
  troopsToPlace: z.number().int().nonnegative(),
  hasConfirmedInitialDistribution: z.boolean(),
  /** Reforços de bônus regional ainda não colocados, por regionId — precisam ser
   * posicionados dentro da própria região (seção 9 do prompt mestre). Só populado durante
   * TURN_REINFORCEMENT do próprio jogador; vazio em qualquer outro momento. */
  regionReinforcements: z.record(z.string(), z.number().int().nonnegative()),
  /** Cartas normais na mão (seção 12, Fase 6). Sempre completo na cópia autoritativa do
   * servidor; redigido para `[]` para qualquer jogador que não seja o próprio destinatário
   * antes de qualquer envio pela rede (ver `apps/server/src/match/match-view.ts`) — os
   * adversários só podem ver `cardCount`, nunca os símbolos. */
  hand: z.array(CardSchema),
  /** Sempre visível a todos, mesmo quando `hand` acima está redigido — contagem pública de
   * cartas de cada jogador (convenção padrão do próprio War/Risk). */
  cardCount: z.number().int().nonnegative(),
  /** Reiniciado a cada início de turno do próprio jogador; usado só para decidir a concessão
   * de no máximo uma carta normal ao fim do turno (seção 12) quando o jogador conquistou ao
   * menos um território. Não é informação secreta — dá para inferir olhando o mapa. */
  hasConqueredThisTurn: z.boolean(),
  /** Objetivo secreto (seção 15, Fase 7) — `null` quando a partida usa Dominação (sem
   * objetivos) ou, na cópia redigida para a rede, quando o viewer não é o próprio dono (ver
   * `MatchObjectiveSchema`). */
  objective: MatchObjectiveSchema.nullable(),
  /** Quem deu o golpe final que eliminou este jogador — `null` enquanto `isEliminated` for
   * falso. Existe só para desambiguar a alternativa de M09 ("se OUTRO jogador eliminar o
   * alvo") sem precisar vasculhar o log; não é informação secreta (a conquista que elimina
   * alguém já é pública no mapa e no log). */
  eliminatedByPlayerId: z.string().min(1).nullable(),
});
export type MatchPlayer = z.infer<typeof MatchPlayerSchema>;
