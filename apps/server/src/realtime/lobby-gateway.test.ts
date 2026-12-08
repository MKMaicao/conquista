import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { loadMapDefinition } from "@conquista/map-schema";
import type { Card, MatchObjective, MatchState } from "@conquista/shared";
import type { FastifyInstance } from "fastify";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InMemoryMatchRepository } from "../match/match-repository.js";
import { SESSION_COOKIE_NAME } from "../session/cookie.js";
import { buildTestApp } from "../test-utils/build-test-app.js";

const CLASSIC_MAP = loadMapDefinition("classic");

let app: FastifyInstance;
let baseUrl: string;
let matchRepository: InMemoryMatchRepository;
const sockets: ClientSocket[] = [];

async function createGuest(nickname: string): Promise<{ cookie: string; playerId: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/guest-session",
    payload: { nickname, avatarId: "avatar-01" },
  });
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) throw new Error("guest-session não retornou cookie de sessão");
  return { cookie: cookie.value, playerId: response.json().playerId as string };
}

function connectSocket(cookie: string): ClientSocket {
  const socket = ioClient(baseUrl, {
    path: "/socket.io",
    extraHeaders: { Cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
    transports: ["websocket"],
    forceNew: true,
  });
  sockets.push(socket);
  return socket;
}

function waitForEvent<T = unknown>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise((resolve) => {
    const handler = (payload: T): void => {
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

async function joinLobby(socket: ClientSocket, roomId: string): Promise<void> {
  const statePromise = waitForEvent(socket, "lobby:state");
  socket.emit("lobby:join", { roomId });
  await statePromise;
}

beforeEach(async () => {
  matchRepository = new InMemoryMatchRepository();
  app = buildTestApp({ matchRepository });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.disconnect();
  }
  await app.close();
});

async function createRoomWithTwoMembers() {
  const host = await createGuest("Host");
  const createResponse = await app.inject({
    method: "POST",
    url: "/v1/rooms",
    cookies: { [SESSION_COOKIE_NAME]: host.cookie },
    payload: { visibility: "PUBLIC", selectedMapId: "classic" },
  });
  const room = createResponse.json().room;

  const guest = await createGuest("Jogador 2");
  await app.inject({
    method: "POST",
    url: `/v1/rooms/${room.roomCode}/join`,
    cookies: { [SESSION_COOKIE_NAME]: guest.cookie },
    payload: {},
  });

  return { host, guest, roomId: room.roomId as string };
}

/** Chega a TURN_REINFORCEMENT via sockets reais (mesmo fluxo do teste "joga um turno completo"
 * abaixo, extraído aqui para reutilização entre os blocos de Fase 6 e Fase 7) — a distribuição
 * inicial em si já é coberta exaustivamente ali; aqui ela é só o caminho para chegar ao ponto
 * de interesse. */
async function setUpReinforcementReady() {
  const { host, guest, roomId } = await createRoomWithTwoMembers();
  const hostSocket = connectSocket(host.cookie);
  const guestSocket = connectSocket(guest.cookie);
  await joinLobby(hostSocket, roomId);
  await joinLobby(guestSocket, roomId);

  const hostReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
  hostSocket.emit("lobby:ready-changed", { actionId: randomUUID(), expectedRevision: 1, ready: true });
  const hostReady = await hostReadyPromise;
  const guestReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
  guestSocket.emit("lobby:ready-changed", { actionId: randomUUID(), expectedRevision: hostReady.revision, ready: true });
  const guestReady = await guestReadyPromise;

  const startedPromise = waitForEvent<{ matchId: string }>(hostSocket, "lobby:match-started");
  hostSocket.emit("lobby:start-requested", { actionId: randomUUID(), expectedRevision: guestReady.revision });
  const { matchId } = await startedPromise;

  const hostMatchStatePromise = waitForEvent<{ state: MatchState }>(hostSocket, "match:state");
  hostSocket.emit("match:join", { matchId });
  const guestMatchStatePromise = waitForEvent<{ state: MatchState }>(guestSocket, "match:state");
  guestSocket.emit("match:join", { matchId });
  const initialState = (await hostMatchStatePromise).state;
  await guestMatchStatePromise;

  let sharedRevision = initialState.revision;
  async function spreadAndConfirm(socket: ClientSocket, playerId: string, state: MatchState): Promise<void> {
    const owned = state.territories.filter((t) => t.ownerId === playerId);
    let remaining = state.players.find((p) => p.playerId === playerId)!.troopsToPlace;
    for (const territory of owned) {
      if (remaining <= 0) break;
      const placedPromise = waitForEvent<{ revision: number }>(socket, "match:troops-placed");
      socket.emit("match:troops-placed", { actionId: randomUUID(), expectedRevision: sharedRevision, territoryId: territory.territoryId, troopCount: 1 });
      sharedRevision = (await placedPromise).revision;
      remaining -= 1;
    }
    const confirmedPromise = waitForEvent<{ revision: number }>(socket, "match:player-confirmed");
    socket.emit("match:player-confirmed", { actionId: randomUUID(), expectedRevision: sharedRevision });
    sharedRevision = (await confirmedPromise).revision;
  }

  const completedPromise = waitForEvent<{ state: MatchState }>(hostSocket, "match:state");
  await spreadAndConfirm(hostSocket, host.playerId, initialState);
  await spreadAndConfirm(guestSocket, guest.playerId, initialState);
  const afterDistribution = (await completedPromise).state;

  const activePlayerId = afterDistribution.activePlayerId!;
  const socketByPlayerId: Record<string, ClientSocket> = { [host.playerId]: hostSocket, [guest.playerId]: guestSocket };
  const cookieByPlayerId: Record<string, string> = { [host.playerId]: host.cookie, [guest.playerId]: guest.cookie };
  const otherPlayerId = activePlayerId === host.playerId ? guest.playerId : host.playerId;
  return {
    matchId,
    roomId,
    hostSocket,
    guestSocket,
    activeSocket: socketByPlayerId[activePlayerId]!,
    otherSocket: socketByPlayerId[otherPlayerId]!,
    activePlayerId,
    otherPlayerId,
    activeCookie: cookieByPlayerId[activePlayerId]!,
    otherCookie: cookieByPlayerId[otherPlayerId]!,
    revision: afterDistribution.revision,
  };
}

describe("lobby-gateway", () => {
  it("autentica pelo cookie e envia lobby:state ao entrar", async () => {
    const { host, roomId } = await createRoomWithTwoMembers();
    const hostSocket = connectSocket(host.cookie);

    const statePromise = waitForEvent<{ state: { roomId: string; revision: number } }>(
      hostSocket,
      "lobby:state",
    );
    hostSocket.emit("lobby:join", { roomId });
    const { state } = await statePromise;

    expect(state.roomId).toBe(roomId);
  });

  it("recusa abrir o socket a partir de outro site, mesmo com cookie válido", async () => {
    const { cookie } = await createGuest("Vitima");
    const connectAs = (origin: string) => {
      const socket = ioClient(baseUrl, {
        path: "/socket.io",
        extraHeaders: { Cookie: `${SESSION_COOKIE_NAME}=${cookie}`, Origin: origin },
        transports: ["websocket"],
        forceNew: true,
      });
      sockets.push(socket);
      return new Promise<"conectou" | "recusado">((resolve) => {
        socket.once("connect", () => resolve("conectou"));
        socket.once("connect_error", () => resolve("recusado"));
      });
    };

    expect(await connectAs("https://site-malicioso.example")).toBe("recusado");
    expect(await connectAs("http://localhost:3000")).toBe("conectou");
  });

  it("rejeita conexão sem cookie de sessão válido", async () => {
    const socket = ioClient(baseUrl, {
      path: "/socket.io",
      transports: ["websocket"],
      forceNew: true,
    });
    sockets.push(socket);

    const errorPromise = waitForEvent<{ code: string }>(socket, "lobby:error");
    const disconnectPromise = new Promise<void>((resolve) =>
      socket.once("disconnect", () => resolve()),
    );

    const error = await errorPromise;
    await disconnectPromise;

    expect(error.code).toBe("UNAUTHORIZED");
  });

  it("propaga mudança de assento para os dois jogadores da sala", async () => {
    const { host, guest, roomId } = await createRoomWithTwoMembers();
    const hostSocket = connectSocket(host.cookie);
    const guestSocket = connectSocket(guest.cookie);

    await joinLobby(hostSocket, roomId);
    await joinLobby(guestSocket, roomId);

    const broadcastPromise = waitForEvent<{ playerId: string; seat: number; revision: number }>(
      hostSocket,
      "lobby:seat-changed",
    );

    guestSocket.emit("lobby:seat-changed", {
      actionId: randomUUID(),
      expectedRevision: 1,
      seat: 5,
    });

    const broadcast = await broadcastPromise;
    expect(broadcast.seat).toBe(5);
    expect(broadcast.revision).toBe(2);
  });

  it("rejeita cor já usada por outro jogador com lobby:error", async () => {
    const { host, guest, roomId } = await createRoomWithTwoMembers();
    const hostSocket = connectSocket(host.cookie);
    const guestSocket = connectSocket(guest.cookie);

    await joinLobby(hostSocket, roomId);
    await joinLobby(guestSocket, roomId);

    const hostColorPromise = waitForEvent(hostSocket, "lobby:color-changed");
    hostSocket.emit("lobby:color-changed", {
      actionId: randomUUID(),
      expectedRevision: 1,
      colorId: "cyan",
    });
    await hostColorPromise;

    const errorPromise = waitForEvent<{ code: string }>(guestSocket, "lobby:error");
    guestSocket.emit("lobby:color-changed", {
      actionId: randomUUID(),
      expectedRevision: 2,
      colorId: "cyan",
    });

    const error = await errorPromise;
    expect(error.code).toBe("COLOR_TAKEN");
  });

  it("bloqueia início até todos ficarem prontos e então emite lobby:match-started", async () => {
    const { host, guest, roomId } = await createRoomWithTwoMembers();
    const hostSocket = connectSocket(host.cookie);
    const guestSocket = connectSocket(guest.cookie);

    await joinLobby(hostSocket, roomId);
    await joinLobby(guestSocket, roomId);

    const earlyErrorPromise = waitForEvent<{ code: string }>(hostSocket, "lobby:error");
    hostSocket.emit("lobby:start-requested", { actionId: randomUUID(), expectedRevision: 1 });
    const earlyError = await earlyErrorPromise;
    expect(earlyError.code).toBe("PARTICIPANTS_NOT_READY");

    const hostReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
    hostSocket.emit("lobby:ready-changed", {
      actionId: randomUUID(),
      expectedRevision: 1,
      ready: true,
    });
    const hostReady = await hostReadyPromise;

    const guestReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
    guestSocket.emit("lobby:ready-changed", {
      actionId: randomUUID(),
      expectedRevision: hostReady.revision,
      ready: true,
    });
    const guestReady = await guestReadyPromise;

    const startedPromise = waitForEvent<{ matchId: string | null; revision: number }>(
      guestSocket,
      "lobby:match-started",
    );
    hostSocket.emit("lobby:start-requested", {
      actionId: randomUUID(),
      expectedRevision: guestReady.revision,
    });
    const started = await startedPromise;
    // Desde o Bloco 4.2, o início real da partida (RoomService.requestStart) cria uma
    // MatchState de verdade — matchId deixou de ser sempre null.
    expect(started.matchId).toEqual(expect.any(String));
  });

  it("não transfere a anfitrionança na hora, só após o prazo de tolerância sem reconexão (Iteração 3.3)", async () => {
    // Prazo de tolerância bem curto só para este teste não precisar esperar 60s de verdade;
    // os cenários completos do temporizador (reconexão, saída voluntária, sala sem ninguém
    // conectado etc.) têm cobertura com relógio falso em rooms/room-service-host-grace.test.ts.
    await app.close();
    app = buildTestApp({ hostGraceMs: 50 });
    await app.listen({ port: 0, host: "127.0.0.1" });
    baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

    const { host, guest, roomId } = await createRoomWithTwoMembers();
    const hostSocket = connectSocket(host.cookie);
    const guestSocket = connectSocket(guest.cookie);

    await joinLobby(hostSocket, roomId);
    await joinLobby(guestSocket, roomId);

    const disconnectedStatePromise = waitForEvent<{ state: { hostPlayerId: string } }>(
      guestSocket,
      "lobby:state",
    );
    hostSocket.disconnect();
    const disconnected = await disconnectedStatePromise;
    // Desconectou, mas ainda dentro do prazo: o cargo não muda ainda.
    expect(disconnected.state.hostPlayerId).toBe(host.playerId);

    const transferredStatePromise = waitForEvent<{ state: { hostPlayerId: string } }>(
      guestSocket,
      "lobby:state",
    );
    const transferred = await transferredStatePromise;
    // Prazo esgotado sem reconexão: agora sim transfere, e o servidor emite lobby:state.
    expect(transferred.state.hostPlayerId).toBe(guest.playerId);
  });

  it("cria a partida ao iniciar e permite jogar a distribuição inicial via socket até completar", async () => {
    const { host, guest, roomId } = await createRoomWithTwoMembers();
    const hostSocket = connectSocket(host.cookie);
    const guestSocket = connectSocket(guest.cookie);

    await joinLobby(hostSocket, roomId);
    await joinLobby(guestSocket, roomId);

    const hostReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
    hostSocket.emit("lobby:ready-changed", { actionId: randomUUID(), expectedRevision: 1, ready: true });
    const hostReady = await hostReadyPromise;

    const guestReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
    guestSocket.emit("lobby:ready-changed", {
      actionId: randomUUID(),
      expectedRevision: hostReady.revision,
      ready: true,
    });
    const guestReady = await guestReadyPromise;

    const startedPromise = waitForEvent<{ matchId: string; revision: number }>(
      hostSocket,
      "lobby:match-started",
    );
    hostSocket.emit("lobby:start-requested", {
      actionId: randomUUID(),
      expectedRevision: guestReady.revision,
    });
    const { matchId } = await startedPromise;

    const hostMatchStatePromise = waitForEvent<{ state: { revision: number; territories: Array<{ territoryId: string; ownerId: string | null; troopCount: number }>; players: Array<{ playerId: string; troopsToPlace: number }> } }>(
      hostSocket,
      "match:state",
    );
    hostSocket.emit("match:join", { matchId });
    const guestMatchStatePromise = waitForEvent(guestSocket, "match:state");
    guestSocket.emit("match:join", { matchId });
    const hostMatchState = (await hostMatchStatePromise).state;
    await guestMatchStatePromise;

    // A revisão é da partida inteira (não por jogador), então as ações dos dois jogadores
    // precisam encadear no mesmo contador compartilhado, em sequência. Cada jogador coloca
    // toda a reserva de uma vez no primeiro território próprio (uma ação só aceita qualquer
    // quantidade positiva) — o objetivo aqui é exercitar o fluxo real ponta a ponta via
    // socket, não repetir a cobertura exaustiva já feita em match-service.test.ts.
    let sharedRevision = hostMatchState.revision;
    async function placeAllAndConfirm(socket: typeof hostSocket, playerId: string) {
      const player = hostMatchState.players.find((p) => p.playerId === playerId)!;
      const firstOwned = hostMatchState.territories.find((t) => t.ownerId === playerId)!;

      const placedPromise = waitForEvent<{ revision: number }>(socket, "match:troops-placed");
      socket.emit("match:troops-placed", {
        actionId: randomUUID(),
        expectedRevision: sharedRevision,
        territoryId: firstOwned.territoryId,
        troopCount: player.troopsToPlace,
      });
      sharedRevision = (await placedPromise).revision;

      const confirmedPromise = waitForEvent<{ revision: number }>(socket, "match:player-confirmed");
      socket.emit("match:player-confirmed", { actionId: randomUUID(), expectedRevision: sharedRevision });
      const confirmed = await confirmedPromise;
      sharedRevision = confirmed.revision;
    }

    const completedPromise = waitForEvent<{ revision: number }>(hostSocket, "match:distribution-completed");
    await placeAllAndConfirm(hostSocket, host.playerId);
    await placeAllAndConfirm(guestSocket, guest.playerId);
    await completedPromise;
  });

  it("joga um turno completo da Fase 5 via socket: reforço, ataque, conquista e remanejamento", async () => {
    const { host, guest, roomId } = await createRoomWithTwoMembers();
    const hostSocket = connectSocket(host.cookie);
    const guestSocket = connectSocket(guest.cookie);

    await joinLobby(hostSocket, roomId);
    await joinLobby(guestSocket, roomId);

    const hostReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
    hostSocket.emit("lobby:ready-changed", { actionId: randomUUID(), expectedRevision: 1, ready: true });
    const hostReady = await hostReadyPromise;

    const guestReadyPromise = waitForEvent<{ revision: number }>(hostSocket, "lobby:ready-changed");
    guestSocket.emit("lobby:ready-changed", {
      actionId: randomUUID(),
      expectedRevision: hostReady.revision,
      ready: true,
    });
    const guestReady = await guestReadyPromise;

    const startedPromise = waitForEvent<{ matchId: string; revision: number }>(hostSocket, "lobby:match-started");
    hostSocket.emit("lobby:start-requested", { actionId: randomUUID(), expectedRevision: guestReady.revision });
    const { matchId } = await startedPromise;

    const hostMatchStatePromise = waitForEvent<{ state: MatchState }>(hostSocket, "match:state");
    hostSocket.emit("match:join", { matchId });
    const guestMatchStatePromise = waitForEvent<{ state: MatchState }>(guestSocket, "match:state");
    guestSocket.emit("match:join", { matchId });
    const initialState = (await hostMatchStatePromise).state;
    await guestMatchStatePromise;

    const socketByPlayerId = { [host.playerId]: hostSocket, [guest.playerId]: guestSocket };

    // Espalha 1 tropa em cada território próprio (em vez de empilhar tudo num só) para
    // deixar vários territórios com troopCount >= 2 — assim há muitos candidatos possíveis
    // a origem de ataque adjacente a um território inimigo, em vez de depender de um único
    // território empilhado calhar de fazer fronteira com o outro jogador.
    let sharedRevision = initialState.revision;
    async function spreadAndConfirm(socket: ClientSocket, playerId: string, state: MatchState): Promise<void> {
      const owned = state.territories.filter((t) => t.ownerId === playerId);
      let remaining = state.players.find((p) => p.playerId === playerId)!.troopsToPlace;
      for (const territory of owned) {
        if (remaining <= 0) break;
        const placedPromise = waitForEvent<{ revision: number }>(socket, "match:troops-placed");
        socket.emit("match:troops-placed", {
          actionId: randomUUID(),
          expectedRevision: sharedRevision,
          territoryId: territory.territoryId,
          troopCount: 1,
        });
        sharedRevision = (await placedPromise).revision;
        remaining -= 1;
      }
      const confirmedPromise = waitForEvent<{ revision: number }>(socket, "match:player-confirmed");
      socket.emit("match:player-confirmed", { actionId: randomUUID(), expectedRevision: sharedRevision });
      const confirmed = await confirmedPromise;
      sharedRevision = confirmed.revision;
    }

    // Só a confirmação que completa a distribuição (a do segundo jogador) dispara um
    // match:state — a do primeiro só emite match:player-confirmed (fase ainda não mudou).
    const completedPromise = waitForEvent<{ state: MatchState }>(hostSocket, "match:state");
    await spreadAndConfirm(hostSocket, host.playerId, initialState);
    await spreadAndConfirm(guestSocket, guest.playerId, initialState);
    const afterDistribution = (await completedPromise).state;
    sharedRevision = afterDistribution.revision;
    expect(afterDistribution.phase).toBe("TURN_REINFORCEMENT");

    const activePlayerId = afterDistribution.activePlayerId!;
    const activeSocket = socketByPlayerId[activePlayerId]!;
    const activePlayer = afterDistribution.players.find((p) => p.playerId === activePlayerId)!;

    // Reforço do turno: joga toda a reserva livre num território próprio qualquer e confirma.
    const ownedTerritory = afterDistribution.territories.find((t) => t.ownerId === activePlayerId)!;
    const reinforcedPromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    activeSocket.emit("match:place-reinforcements", {
      actionId: randomUUID(),
      expectedRevision: sharedRevision,
      territoryId: ownedTerritory.territoryId,
      troopCount: activePlayer.troopsToPlace,
    });
    const afterReinforcement = (await reinforcedPromise).state;
    sharedRevision = afterReinforcement.revision;

    const confirmedReinforcementsPromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    activeSocket.emit("match:confirm-reinforcements", { actionId: randomUUID(), expectedRevision: sharedRevision });
    const afterConfirmReinforcements = (await confirmedReinforcementsPromise).state;
    sharedRevision = afterConfirmReinforcements.revision;
    expect(afterConfirmReinforcements.phase).toBe("TURN_ATTACK");

    // Acha um par (origem própria, alvo inimigo) diretamente adjacente no mapa oficial.
    const candidates = [...afterConfirmReinforcements.territories]
      .filter((t) => t.ownerId === activePlayerId && t.troopCount >= 2)
      .sort((a, b) => b.troopCount - a.troopCount);
    let originId: string | undefined;
    let targetId: string | undefined;
    for (const origin of candidates) {
      const territory = CLASSIC_MAP.territoriesById.get(origin.territoryId);
      if (!territory) continue;
      const enemyNeighbor = territory.neighbors
        .map((n) => afterConfirmReinforcements.territories.find((t) => t.territoryId === n.territoryId))
        .find((t) => t?.ownerId && t.ownerId !== activePlayerId);
      if (enemyNeighbor) {
        originId = origin.territoryId;
        targetId = enemyNeighbor.territoryId;
        break;
      }
    }
    // Mapa clássico com só 2 jogadores dividindo ~metade cada: praticamente garantido haver
    // fronteira, mas se esta rodada aleatória específica não tiver nenhuma, pula o teste em
    // vez de falhar por um cenário geométrico raro (a lógica de ataque já é exaustivamente
    // coberta em match-service.test.ts; aqui o alvo é só a fiação do socket).
    if (!originId || !targetId) return;

    const expectedAutomaticAttackerDice = Math.min(
      3,
      afterConfirmReinforcements.territories.find((t) => t.territoryId === originId)!.troopCount - 1,
    );

    const attackResolvedPromise = waitForEvent<{
      attackerDice: number[];
      defenderDice: number[];
      conquered: boolean;
    }>(activeSocket, "match:attack-resolved");
    const attackStatePromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    // Envia de propósito um `attackerDiceCount` FORJADO (bem menor que o automático de
    // verdade) — Iteração 5.5: o campo não existe mais no contrato (AttackActionSchema não o
    // declara), então o Zod descarta essa chave desconhecida sem erro, e o servidor calcula a
    // quantidade real sozinho a partir das tropas da origem. Se o servidor lesse esse campo por
    // engano, a asserção abaixo (`toBe(expectedAutomaticAttackerDice)`, não `toBe(1)`) pegaria.
    activeSocket.emit("match:attack", {
      actionId: randomUUID(),
      expectedRevision: sharedRevision,
      originTerritoryId: originId,
      targetTerritoryId: targetId,
      attackerDiceCount: 1,
    });
    const attackResolved = await attackResolvedPromise;
    const afterAttack = (await attackStatePromise).state;
    sharedRevision = afterAttack.revision;

    expect(attackResolved.attackerDice.length).toBe(expectedAutomaticAttackerDice);
    expect(attackResolved.attackerDice.every((d) => d >= 1 && d <= 6)).toBe(true);

    if (afterAttack.pendingConquest) {
      const { minTroops } = afterAttack.pendingConquest;
      const movedPromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
      activeSocket.emit("match:post-conquest-move", {
        actionId: randomUUID(),
        expectedRevision: sharedRevision,
        troopCount: minTroops,
      });
      const afterMove = (await movedPromise).state;
      sharedRevision = afterMove.revision;
      expect(afterMove.pendingConquest).toBeNull();
    }

    if (afterAttack.phase === "GAME_OVER") return;

    const endAttackPromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    activeSocket.emit("match:end-attack-phase", { actionId: randomUUID(), expectedRevision: sharedRevision });
    const afterEndAttack = (await endAttackPromise).state;
    sharedRevision = afterEndAttack.revision;
    expect(afterEndAttack.phase).toBe("TURN_REDEPLOYMENT");

    const skippedPromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    activeSocket.emit("match:skip-redeployment", { actionId: randomUUID(), expectedRevision: sharedRevision });
    const afterSkip = (await skippedPromise).state;

    expect(afterSkip.phase).toBe("TURN_REINFORCEMENT");
    expect(afterSkip.activePlayerId).not.toBe(activePlayerId);
  });
});

describe("lobby-gateway — Fase 6: cartas normais (privacidade e troca via socket real)", () => {
  function card(id: string, symbol: Card["symbol"]): Card {
    return { id, symbol };
  }

  it("cada viewer só vê a própria mão — o outro jogador vê apenas cardCount, nunca os símbolos", async () => {
    const { matchId, activeSocket, otherSocket, activePlayerId, revision } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    const hand = [card("a", "INFANTRY"), card("a2", "CAVALRY"), card("a3", "ARTILLERY")];
    const forced: MatchState = {
      ...current!,
      players: current!.players.map((p) => (p.playerId === activePlayerId ? { ...p, hand, cardCount: hand.length } : p)),
    };
    await matchRepository.save(forced);

    // Qualquer ação real dispara um novo broadcast com o estado forçado acima incluso.
    const territory = forced.territories.find((t) => t.ownerId === activePlayerId)!;
    const activeStatePromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    const otherStatePromise = waitForEvent<{ state: MatchState }>(otherSocket, "match:state");
    activeSocket.emit("match:place-reinforcements", {
      actionId: randomUUID(),
      expectedRevision: revision,
      territoryId: territory.territoryId,
      troopCount: 1,
    });
    const activeView = (await activeStatePromise).state;
    const otherView = (await otherStatePromise).state;

    const selfInActiveView = activeView.players.find((p) => p.playerId === activePlayerId)!;
    expect(selfInActiveView.hand).toEqual(hand);
    expect(selfInActiveView.cardCount).toBe(3);

    const selfInOtherView = otherView.players.find((p) => p.playerId === activePlayerId)!;
    expect(selfInOtherView.hand).toEqual([]);
    expect(selfInOtherView.cardCount).toBe(3);

    // Nem o monte nem o descarte são expostos a ninguém, nem mesmo ao próprio dono.
    expect(activeView.cardDeck).toEqual([]);
    expect(activeView.cardDiscardPile).toEqual([]);
    expect(otherView.cardDeck).toEqual([]);
  });

  it("troca um conjunto de cartas via socket real: evento público sem símbolos + mão privada atualizada", async () => {
    const { matchId, activeSocket, otherSocket, activePlayerId, revision } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    const hand = [card("x", "INFANTRY"), card("y", "INFANTRY"), card("z", "INFANTRY")];
    const forced: MatchState = {
      ...current!,
      players: current!.players.map((p) => (p.playerId === activePlayerId ? { ...p, hand, cardCount: hand.length } : p)),
    };
    await matchRepository.save(forced);

    const tradedByActivePromise = waitForEvent<{ playerId: string; tradeValue: number; tradeIndex: number }>(
      activeSocket,
      "match:cards-traded",
    );
    const tradedByOtherPromise = waitForEvent<{ playerId: string; tradeValue: number }>(otherSocket, "match:cards-traded");
    const activeStatePromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    activeSocket.emit("match:trade-cards", {
      actionId: randomUUID(),
      expectedRevision: revision,
      cardIds: ["x", "y", "z"],
    });

    const tradedByActive = await tradedByActivePromise;
    const tradedByOther = await tradedByOtherPromise;
    const activeView = (await activeStatePromise).state;

    expect(tradedByActive).toEqual({ playerId: activePlayerId, tradeValue: 4, tradeIndex: 1, revision: activeView.revision });
    // O evento público nunca carrega os símbolos nem os IDs trocados.
    expect(tradedByOther).not.toHaveProperty("cardIds");
    expect(tradedByOther).not.toHaveProperty("symbols");
    expect(tradedByOther.tradeValue).toBe(4);

    const selfAfterTrade = activeView.players.find((p) => p.playerId === activePlayerId)!;
    expect(selfAfterTrade.hand).toEqual([]);
    expect(selfAfterTrade.cardCount).toBe(0);
  });

  it("concede uma carta ao fim do turno e avisa publicamente via match:card-granted (sem revelar o símbolo)", async () => {
    const { matchId, activeSocket, otherSocket, activePlayerId, revision } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    const forced: MatchState = {
      ...current!,
      phase: "TURN_REDEPLOYMENT",
      players: current!.players.map((p) => (p.playerId === activePlayerId ? { ...p, hasConqueredThisTurn: true } : p)),
    };
    await matchRepository.save(forced);

    const grantedToActivePromise = waitForEvent<{ playerId: string }>(activeSocket, "match:card-granted");
    const grantedToOtherPromise = waitForEvent<{ playerId: string }>(otherSocket, "match:card-granted");
    const activeStatePromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    activeSocket.emit("match:skip-redeployment", { actionId: randomUUID(), expectedRevision: revision });

    const grantedToActive = await grantedToActivePromise;
    const grantedToOther = await grantedToOtherPromise;
    expect(grantedToActive.playerId).toBe(activePlayerId);
    expect(grantedToOther.playerId).toBe(activePlayerId);
    expect(grantedToOther).not.toHaveProperty("symbol");

    const activeView = (await activeStatePromise).state;
    const self = activeView.players.find((p) => p.playerId === activePlayerId)!;
    expect(self.hand).toHaveLength(1);
    expect(self.cardCount).toBe(1);
  });
});

describe("lobby-gateway — Fase 7: objetivos secretos e vitória (privacidade e encerramento via socket real)", () => {
  function objective(objectiveId: MatchObjective["objectiveId"], completed: boolean): MatchObjective {
    return {
      objectiveId,
      targetPlayerId: null,
      individualTarget: 38,
      completed,
      requirements: [{ label: "Territórios controlados", current: completed ? 71 : 5, target: 38, met: completed }],
    };
  }

  it("cada jogador só vê o próprio objetivo secreto — o adversário nunca recebe seu conteúdo", async () => {
    const { matchId, activeSocket, otherSocket, activePlayerId, revision } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    const forced: MatchState = {
      ...current!,
      players: current!.players.map((p) =>
        p.playerId === activePlayerId ? { ...p, objective: objective("M07", false) } : p,
      ),
    };
    await matchRepository.save(forced);

    const territory = forced.territories.find((t) => t.ownerId === activePlayerId)!;
    const activeStatePromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    const otherStatePromise = waitForEvent<{ state: MatchState }>(otherSocket, "match:state");
    activeSocket.emit("match:place-reinforcements", {
      actionId: randomUUID(),
      expectedRevision: revision,
      territoryId: territory.territoryId,
      troopCount: 1,
    });
    const activeView = (await activeStatePromise).state;
    const otherView = (await otherStatePromise).state;

    const selfInActiveView = activeView.players.find((p) => p.playerId === activePlayerId)!;
    expect(selfInActiveView.objective).toEqual(objective("M07", false));

    const selfInOtherView = otherView.players.find((p) => p.playerId === activePlayerId)!;
    expect(selfInOtherView.objective).toBeNull();
  });

  it("declara vitória por objetivo ao fim do turno do dono, emite match:game-over e revela só o objetivo do vencedor", async () => {
    const { matchId, activeSocket, otherSocket, activePlayerId, otherPlayerId, revision } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    // Força o controle de TODOS os territórios pelo jogador ativo — forma mais simples de
    // garantir, contra o avaliador puro de verdade (nunca um mock dele), que M07 (contagem de
    // territórios) é satisfeito de fato pelo estado real da partida.
    const forced: MatchState = {
      ...current!,
      phase: "TURN_REDEPLOYMENT",
      territories: current!.territories.map((t) => ({ ...t, ownerId: activePlayerId })),
      players: current!.players.map((p) =>
        p.playerId === activePlayerId ? { ...p, hasConqueredThisTurn: true, objective: objective("M07", false) } : p,
      ),
    };
    await matchRepository.save(forced);

    const gameOverOnActivePromise = waitForEvent<{ winnerId: string; victoryReason: string; revision: number }>(
      activeSocket,
      "match:game-over",
    );
    const gameOverOnOtherPromise = waitForEvent<{ winnerId: string; victoryReason: string; revision: number }>(
      otherSocket,
      "match:game-over",
    );
    const otherStatePromise = waitForEvent<{ state: MatchState }>(otherSocket, "match:state");
    const activeStatePromise = waitForEvent<{ state: MatchState }>(activeSocket, "match:state");
    activeSocket.emit("match:skip-redeployment", { actionId: randomUUID(), expectedRevision: revision });

    const gameOverOnActive = await gameOverOnActivePromise;
    const gameOverOnOther = await gameOverOnOtherPromise;
    expect(gameOverOnActive).toEqual({ winnerId: activePlayerId, victoryReason: "OBJECTIVE", revision: gameOverOnActive.revision });
    expect(gameOverOnOther).toEqual(gameOverOnActive);

    const otherView = (await otherStatePromise).state;
    expect(otherView.phase).toBe("GAME_OVER");
    expect(otherView.winnerId).toBe(activePlayerId);
    expect(otherView.victoryReason).toBe("OBJECTIVE");
    expect(otherView.winningObjectiveId).toBe("M07");

    // Política de revelação pós-jogo: só o objetivo do VENCEDOR é revelado a todos quando a
    // vitória foi por objetivo cumprido — visto aqui da perspectiva do PERDEDOR.
    const winnerInOtherView = otherView.players.find((p) => p.playerId === activePlayerId)!;
    expect(winnerInOtherView.objective?.objectiveId).toBe("M07");
    expect(winnerInOtherView.objective?.completed).toBe(true);

    // E, da perspectiva do próprio VENCEDOR, o objetivo do perdedor nunca é revelado — a
    // política nunca se estende a quem não ganhou, mesmo depois do fim de jogo.
    const activeView = (await activeStatePromise).state;
    const loserInActiveView = activeView.players.find((p) => p.playerId === otherPlayerId)!;
    expect(loserInActiveView.objective).toBeNull();
  });

  it("bloqueia qualquer ação nova depois do fim de jogo (encerramento idempotente)", async () => {
    const { matchId, activeSocket, revision } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    const forced: MatchState = {
      ...current!,
      phase: "GAME_OVER",
      winnerId: current!.activePlayerId,
      victoryReason: "ELIMINATION",
      victoryAt: new Date().toISOString(),
    };
    await matchRepository.save(forced);

    const errorPromise = waitForEvent<{ code: string }>(activeSocket, "match:error");
    activeSocket.emit("match:skip-redeployment", { actionId: randomUUID(), expectedRevision: revision });
    const error = await errorPromise;
    expect(error.code).toBe("PHASE_MISMATCH");

    expect((await matchRepository.findById(matchId))!.phase).toBe("GAME_OVER");
  });

  it("espectador nunca recebe o estado da partida, nem redigido — match:join é rejeitado com NOT_A_PARTICIPANT", async () => {
    const { matchId, roomId } = await setUpReinforcementReady();

    const spectatorGuest = await createGuest("Espectador");
    // `asSpectator: true` força o papel independentemente de haver assento livre — não existe
    // hoje nenhum caminho de "assistir" uma partida em andamento: quem não é HOST/PLAYER no
    // lobby nunca entra em `match.players`, e `match:join` exige participação (seção 16).
    await app.inject({
      method: "POST",
      url: `/v1/rooms/${roomId}/join`,
      cookies: { [SESSION_COOKIE_NAME]: spectatorGuest.cookie },
      payload: { asSpectator: true },
    });
    const spectatorSocket = connectSocket(spectatorGuest.cookie);

    const errorPromise = waitForEvent<{ code: string }>(spectatorSocket, "match:error");
    const statePromiseRace = waitForEvent<{ state: MatchState }>(spectatorSocket, "match:state");
    spectatorSocket.emit("match:join", { matchId });
    const error = await errorPromise;

    expect(error.code).toBe("NOT_A_PARTICIPANT");
    // Garantia extra: nenhum match:state chega nem depois do erro (sem race onde o espectador
    // acabasse recebendo um broadcast da sala por outro caminho).
    const raced = await Promise.race([
      statePromiseRace.then(() => "state" as const),
      new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 300)),
    ]);
    expect(raced).toBe("timeout");
  });

  it("reconexão ANTES da vitória: um socket novo recupera seu próprio objetivo intacto, nunca o de ninguém mais", async () => {
    const { matchId, activeSocket, activePlayerId, activeCookie } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    const forced: MatchState = {
      ...current!,
      players: current!.players.map((p) =>
        p.playerId === activePlayerId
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
    await matchRepository.save(forced);

    // Desconecta de verdade (fecha o socket) e reconecta com um socket TOTALMENTE NOVO, mesmo
    // cookie de sessão — nunca reaproveita nada em memória do socket antigo, equivalente a
    // perder e recuperar a conexão de rede de verdade.
    const disconnectedPromise = waitForEvent(activeSocket, "disconnect");
    activeSocket.disconnect();
    await disconnectedPromise;

    const reconnectedSocket = connectSocket(activeCookie);
    const statePromise = waitForEvent<{ state: MatchState }>(reconnectedSocket, "match:state");
    reconnectedSocket.emit("match:join", { matchId });
    const restored = (await statePromise).state;

    expect(restored.phase).not.toBe("GAME_OVER");
    const self = restored.players.find((p) => p.playerId === activePlayerId)!;
    expect(self.objective?.objectiveId).toBe("M07");
    expect(self.objective?.requirements).toEqual([{ label: "Territórios controlados", current: 10, target: 38, met: false }]);
    expect(self.status).toBe("CONNECTED"); // `match:join` já marca CONNECTED de novo ao reconectar
  });

  it("reconexão DEPOIS da vitória: um socket novo restaura a tela final completa só com match:state (sem depender de match:game-over)", async () => {
    const { matchId, activePlayerId, otherCookie } = await setUpReinforcementReady();

    const current = await matchRepository.findById(matchId);
    const forced: MatchState = {
      ...current!,
      phase: "GAME_OVER",
      winnerId: activePlayerId,
      victoryReason: "OBJECTIVE",
      winningObjectiveId: "M07",
      victoryAt: new Date().toISOString(),
      players: current!.players.map((p) =>
        p.playerId === activePlayerId
          ? {
              ...p,
              objective: {
                objectiveId: "M07",
                targetPlayerId: null,
                individualTarget: 38,
                completed: true,
                requirements: [{ label: "Territórios controlados", current: 40, target: 38, met: true }],
              },
            }
          : p,
      ),
    };
    await matchRepository.save(forced);

    // Um socket TOTALMENTE NOVO (equivalente a abrir o navegador de novo depois do fim de jogo,
    // ou reconectar depois de ter desconectado antes do fim) nunca recebeu nenhum
    // `match:game-over` — só `match:join` → `match:state`. A tela final (Bloco 7.3) é desenhada
    // inteiramente a partir de `match.phase === "GAME_OVER"`, exatamente para este caso
    // funcionar sem o evento de transição.
    const freshSocket = connectSocket(otherCookie);
    const statePromise = waitForEvent<{ state: MatchState }>(freshSocket, "match:state");
    freshSocket.emit("match:join", { matchId });
    const restored = (await statePromise).state;

    expect(restored.phase).toBe("GAME_OVER");
    expect(restored.winnerId).toBe(activePlayerId);
    expect(restored.victoryReason).toBe("OBJECTIVE");
    // Política de revelação: o espectador-reconectado (o perdedor, aqui) vê o objetivo do
    // VENCEDOR revelado, nunca o próprio... mas como ele não tinha objetivo seu próprio forçado
    // neste cenário, a asserção relevante é apenas que o do vencedor chega revelado.
    const winner = restored.players.find((p) => p.playerId === activePlayerId)!;
    expect(winner.objective?.objectiveId).toBe("M07");
    expect(winner.objective?.completed).toBe(true);
  });
});
