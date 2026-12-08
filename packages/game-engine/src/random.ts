/**
 * PRNG determinístico (mulberry32) — "o servidor gera toda aleatoriedade importante" e
 * precisa ser auditável/replayável (seção 16 do prompt mestre). Os testes passam uma seed
 * fixa para obter distribuições reproduzíveis.
 *
 * Movido de apps/server/src/match/random.ts na Fase 5: é lógica pura, sem I/O, e pertence ao
 * motor de jogo junto com o restante da matemática de sorteio (dados, embaralhamento).
 */
export type RandomSource = () => number;

export function createSeededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return function next(): number {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gera uma seed aleatória de verdade (uso em produção, não em testes). */
export function generateRandomSeed(): number {
  return Math.floor(Math.random() * 0xffffffff);
}

/** Fisher-Yates com a fonte de aleatoriedade informada — não muta o array recebido. */
export function shuffle<T>(items: readonly T[], random: RandomSource): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}
