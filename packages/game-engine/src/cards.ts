import type { RandomSource } from "./random.js";
import { shuffle } from "./random.js";

/**
 * Seção 12 do prompt mestre: baralho de 60 cartas normais, 20 de cada um dos três símbolos,
 * sem nenhum coringa. Os nomes dos símbolos (INFANTRY/CAVALRY/ARTILLERY) são uma convenção
 * interna — a regra de conjunto válido é agnóstica ao nome do símbolo. Mantido em sincronia
 * manual com `packages/shared/src/match/cards.ts` (que não depende deste pacote, mesma
 * separação já usada para outras constantes do ruleset).
 */
export const CARD_SYMBOLS = ["INFANTRY", "CAVALRY", "ARTILLERY"] as const;
export type CardSymbol = (typeof CARD_SYMBOLS)[number];

export const CARDS_PER_SYMBOL = 20;

export interface Card {
  id: string;
  symbol: CardSymbol;
}

/** Monte inicial embaralhado (seção 12: "baralho inicial: 60 cartas, 20 de cada um dos três
 * símbolos"). `idPrefix` só existe para gerar IDs legíveis e estáveis em teste; em produção
 * quem chama passa algo único por partida (ex.: o `matchId`). */
export function createCardDeck(random: RandomSource, idPrefix = "card"): Card[] {
  const cards: Card[] = [];
  for (const symbol of CARD_SYMBOLS) {
    for (let i = 0; i < CARDS_PER_SYMBOL; i += 1) {
      cards.push({ id: `${idPrefix}-${symbol}-${i}`, symbol });
    }
  }
  return shuffle(cards, random);
}

/**
 * Conjunto válido (seção 12): três cartas do mesmo símbolo, ou uma de cada um dos três
 * símbolos. Sem coringa no baralho clássico, não existe nenhuma outra combinação válida.
 * Recebe exatamente os símbolos das cartas candidatas (não os objetos `Card` inteiros) para
 * ficar utilizável tanto no servidor quanto, se necessário, numa checagem de UI.
 */
export function isValidCardSet(symbols: readonly CardSymbol[]): boolean {
  if (symbols.length !== 3) return false;
  const distinct = new Set(symbols);
  if (distinct.size === 1) return true; // três iguais
  if (distinct.size === 3) return true; // um de cada
  return false; // dois iguais + um diferente não é válido (sem coringa para completar)
}

/**
 * Progressão global de troca (decisão fechada 2 / seção 12): 4, 6, 8, 10, 12, 15, depois +5 a
 * cada nova troca (20, 25, 30...). `tradeIndex` é a posição da PRÓXIMA troca ainda não
 * realizada (0 = nenhuma troca feita ainda nesta partida, valor desta troca = 4).
 */
const TRADE_BASE_VALUES = [4, 6, 8, 10, 12, 15] as const;
const TRADE_INCREMENT_AFTER_BASE = 5;

export function tradeValueForIndex(tradeIndex: number): number {
  if (tradeIndex < TRADE_BASE_VALUES.length) return TRADE_BASE_VALUES[tradeIndex]!;
  const stepsPastBase = tradeIndex - TRADE_BASE_VALUES.length + 1;
  const lastBase = TRADE_BASE_VALUES[TRADE_BASE_VALUES.length - 1]!;
  return lastBase + stepsPastBase * TRADE_INCREMENT_AFTER_BASE;
}

/**
 * Com 5 cartas ou mais no início do turno, a troca é obrigatória (seção 12) — desde que haja
 * um conjunto válido, o que é sempre o caso a partir de 5 cartas com só 3 símbolos e sem
 * coringa (prova: sem um conjunto de 3 iguais nem um de cada um dos 3 símbolos, cada símbolo
 * aparece no máximo 2 vezes e pelo menos um símbolo está ausente, limitando o total a no
 * máximo 2+2=4 cartas — ver docs/DECISIONS.md, Fase 6, Bloco 6.0). Por isso esta função só
 * depende da quantidade de cartas, nunca precisa receber os símbolos.
 */
export const MANDATORY_TRADE_HAND_SIZE = 5;

export function mustTradeCards(handSize: number): boolean {
  return handSize >= MANDATORY_TRADE_HAND_SIZE;
}

export interface DrawCardResult {
  card: Card;
  deck: Card[];
  discardPile: Card[];
}

/**
 * Compra uma carta do topo do monte (índice 0); reembaralha o descarte para formar um novo
 * monte quando o monte original acabar (seção 12: "cartas usadas vão ao descarte; reembaralhar
 * quando o monte acabar"). Lança se os dois estiverem vazios — nunca deve acontecer em prática
 * com 60 cartas e no máximo uma concedida por jogador por turno, mas uma função pura não deve
 * inventar uma carta do nada se essa invariante for violada por outro bug.
 */
export function drawCard(deck: readonly Card[], discardPile: readonly Card[], random: RandomSource): DrawCardResult {
  let source = deck;
  let discard = discardPile;
  if (source.length === 0) {
    if (discard.length === 0) {
      throw new Error("Não há cartas no monte nem no descarte para comprar.");
    }
    source = shuffle(discard, random);
    discard = [];
  }
  const [card, ...rest] = source;
  return { card: card!, deck: rest, discardPile: [...discard] };
}
