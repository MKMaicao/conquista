import { describe, expect, it } from "vitest";
import {
  automaticAttackerDiceCount,
  automaticDefenderDiceCount,
  resolveBattleRoll,
  rollDiceDescending,
} from "./dice.js";
import { createSeededRandom } from "./random.js";

function fixedSequence(values: number[]) {
  let index = 0;
  return () => {
    const value = values[index] ?? 0;
    index += 1;
    return value;
  };
}

describe("rollDiceDescending", () => {
  it("gera valores entre 1 e 6 e ordena do maior para o menor", () => {
    const random = createSeededRandom(42);
    const dice = rollDiceDescending(3, random);
    expect(dice).toHaveLength(3);
    for (const value of dice) {
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(6);
    }
    expect(dice).toEqual([...dice].sort((a, b) => b - a));
  });
});

describe("resolveBattleRoll", () => {
  it("o maior dado de cada lado vence o par; lado com o menor perde uma tropa", () => {
    // Dados fixos: atacante [6,6,6] (3 dados -> 3 valores de 0..1 mapeando pra 6),
    // defensor [1,1,1] via valores baixos.
    const random = fixedSequence([0.99, 0.99, 0.99, 0, 0, 0]);
    const result = resolveBattleRoll(3, 3, random);
    expect(result.attackerDice).toEqual([6, 6, 6]);
    expect(result.defenderDice).toEqual([1, 1, 1]);
    expect(result.attackerLosses).toBe(0);
    expect(result.defenderLosses).toBe(3);
  });

  it("empate em qualquer par favorece a defesa (atacante perde a tropa)", () => {
    // Ambos os lados tiram o mesmo valor em todos os dados.
    const random = fixedSequence([0.5, 0.5, 0.5]);
    const result = resolveBattleRoll(1, 1, random);
    expect(result.attackerDice[0]).toBe(result.defenderDice[0]);
    expect(result.attackerLosses).toBe(1);
    expect(result.defenderLosses).toBe(0);
  });

  it("compara só os pares que existem quando as quantidades de dados são diferentes", () => {
    // Atacante com 3 dados, defensor com 1: só o par mais alto de cada lado é comparado.
    const random = fixedSequence([0.99, 0.5, 0, 0]);
    const result = resolveBattleRoll(3, 1, random);
    expect(result.attackerDice).toHaveLength(3);
    expect(result.defenderDice).toHaveLength(1);
    expect(result.attackerLosses + result.defenderLosses).toBe(1);
  });

  it("aplica baixas de 1 a 2 tropas dependendo da quantidade de pares comparados", () => {
    const random = createSeededRandom(7);
    const result = resolveBattleRoll(2, 2, random);
    expect(result.attackerLosses + result.defenderLosses).toBe(2);
  });
});

describe("automaticDefenderDiceCount", () => {
  it("usa o máximo permitido (min(3, tropas)) — exemplos da seção 10/16", () => {
    expect(automaticDefenderDiceCount(1)).toBe(1);
    expect(automaticDefenderDiceCount(2)).toBe(2);
    expect(automaticDefenderDiceCount(3)).toBe(3);
    expect(automaticDefenderDiceCount(10)).toBe(3);
  });
});

describe("automaticAttackerDiceCount (Iteração 5.5 — dados automáticos)", () => {
  it("usa sempre o máximo permitido (min(3, tropas - 1)), nunca uma escolha do jogador", () => {
    expect(automaticAttackerDiceCount(1)).toBe(0); // 1 tropa: não pode atacar
    expect(automaticAttackerDiceCount(2)).toBe(1);
    expect(automaticAttackerDiceCount(3)).toBe(2);
    expect(automaticAttackerDiceCount(4)).toBe(3);
    expect(automaticAttackerDiceCount(10)).toBe(3);
  });
});
