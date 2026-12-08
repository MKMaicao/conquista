import { randomUUID } from "node:crypto";
import { DEFAULT_ROOM_SETTINGS, type MatchState } from "@conquista/shared";
import type { FastifyInstance } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryMatchRepository } from "../match/match-repository.js";
import { SESSION_COOKIE_NAME } from "../session/cookie.js";
import { buildTestApp } from "../test-utils/build-test-app.js";

async function createGuest(app: FastifyInstance, nickname: string): Promise<{ cookie: string; playerId: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/guest-session",
    payload: { nickname, avatarId: "avatar-01" },
  });
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) throw new Error("guest-session não retornou cookie de sessão");
  return { cookie: cookie.value, playerId: response.json().playerId as string };
}

function withCookie(cookie: string): Record<string, string> {
  return { [SESSION_COOKIE_NAME]: cookie };
}

function buildMatchWithHandAndObjective(roomId: string, playerAId: string, playerBId: string): MatchState {
  const matchId = randomUUID();
  return {
    matchId,
    roomId,
    mapId: "classic",
    revision: 0,
    phase: "TURN_REINFORCEMENT",
    activePlayerId: playerAId,
    turnOrder: [playerAId, playerBId],
    players: [
      {
        playerId: playerAId,
        nickname: "Jogador A",
        avatarId: "avatar-01",
        colorId: "cyan",
        turnOrder: 0,
        status: "CONNECTED",
        isEliminated: false,
        troopsToPlace: 0,
        hasConfirmedInitialDistribution: true,
        regionReinforcements: {},
        hand: [{ id: "a1", symbol: "INFANTRY" }],
        cardCount: 1,
        hasConqueredThisTurn: false,
        objective: {
          objectiveId: "M07",
          targetPlayerId: null,
          individualTarget: 38,
          completed: false,
          requirements: [{ label: "Territórios controlados", current: 10, target: 38, met: false }],
        },
        eliminatedByPlayerId: null,
      },
      {
        playerId: playerBId,
        nickname: "Jogador B",
        avatarId: "avatar-01",
        colorId: "green",
        turnOrder: 1,
        status: "CONNECTED",
        isEliminated: false,
        troopsToPlace: 0,
        hasConfirmedInitialDistribution: true,
        regionReinforcements: {},
        hand: [],
        cardCount: 0,
        hasConqueredThisTurn: false,
        objective: null,
        eliminatedByPlayerId: null,
      },
    ],
    territories: [
      { territoryId: "BRA", ownerId: playerAId, troopCount: 3 },
      { territoryId: "ARG", ownerId: playerBId, troopCount: 3 },
    ],
    settings: DEFAULT_ROOM_SETTINGS,
    log: [],
    turnNumber: 1,
    turnDeadline: null,
    pendingConquest: null,
    winnerId: null,
    victoryReason: null,
    winningObjectiveId: null,
    victoryAt: null,
    tradeIndex: 0,
    cardDeck: [],
    cardDiscardPile: [],
  };
}

describe("GET /v1/matches/:matchId (privacidade — achado do Bloco 7.4)", () => {
  let app: FastifyInstance;
  let matchRepository: InMemoryMatchRepository;

  beforeEach(() => {
    matchRepository = new InMemoryMatchRepository();
    app = buildTestApp({ matchRepository });
  });

  it("rejeita sem sessão de convidado", async () => {
    const response = await app.inject({ method: "GET", url: `/v1/matches/${randomUUID()}` });
    expect(response.statusCode).toBe(401);
  });

  it("rejeita quem não participa da partida (NOT_A_PARTICIPANT)", async () => {
    const a = await createGuest(app, "A");
    const b = await createGuest(app, "B");
    const outsider = await createGuest(app, "Fora");
    const match = buildMatchWithHandAndObjective(randomUUID(), a.playerId, b.playerId);
    await matchRepository.save(match);

    const response = await app.inject({
      method: "GET",
      url: `/v1/matches/${match.matchId}`,
      cookies: withCookie(outsider.cookie),
    });
    expect(response.statusCode).toBe(403);
  });

  it("devolve a MÃO e o OBJETIVO completos só ao próprio dono — nunca a quem pede como outro jogador", async () => {
    const a = await createGuest(app, "A");
    const b = await createGuest(app, "B");
    const match = buildMatchWithHandAndObjective(randomUUID(), a.playerId, b.playerId);
    await matchRepository.save(match);

    const asA = await app.inject({ method: "GET", url: `/v1/matches/${match.matchId}`, cookies: withCookie(a.cookie) });
    expect(asA.statusCode).toBe(200);
    const matchForA = asA.json().match as MatchState;
    const selfInA = matchForA.players.find((p) => p.playerId === a.playerId)!;
    expect(selfInA.hand).toEqual([{ id: "a1", symbol: "INFANTRY" }]);
    expect(selfInA.objective).toEqual(match.players[0]!.objective);

    const asB = await app.inject({ method: "GET", url: `/v1/matches/${match.matchId}`, cookies: withCookie(b.cookie) });
    expect(asB.statusCode).toBe(200);
    const matchForB = asB.json().match as MatchState;
    // Antes da correção, este GET devolvia o MatchState autoritativo sem nenhuma projeção —
    // B conseguia ler a mão e o objetivo secreto de A só autenticando como B. Agora precisa
    // vir redigido, exatamente como o socket já faz via `toViewerMatchState`.
    const aInB = matchForB.players.find((p) => p.playerId === a.playerId)!;
    expect(aInB.hand).toEqual([]);
    expect(aInB.objective).toBeNull();
    // Informação pública (território, cardCount, status) continua visível normalmente.
    expect(aInB.cardCount).toBe(1);
  });

  it("revela o objetivo do VENCEDOR a todos quando a vitória foi por objetivo cumprido (mesma política do socket)", async () => {
    const a = await createGuest(app, "A");
    const b = await createGuest(app, "B");
    const base = buildMatchWithHandAndObjective(randomUUID(), a.playerId, b.playerId);
    const finished: MatchState = {
      ...base,
      phase: "GAME_OVER",
      winnerId: a.playerId,
      victoryReason: "OBJECTIVE",
      winningObjectiveId: "M07",
      victoryAt: new Date().toISOString(),
      players: base.players.map((p) => (p.playerId === a.playerId ? { ...p, objective: { ...p.objective!, completed: true } } : p)),
    };
    await matchRepository.save(finished);

    const asB = await app.inject({ method: "GET", url: `/v1/matches/${finished.matchId}`, cookies: withCookie(b.cookie) });
    const matchForB = asB.json().match as MatchState;
    const winnerInB = matchForB.players.find((p) => p.playerId === a.playerId)!;
    expect(winnerInB.objective?.objectiveId).toBe("M07");
    expect(winnerInB.objective?.completed).toBe(true);
  });
});
