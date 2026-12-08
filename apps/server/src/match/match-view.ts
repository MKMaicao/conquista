import type { MatchState } from "@conquista/shared";

/**
 * Projeta o estado autoritativo da partida para um viewer específico (Fase 6, seção 12:
 * "cartas de cada jogador são secretas; adversários veem somente informações públicas
 * permitidas"). O próprio jogador vê a mão completa (símbolos inclusos); todos os demais só
 * veem `cardCount` (já sempre verdadeiro em `match`, não precisa de ajuste aqui) — nunca os
 * símbolos de cartas alheias. O monte de compra e o descarte nunca são expostos pela rede:
 * ninguém precisa ver os IDs/símbolos de cartas que não estão na própria mão, nem mesmo o
 * próprio dono de uma carta que acabou de ir para o descarte.
 *
 * Fase 7, seção 15/16: o objetivo secreto de cada jogador segue a MESMA regra — redigido para
 * `null` para qualquer um que não seja o próprio dono. A ÚNICA exceção é a política de
 * revelação pós-jogo (preenchida em docs/DECISIONS.md, Fase 7 Bloco 7.0, já que os documentos
 * de requisito não especificam isto): quando a partida termina por objetivo cumprido
 * (`victoryReason === "OBJECTIVE"`), o objetivo do VENCEDOR é revelado a todos como o próprio
 * motivo da vitória. Vitória por Dominação ou eliminação nunca revela nenhum objetivo — os de
 * todos os outros jogadores continuam privados para sempre, mesmo depois do fim de jogo.
 *
 * `viewerPlayerId` é `null` quando o socket ainda não tem uma `MatchSocketMembership`
 * resolvida (não deveria acontecer em prática — só sockets que já deram `match:join` chegam
 * a um `broadcastMatchState`) — nesse caso redige a mão e o objetivo de TODOS por segurança,
 * nunca o contrário.
 */
export function toViewerMatchState(match: MatchState, viewerPlayerId: string | null): MatchState {
  const revealWinnerObjective = match.phase === "GAME_OVER" && match.victoryReason === "OBJECTIVE";
  return {
    ...match,
    players: match.players.map((player) => {
      if (player.playerId === viewerPlayerId) return player;
      const isRevealedWinner = revealWinnerObjective && player.playerId === match.winnerId;
      return {
        ...player,
        hand: [],
        objective: isRevealedWinner ? player.objective : null,
      };
    }),
    cardDeck: [],
    cardDiscardPile: [],
  };
}
