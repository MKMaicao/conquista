import { z } from "zod";

/**
 * Três símbolos do baralho clássico de cartas normais (seção 12 do prompt mestre: "20 de cada
 * um dos três símbolos e sem coringas"). Os nomes em si são uma convenção interna da
 * implementação — a regra de conjunto válido (3 iguais ou 1 de cada) é agnóstica ao nome do
 * símbolo. Mantido em sincronia manual com `packages/game-engine/src/cards.ts` (que não
 * depende deste pacote, mesma separação já usada para outras constantes do ruleset).
 */
export const CARD_SYMBOLS = ["INFANTRY", "CAVALRY", "ARTILLERY"] as const;
export const CardSymbolSchema = z.enum(CARD_SYMBOLS);
export type CardSymbol = z.infer<typeof CardSymbolSchema>;

export const CardSchema = z.object({
  id: z.string().min(1),
  symbol: CardSymbolSchema,
});
export type Card = z.infer<typeof CardSchema>;
