import { z } from "zod";
import {
  AttackActionSchema,
  ConfirmInitialDistributionActionSchema,
  ConfirmReinforcementsActionSchema,
  EndAttackPhaseActionSchema,
  PlaceInitialTroopsActionSchema,
  PlaceReinforcementActionSchema,
  PostConquestMoveActionSchema,
  RedeployActionSchema,
  SkipRedeploymentActionSchema,
  TradeCardsActionSchema,
} from "./actions.js";
import { MatchErrorSchema } from "./errors.js";
import { MatchLogEntrySchema } from "./log.js";
import { MatchStateSchema } from "./match.js";

export const MATCH_SOCKET_EVENTS = {
  JOIN: "match:join",
  STATE: "match:state",
  TROOPS_PLACED: "match:troops-placed",
  PLAYER_CONFIRMED: "match:player-confirmed",
  DISTRIBUTION_COMPLETED: "match:distribution-completed",
  LOG_APPENDED: "match:log-appended",
  ERROR: "match:error",
  // Fase 5 — turno terrestre, ataque e conquista.
  PLACE_REINFORCEMENTS: "match:place-reinforcements",
  CONFIRM_REINFORCEMENTS: "match:confirm-reinforcements",
  ATTACK: "match:attack",
  ATTACK_RESOLVED: "match:attack-resolved",
  POST_CONQUEST_MOVE: "match:post-conquest-move",
  END_ATTACK_PHASE: "match:end-attack-phase",
  REDEPLOY: "match:redeploy",
  SKIP_REDEPLOYMENT: "match:skip-redeployment",
  // Fase 6 — cartas normais.
  TRADE_CARDS: "match:trade-cards",
  CARDS_TRADED: "match:cards-traded",
  CARD_GRANTED: "match:card-granted",
  // Fase 7 — objetivos secretos, vitória e encerramento.
  GAME_OVER: "match:game-over",
} as const;
export type MatchSocketEvent = (typeof MATCH_SOCKET_EVENTS)[keyof typeof MATCH_SOCKET_EVENTS];

// Cliente -> servidor

export const MatchJoinPayloadSchema = z.object({
  matchId: z.string().min(1),
});
export type MatchJoinPayload = z.infer<typeof MatchJoinPayloadSchema>;

export const PlaceInitialTroopsRequestSchema = PlaceInitialTroopsActionSchema;
export const ConfirmInitialDistributionRequestSchema = ConfirmInitialDistributionActionSchema;
export const PlaceReinforcementRequestSchema = PlaceReinforcementActionSchema;
export const ConfirmReinforcementsRequestSchema = ConfirmReinforcementsActionSchema;
export const AttackRequestSchema = AttackActionSchema;
export const PostConquestMoveRequestSchema = PostConquestMoveActionSchema;
export const EndAttackPhaseRequestSchema = EndAttackPhaseActionSchema;
export const RedeployRequestSchema = RedeployActionSchema;
export const SkipRedeploymentRequestSchema = SkipRedeploymentActionSchema;
export const TradeCardsRequestSchema = TradeCardsActionSchema;

// Servidor -> cliente

export const MatchStatePayloadSchema = z.object({
  state: MatchStateSchema,
});
export type MatchStatePayload = z.infer<typeof MatchStatePayloadSchema>;

export const TroopsPlacedBroadcastSchema = z.object({
  territoryId: z.string().min(1),
  ownerId: z.string().min(1),
  troopCount: z.number().int().nonnegative(),
  playerTroopsToPlace: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
});
export type TroopsPlacedBroadcast = z.infer<typeof TroopsPlacedBroadcastSchema>;

export const PlayerConfirmedBroadcastSchema = z.object({
  playerId: z.string().min(1),
  revision: z.number().int().nonnegative(),
});
export type PlayerConfirmedBroadcast = z.infer<typeof PlayerConfirmedBroadcastSchema>;

