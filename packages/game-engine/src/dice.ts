import type { RandomSource } from "./random.js";

/** Seção 10 do prompt mestre: até 3 dados de cada lado. */
export const MAX_ATTACKER_DICE = 3;
export const MAX_DEFENDER_DICE = 3;

export function rollDie(random: RandomSource): number {
  return 1 + Math.floor(random() * 6);
}

/** Rola `count` dados e ordena do maior para o menor, como exige a comparação da seção 10. */
export function rollDiceDescending(count: number, random: RandomSource): number[] {
  return Array.from({ length: count }, () => rollDie(random)).sort((a, b) => b - a);
}

export interface BattleRoll {
  attackerDice: number[];
  defenderDice: number[];
  attackerLosses: number;
  defenderLosses: number;
}

/**
 * Uma rolagem de combate (seção 10): compara os dados do maior para o menor, par a par;
 * em cada par o lado com o menor valor perde uma tropa; empate favorece a defesa (o
 * atacante perde). Todas as baixas daquela rolagem são aplicadas simultaneamente — esta
 * função só calcula o resultado, quem chama decide como aplicar ao território.
 */
export function resolveBattleRoll(
  attackerDiceCount: number,
  defenderDiceCount: number,
  random: RandomSource,
): BattleRoll {
  const attackerDice = rollDiceDescending(attackerDiceCount, random);
  const defenderDice = rollDiceDescending(defenderDiceCount, random);
  const pairs = Math.min(attackerDice.length, defenderDice.length);

  let attackerLosses = 0;
  let defenderLosses = 0;
  for (let i = 0; i < pairs; i += 1) {
    if (attackerDice[i]! > defenderDice[i]!) defenderLosses += 1;
    else attackerLosses += 1; // empate favorece a defesa
  }

  return { attackerDice, defenderDice, attackerLosses, defenderLosses };
}

/** Defesa automática (jogador AFK/ABANDONED): sempre o máximo permitido. */
export function automaticDefenderDiceCount(troopsAtTerritory: number): number {
  return Math.min(MAX_DEFENDER_DICE, troopsAtTerritory);
}

/**
 * Ataque automático (Iteração 5.5): assim como a defesa, o atacante nunca escolhe mais — usa
 * sempre o máximo permitido pelas tropas da origem, que precisa deixar ao menos 1 tropa para
 * trás (por isso `originTroops - 1`, nunca as tropas todas). Com 1 tropa na origem o resultado é
 * 0 dados, que quem chama deve tratar como "não pode atacar" antes mesmo de rolar.
 */
export function automaticAttackerDiceCount(originTroops: number): number {
  return Math.max(0, Math.min(MAX_ATTACKER_DICE, originTroops - 1));
}
