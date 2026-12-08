import { z } from "zod";
import { MutableActionEnvelopeSchema } from "../lobby/actions.js";

export const PlaceInitialTroopsActionSchema = MutableActionEnvelopeSchema.extend({
  territoryId: z.string().min(1),
  troopCount: z.number().int().positive(),
});
export type PlaceInitialTroopsAction = z.infer<typeof PlaceInitialTroopsActionSchema>;

/** Confirma o fim da distribuição inicial para o jogador que enviou a ação. */
export const ConfirmInitialDistributionActionSchema = MutableActionEnvelopeSchema;
export type ConfirmInitialDistributionAction = z.infer<
  typeof ConfirmInitialDistributionActionSchema
>;

// Fase 5 — turno terrestre, ataque e conquista (seções 9, 10 e 11 do prompt mestre).

/** Coloca reforços de início de turno (livres ou de bônus regional) em um território próprio. */
export const PlaceReinforcementActionSchema = MutableActionEnvelopeSchema.extend({
  territoryId: z.string().min(1),
  troopCount: z.number().int().positive(),
});
export type PlaceReinforcementAction = z.infer<typeof PlaceReinforcementActionSchema>;

/** Confirma o fim da fase de reforço (toda a reserva livre e regional já colocada). */
export const ConfirmReinforcementsActionSchema = MutableActionEnvelopeSchema;
export type ConfirmReinforcementsAction = z.infer<typeof ConfirmReinforcementsActionSchema>;

/**
 * Uma rolagem de ataque (seção 10, com a regra da Iteração 5.5): a quantidade de dados nunca é
 * escolhida pelo cliente — o servidor sempre calcula o máximo permitido (`min(3, tropas - 1)`
 * para o atacante, `min(3, tropas)` para o defensor) a partir do estado real da partida. Por
 * isso o payload não tem NENHUM campo de quantidade de dados; um cliente antigo que ainda envie
 * `attackerDiceCount` tem o campo simplesmente ignorado (o Zod descarta chaves desconhecidas por
 * padrão), nunca lido ou usado para nada.
 */
export const AttackActionSchema = MutableActionEnvelopeSchema.extend({
  originTerritoryId: z.string().min(1),
  targetTerritoryId: z.string().min(1),
});
export type AttackAction = z.infer<typeof AttackActionSchema>;

/** Movimentação obrigatória para o território recém-conquistado (seção 10). */
export const PostConquestMoveActionSchema = MutableActionEnvelopeSchema.extend({
  troopCount: z.number().int().positive(),
});
export type PostConquestMoveAction = z.infer<typeof PostConquestMoveActionSchema>;

/** Encerra voluntariamente a fase de ataque do turno ("recuar"), avançando para o remanejamento. */
export const EndAttackPhaseActionSchema = MutableActionEnvelopeSchema;
export type EndAttackPhaseAction = z.infer<typeof EndAttackPhaseActionSchema>;

/** Único remanejamento por turno (seção 11): caminho só por territórios próprios. */
export const RedeployActionSchema = MutableActionEnvelopeSchema.extend({
  originTerritoryId: z.string().min(1),
  destinationTerritoryId: z.string().min(1),
  troopCount: z.number().int().positive(),
});
export type RedeployAction = z.infer<typeof RedeployActionSchema>;

/** Abre mão do remanejamento do turno, encerrando o turno imediatamente. */
export const SkipRedeploymentActionSchema = MutableActionEnvelopeSchema;
export type SkipRedeploymentAction = z.infer<typeof SkipRedeploymentActionSchema>;

// Fase 6 — cartas normais (seção 12 do prompt mestre).

/**
 * Troca de um conjunto de exatamente 3 cartas normais: três símbolos iguais ou um de cada
 * símbolo. O servidor valida o conjunto e calcula o valor pela progressão global — o cliente
 * nunca envia nem calcula o valor da troca.
 */
export const TradeCardsActionSchema = MutableActionEnvelopeSchema.extend({
  cardIds: z.array(z.string().min(1)).length(3),
});
export type TradeCardsAction = z.infer<typeof TradeCardsActionSchema>;