export const DistributionCompletedPayloadSchema = z.object({
  revision: z.number().int().nonnegative(),
});
export type DistributionCompletedPayload = z.infer<typeof DistributionCompletedPayloadSchema>;

export const LogAppendedPayloadSchema = z.object({
  entry: MatchLogEntrySchema,
  revision: z.number().int().nonnegative(),
});
export type LogAppendedPayload = z.infer<typeof LogAppendedPayloadSchema>;

export const MatchErrorPayloadSchema = MatchErrorSchema;
export type MatchErrorPayload = z.infer<typeof MatchErrorPayloadSchema>;

/**
 * Resultado de uma rolagem de ataque, para a interface animar os dados (seção 10: "o
 * servidor deve retornar os dados, comparações, baixas... a interface anima o resultado,
 * mas nunca calcula a verdade da batalha"). Sempre acompanhado de um `match:state` com o
 * snapshot completo já atualizado — este payload só carrega o que o snapshot não tem
 * (os valores de dados em si, efêmeros, não fazem parte do estado persistido).
 */
export const AttackResolvedBroadcastSchema = z.object({
  originTerritoryId: z.string().min(1),
  targetTerritoryId: z.string().min(1),
  attackerDice: z.array(z.number().int().min(1).max(6)),
  defenderDice: z.array(z.number().int().min(1).max(6)),
  attackerLosses: z.number().int().nonnegative(),
  defenderLosses: z.number().int().nonnegative(),
  conquered: z.boolean(),
  eliminatedPlayerId: z.string().min(1).nullable(),
  revision: z.number().int().nonnegative(),
});
export type AttackResolvedBroadcast = z.infer<typeof AttackResolvedBroadcastSchema>;

/**
 * Resultado de uma troca de cartas (Fase 6, seção 12) — nunca carrega os IDs/símbolos
 * trocados (isso é público, mas os símbolos em si não precisam ser; quem trocou já sabe o que
 * trocou pela própria ação, e os demais só precisam do valor ganho e da nova posição global).
 * Sempre acompanhado de um `match:state` com o snapshot completo já atualizado.
 */
export const CardsTradedBroadcastSchema = z.object({
  playerId: z.string().min(1),
  tradeValue: z.number().int().positive(),
  tradeIndex: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
});
export type CardsTradedBroadcast = z.infer<typeof CardsTradedBroadcastSchema>;

/**
 * Sinaliza que um jogador recebeu uma carta normal ao fim do turno (seção 12). Nunca carrega
 * o símbolo da carta — isso é privado; o próprio jogador já vê o símbolo na sua `hand` dentro
 * do `match:state` que acompanha este evento. Público apenas que ALGUÉM recebeu uma carta
 * (convenção padrão do War/Risk: os adversários sabem que você tem mais uma carta, não qual).
 */
export const CardGrantedBroadcastSchema = z.object({
  playerId: z.string().min(1),
  revision: z.number().int().nonnegative(),
});
export type CardGrantedBroadcast = z.infer<typeof CardGrantedBroadcastSchema>;

/**
 * Encerramento formal da partida (seção 15, Fase 7). Nunca carrega o objetivo de ninguém que
 * não seja o vencedor-por-objetivo (e só nesse caso específico — ver política de revelação em
 * docs/DECISIONS.md, Fase 7 Bloco 7.0); o `match:state` que acompanha este evento já traz
 * `winningObjectiveId` quando aplicável, através da mesma projeção por viewer de sempre.
 * Sempre acompanhado de um `match:state` com o snapshot final já em `GAME_OVER`.
 */
export const GameOverBroadcastSchema = z.object({
  winnerId: z.string().min(1),
  victoryReason: z.enum(["OBJECTIVE", "DOMINATION", "ELIMINATION"]),
  revision: z.number().int().nonnegative(),
});
export type GameOverBroadcast = z.infer<typeof GameOverBroadcastSchema>;
