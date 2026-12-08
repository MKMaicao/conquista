/**
 * Iteração 5.7: limite do avanço obrigatório logo depois de conquistar um território — a
 * origem sempre pode deixar de 1 até `POST_CONQUEST_MAX_ADVANCE` tropas irem para o destino
 * (nunca mais do que isso, mesmo que a origem tenha muito mais tropas disponíveis), sempre
 * deixando ao menos 1 tropa para trás. Constante nomeada do ruleset — não hardcoded dentro da
 * função — para um ruleset futuro poder ajustá-la sem mexer na lógica. Vale SÓ para este avanço
 * obrigatório pós-conquista; o remanejamento comum (fase própria do turno) não tem esse teto e
 * continua limitado só por `troopCount - 1` da origem.
 */
export const POST_CONQUEST_MAX_ADVANCE = 4;
export const POST_CONQUEST_MIN_ADVANCE = 1;

export interface PostConquestAdvanceRange {
  minTroops: number;
  maxTroops: number;
}

/**
 * `originTroopsAfterBattle` é a contagem de tropas na origem IMEDIATAMENTE após a rolagem que
 * conquistou o território (antes de qualquer tropa ainda ir para o destino) — sempre `>= 2`,
 * já que uma rolagem só zera o alvo quando o atacante não perde nenhuma tropa nela, e a origem
 * precisa de pelo menos 2 tropas para iniciar qualquer ataque.
 */
export function postConquestAdvanceRange(originTroopsAfterBattle: number): PostConquestAdvanceRange {
  return {
    minTroops: POST_CONQUEST_MIN_ADVANCE,
    maxTroops: Math.min(POST_CONQUEST_MAX_ADVANCE, originTroopsAfterBattle - 1),
  };
}
