import { describe, expect, it } from "vitest";
import { MatchStateSchema } from "./match.js";
import { mockMatchState } from "./mocks.js";

function clone(): typeof mockMatchState {
  return structuredClone(mockMatchState);
}

describe("MatchStateSchema", () => {
  it("aceita o mock oficial", () => {
    expect(() => MatchStateSchema.parse(mockMatchState)).not.toThrow();
  });

  it("rejeita dois jogadores com o mesmo playerId", () => {
    const match = clone();
    match.players[1]!.playerId = match.players[0]!.playerId;
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });

  it("rejeita turnOrder que não bate com os jogadores", () => {
    const match = clone();
    match.turnOrder = ["player-1"];
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });

  it("rejeita activePlayerId que não é um jogador da partida", () => {
    const match = clone();
    match.activePlayerId = "fantasma";
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });

  it("rejeita dois territórios com o mesmo territoryId", () => {
    const match = clone();
    match.territories[1]!.territoryId = match.territories[0]!.territoryId;
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });

  it("rejeita território pertencente a um jogador inexistente", () => {
    const match = clone();
    match.territories[0]!.ownerId = "fantasma";
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });

  it("aceita território sem dono (ownerId nulo)", () => {
    const match = clone();
    match.territories[0]!.ownerId = null;
    expect(() => MatchStateSchema.parse(match)).not.toThrow();
  });

  it("rejeita winnerId sem victoryReason/victoryAt (precisam nascer e morrer juntos)", () => {
    const match = clone();
    match.winnerId = match.players[0]!.playerId;
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });

  it("rejeita victoryReason sem winnerId", () => {
    const match = clone();
    match.victoryReason = "ELIMINATION";
    match.victoryAt = "2026-10-02T12:00:00.000Z";
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });

  it("aceita um encerramento formal consistente (vitória por objetivo)", () => {
    const match = clone();
    match.phase = "GAME_OVER";
    match.winnerId = match.players[0]!.playerId;
    match.victoryReason = "OBJECTIVE";
    match.winningObjectiveId = "M07";
    match.victoryAt = "2026-10-02T12:00:00.000Z";
    expect(() => MatchStateSchema.parse(match)).not.toThrow();
  });

  it("rejeita winningObjectiveId quando victoryReason não é OBJECTIVE", () => {
    const match = clone();
    match.phase = "GAME_OVER";
    match.winnerId = match.players[0]!.playerId;
    match.victoryReason = "ELIMINATION";
    match.victoryAt = "2026-10-02T12:00:00.000Z";
    match.winningObjectiveId = "M07";
    expect(() => MatchStateSchema.parse(match)).toThrow();
  });
});
