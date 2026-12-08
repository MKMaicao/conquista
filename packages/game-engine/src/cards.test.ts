import { describe, expect, it } from "vitest";
import {
  CARDS_PER_SYMBOL,
  CARD_SYMBOLS,
  MANDATORY_TRADE_HAND_SIZE,
  createCardDeck,
  drawCard,
  isValidCardSet,
  mustTradeCards,
  tradeValueForIndex,
  type Card,
  type CardSymbol,
} from "./cards.js";
import { createSeededRandom } from "./random.js";

describe("createCardDeck (seção 12 — baralho de 60, 20 de cada símbolo, sem coringa)", () => {
  it("gera exatamente 60 cartas, 20 de cada símbolo", () => {
    const deck = createCardDeck(createSeededRandom(1));
    expect(deck).toHaveLength(60);
    for (const symbol of CARD_SYMBOLS) {
      expect(deck.filter((c) => c.symbol === symbol)).toHaveLength(CARDS_PER_SYMBOL);
    }
  });

  it("todos os IDs são únicos", () => {
    const deck = createCardDeck(createSeededRandom(1));
    expect(new Set(deck.map((c) => c.id)).size).toBe(60);
  });

  it("a mesma seed produz a mesma ordem (determinístico)", () => {
    const a = createCardDeck(createSeededRandom(42));
    const b = createCardDeck(createSeededRandom(42));
    expect(a).toEqual(b);
  });

  it("seeds diferentes produzem ordens diferentes", () => {
    const a = createCardDeck(createSeededRandom(1));
    const b = createCardDeck(createSeededRandom(2));
    expect(a).not.toEqual(b);
  });
});

describe("isValidCardSet (seção 12 — três iguais ou um de cada, sem coringa)", () => {
  it("aceita três símbolos iguais", () => {
    expect(isValidCardSet(["INFANTRY", "INFANTRY", "INFANTRY"])).toBe(true);
  });

  it("aceita um de cada símbolo", () => {
    expect(isValidCardSet(["INFANTRY", "CAVALRY", "ARTILLERY"])).toBe(true);
  });

  it("rejeita dois iguais e um diferente", () => {
    expect(isValidCardSet(["INFANTRY", "INFANTRY", "CAVALRY"])).toBe(false);
  });

  it("rejeita quantidade diferente de três cartas", () => {
    expect(isValidCardSet(["INFANTRY", "INFANTRY"])).toBe(false);
    expect(isValidCardSet(["INFANTRY", "CAVALRY", "ARTILLERY", "INFANTRY"])).toBe(false);
    expect(isValidCardSet([])).toBe(false);
  });

  it("prova combinatória usada na regra de troca obrigatória: toda mão de 5 cartas (3 símbolos, sem coringa) contém um conjunto válido", () => {
    // Gera todas as combinações com repetição de 5 símbolos entre os 3 existentes e confirma
    // que SEMPRE existe uma sub-seleção de 3 cartas que forma um conjunto válido — a mesma
    // prova registrada em docs/DECISIONS.md (Fase 6, Bloco 6.0) para justificar que
    // `mustTradeCards` nunca precisa verificar a existência de conjunto separadamente.
    function hasValidSubset(hand: CardSymbol[]): boolean {
      for (let i = 0; i < hand.length; i += 1) {
        for (let j = i + 1; j < hand.length; j += 1) {
          for (let k = j + 1; k < hand.length; k += 1) {
            if (isValidCardSet([hand[i]!, hand[j]!, hand[k]!])) return true;
          }
        }
      }
      return false;
    }

    function* combinationsWithRepetition(size: number): Generator<CardSymbol[]> {
      if (size === 0) {
        yield [];
        return;
      }
      for (const symbol of CARD_SYMBOLS) {
        for (const rest of combinationsWithRepetition(size - 1)) {
          yield [symbol, ...rest];
        }
      }
    }

    for (const hand of combinationsWithRepetition(5)) {
      expect(hasValidSubset(hand)).toBe(true);
    }
  });
});

describe("tradeValueForIndex (decisão fechada 2 — progressão global 4,6,8,10,12,15,+5...)", () => {
  it("segue a sequência exata exigida pelo documento", () => {
    expect(tradeValueForIndex(0)).toBe(4);
    expect(tradeValueForIndex(1)).toBe(6);
    expect(tradeValueForIndex(2)).toBe(8);
    expect(tradeValueForIndex(3)).toBe(10);
    expect(tradeValueForIndex(4)).toBe(12);
    expect(tradeValueForIndex(5)).toBe(15);
    expect(tradeValueForIndex(6)).toBe(20);
    expect(tradeValueForIndex(7)).toBe(25);
    expect(tradeValueForIndex(8)).toBe(30);
    expect(tradeValueForIndex(9)).toBe(35);
  });
});

describe("mustTradeCards (seção 12 — obrigatória a partir de 5 cartas)", () => {
  it("não obriga com menos de 5", () => {
    expect(mustTradeCards(0)).toBe(false);
    expect(mustTradeCards(4)).toBe(false);
  });

  it("obriga a partir de 5", () => {
    expect(mustTradeCards(5)).toBe(true);
    expect(mustTradeCards(6)).toBe(true);
  });

  it("a constante nomeada bate com o ruleset (5)", () => {
    expect(MANDATORY_TRADE_HAND_SIZE).toBe(5);
  });
});

describe("drawCard (seção 12 — reembaralha o descarte quando o monte acabar)", () => {
  it("compra do topo do monte sem tocar o descarte quando o monte não está vazio", () => {
    const deck: Card[] = [
      { id: "a", symbol: "INFANTRY" },
      { id: "b", symbol: "CAVALRY" },
    ];
    const discardPile: Card[] = [{ id: "c", symbol: "ARTILLERY" }];
    const result = drawCard(deck, discardPile, createSeededRandom(1));
    expect(result.card).toEqual({ id: "a", symbol: "INFANTRY" });
    expect(result.deck).toEqual([{ id: "b", symbol: "CAVALRY" }]);
    expect(result.discardPile).toEqual(discardPile);
  });

  it("reembaralha o descarte para formar um novo monte quando o monte está vazio", () => {
    const discardPile: Card[] = [
      { id: "a", symbol: "INFANTRY" },
      { id: "b", symbol: "CAVALRY" },
      { id: "c", symbol: "ARTILLERY" },
    ];
    const result = drawCard([], discardPile, createSeededRandom(1));
    expect(result.discardPile).toEqual([]);
    expect([result.card, ...result.deck].sort((x, y) => x.id.localeCompare(y.id))).toEqual(discardPile);
  });

  it("lança se monte e descarte estiverem vazios (nunca deveria acontecer em prática)", () => {
    expect(() => drawCard([], [], createSeededRandom(1))).toThrow();
  });
});
