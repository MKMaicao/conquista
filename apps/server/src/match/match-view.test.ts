import { mockMatchState, type MatchState } from "@conquista/shared";
import { describe, expect, it } from "vitest";
import { toViewerMatchState } from "./match-view.js";

function withCards(): MatchState {
  return {
    ...mockMatchState,
    tradeIndex: 2,
    cardDeck: [{ id: "deck-1", symbol: "INFANTRY" }],
    cardDiscardPile: [{ id: "discard-1", symbol: "CAVALRY" }],
    players: mockMatchState.players.map((p, index) =>
      index === 0
        ? { ...p, hand: [{ id: "p1-a", symbol: "INFANTRY" }, { id: "p1-b", symbol: "ARTILLERY" }], cardCount: 2 }
        : { ...p, hand: [{ id: `${p.playerId}-x`, symbol: "CAVALRY" }], cardCount: 1 },
    ),
  };
}

describe("toViewerMatchState (Fase 6 — privacidade das cartas)", () => {
  it("mantém a mão completa só do próprio viewer", () => {
    const match = withCards();
    const view = toViewerMatchState(match, "player-1");
    const viewer = view.players.find((p) => p.playerId === "player-1")!;
    expect(viewer.hand).toEqual(match.players[0]!.hand);
  });

  it("redige a mão de todos os outros jogadores para []", () => {
    const match = withCards();
    const view = toViewerMatchState(match, "player-1");
    for (const player of view.players.filter((p) => p.playerId !== "player-1")) {
      expect(player.hand).toEqual([]);
    }
  });

  it("nunca mexe em cardCount — sempre a contagem pública verdadeira", () => {
    const match = withCards();
    const view = toViewerMatchState(match, "player-1");
    for (const player of view.players) {
      const original = match.players.find((p) => p.playerId === player.playerId)!;
      expect(player.cardCount).toBe(original.cardCount);
    }
  });

  it("nunca expõe o monte de compra nem o descarte, mesmo para o próprio dono de uma carta descartada", () => {
    const match = withCards();
    const view = toViewerMatchState(match, "player-1");
    expect(view.cardDeck).toEqual([]);
    expect(view.cardDiscardPile).toEqual([]);
  });

  it("redige a mão de todos quando o viewer é null (socket sem membership resolvida)", () => {
    const match = withCards();
    const view = toViewerMatchState(match, null);
    for (const player of view.players) {
      expect(player.hand).toEqual([]);
    }
  });
});

function withObjective(): MatchState {
  return {
    ...mockMatchState,
    players: mockMatchState.players.map((p, index) =>
      index === 0
        ? {
            ...p,
            objective: {
              objectiveId: "M07",
              targetPlayerId: null,
              individualTarget: 38,
              completed: false,
              requirements: [{ label: "Territórios controlados", current: 10, target: 38, met: false }],
            },
          }
        : p,
    ),
  };
}

describe("toViewerMatchState (Fase 7 — privacidade do objetivo secreto)", () => {
  it("mantém o objetivo completo só do próprio viewer", () => {
    const match = withObjective();
    const view = toViewerMatchState(match, "player-1");
    const viewer = view.players.find((p) => p.playerId === "player-1")!;
    expect(viewer.objective).toEqual(match.players[0]!.objective);
  });

  it("redige o objetivo de todos os outros jogadores para null", () => {
    const match = withObjective();
    const view = toViewerMatchState(match, "player-1");
    for (const player of view.players.filter((p) => p.playerId !== "player-1")) {
      expect(player.objective).toBeNull();
    }
  });

  it("redige o objetivo de todos quando o viewer é null", () => {
    const match = withObjective();
    const view = toViewerMatchState(match, null);
    for (const player of view.players) {
      expect(player.objective).toBeNull();
    }
  });

  it("nunca revela objetivo de quem não é o vencedor, mesmo com a partida encerrada por objetivo", () => {
    const match: MatchState = {
      ...withObjective(),
      phase: "GAME_OVER",
      winnerId: "player-1",
      victoryReason: "OBJECTIVE",
      winningObjectiveId: "M07",
      victoryAt: new Date().toISOString(),
    };
    const view = toViewerMatchState(match, "player-2");
    for (const player of view.players.filter((p) => p.playerId !== "player-1")) {
      expect(player.objective).toBeNull();
    }
  });

  it("revela o objetivo do vencedor a outros espectadores quando a vitória foi por objetivo cumprido", () => {
    const match: MatchState = {
      ...withObjective(),
      phase: "GAME_OVER",
      winnerId: "player-1",
      victoryReason: "OBJECTIVE",
      winningObjectiveId: "M07",
      victoryAt: new Date().toISOString(),
    };
    const view = toViewerMatchState(match, "player-2");
    const winner = view.players.find((p) => p.playerId === "player-1")!;
    expect(winner.objective).toEqual(match.players[0]!.objective);
  });

  it("nunca revela nenhum objetivo quando a vitória foi por Dominação ou eliminação", () => {
    for (const victoryReason of ["DOMINATION", "ELIMINATION"] as const) {
      const match: MatchState = {
        ...withObjective(),
        phase: "GAME_OVER",
        winnerId: "player-1",
        victoryReason,
        winningObjectiveId: null,
        victoryAt: new Date().toISOString(),
      };
      const view = toViewerMatchState(match, "player-2");
      const winner = view.players.find((p) => p.playerId === "player-1")!;
      expect(winner.objective).toBeNull();
    }
  });
});
