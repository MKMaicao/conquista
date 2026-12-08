import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import { MATCH_SOCKET_EVENTS, type MatchErrorPayload, type MatchStatePayload } from "@conquista/shared";
import {
  createReadyMatch,
  closeRig,
  distributeReserveOntoTerritory,
  distributeReserveAndConfirm,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  loadMapAssets,
} from "./fase5-helpers.js";

/**
 * Fase 5 — gate: robustez do protocolo de ações (actionId duplicado, expectedRevision
 * desatualizado, dois comandos concorrentes), com backend real (Fastify + Socket.IO +
 * Postgres). Diferente das outras suítes desta fase, aqui a interação não passa pela interface —
 * o ponto sob teste é justamente o contrato de concorrência otimista do PRÓPRIO protocolo
 * (`actionId` + `expectedRevision`), então uma conexão de socket própria, falando o protocolo
 * real contra o MESMO servidor real e o mesmo Postgres real que a interface usa, é o jeito mais
 * direto de provocar exatamente as condições de borda exigidas (ação duplicada, revisão
 * desatualizada, corrida entre dois comandos) sem depender de coincidências de timing de clique.
 * A sessão usada nesta conexão bruta é a mesma sessão real já autenticada pela interface (o
 * cookie é extraído do contexto do navegador depois do fluxo normal de entrar na sala/partida).
 */

const assets = loadMapAssets();
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const SESSION_COOKIE_NAME = "conquista_session";

async function extractSessionCookie(page: Page): Promise<string> {
  const cookies = await page.context().cookies(API_BASE);
  const cookie = cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) throw new Error(`Cookie de sessão (${SESSION_COOKIE_NAME}) não encontrado no contexto do navegador.`);
  return cookie.value;
}

function connectMatchSocket(cookie: string, matchId: string): Promise<{ socket: ClientSocket; initialState: MatchStatePayload["state"] }> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(API_BASE, {
      path: "/socket.io",
      extraHeaders: { Cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
      transports: ["websocket"],
      forceNew: true,
    });
    const timeout = setTimeout(() => reject(new Error("Timeout conectando socket de protocolo.")), 10_000);
    socket.on("connect_error", (err) => { clearTimeout(timeout); reject(err); });
    socket.once(MATCH_SOCKET_EVENTS.STATE, (payload: MatchStatePayload) => {
      clearTimeout(timeout);
      resolve({ socket, initialState: payload.state });
    });
    socket.emit(MATCH_SOCKET_EVENTS.JOIN, { matchId });
  });
}

function waitForOneOf(socket: ClientSocket, events: string[], timeoutMs = 8_000): Promise<{ event: string; payload: unknown }> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      for (const event of events) socket.off(event, handlers[event]!);
      reject(new Error(`Timeout esperando um de: ${events.join(", ")}`));
    }, timeoutMs);
    const handlers: Record<string, (payload: unknown) => void> = {};
    for (const event of events) {
      const handler = (payload: unknown) => {
        clearTimeout(timeout);
        for (const other of events) socket.off(other, handlers[other]!);
        resolve({ event, payload });
      };
      handlers[event] = handler;
      socket.once(event, handler);
    }
  });
}

/** Monta uma partida real de 2 jogadores até TURN_REINFORCEMENT, igual ao início das outras
 * suítes de Fase 5 — o suficiente para ter um jogador ativo com território próprio e reserva
 * livre para testar as ações de protocolo sobre um estado real e válido. */
async function setUpAtReinforcement(browser: Parameters<typeof createReadyMatch>[0]) {
  const rig = await createReadyMatch(browser, ["Jogador Um", "Jogador Dois"], { maxTurnDuration: true });
  const [host, guest] = rig.pages as [Page, Page];
  await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
  const matchId = await readMatchIdFromUrlOrStorage(host);

  const initialState = (await fetchMatchState(host, matchId)).body.match;
  const hostId = initialState.players.find((p) => p.nickname === "Jogador Um")!.playerId;
  const firstActiveId = initialState.turnOrder[0]!;
  const firstActivePage = firstActiveId === hostId ? host : guest;
  const otherDistPage = firstActiveId === hostId ? guest : host;
  const safeOriginCandidate = pickSafeOriginCandidate(
    initialState.territories.filter((t) => t.ownerId === firstActiveId).map((t) => t.territoryId),
  );
  await distributeReserveOntoTerritory(firstActivePage, safeOriginCandidate, assets);
  await distributeReserveAndConfirm(otherDistPage);

  const state = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
  const activeId = state.activePlayerId!;
  const activePage = activeId === hostId ? host : guest;
  await dismissNoticeIfPresent(activePage);

  const cookie = await extractSessionCookie(activePage);
  const owned = state.territories.filter((t) => t.ownerId === activeId);
  return { rig, matchId, activePage, activeId, cookie, owned, revision: state.revision };
}

test.describe("Fase 5 — robustez do protocolo de ações", () => {
  test("actionId duplicado não aplica a ação duas vezes", async ({ browser }) => {
    test.setTimeout(60_000);
    const { rig, matchId, activePage, activeId, cookie, owned, revision } = await setUpAtReinforcement(browser);
    try {
      const { socket, initialState } = await connectMatchSocket(cookie, matchId);
      try {
        expect(initialState.revision).toBe(revision);
        const before = initialState.players.find((p) => p.playerId === activeId)!.troopsToPlace;
        const territoryId = owned[0]!.territoryId;
        const actionId = randomUUID();

        socket.emit(MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS, { actionId, expectedRevision: initialState.revision, territoryId, troopCount: 1 });
        const first = await waitForOneOf(socket, [MATCH_SOCKET_EVENTS.STATE, MATCH_SOCKET_EVENTS.ERROR]);
        expect(first.event).toBe(MATCH_SOCKET_EVENTS.STATE);
        const afterFirst = (first.payload as MatchStatePayload).state;
        expect(afterFirst.players.find((p) => p.playerId === activeId)!.troopsToPlace).toBe(before - 1);

        // Reenvia a MESMA ação (mesmo actionId), como um cliente reenviaria depois de perder a
        // confirmação por uma falha de rede — mesmo com um expectedRevision já correto e atual,
        // o servidor deve reconhecer o actionId repetido e recusar aplicar de novo.
        socket.emit(MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS, { actionId, expectedRevision: afterFirst.revision, territoryId, troopCount: 1 });
        const second = await waitForOneOf(socket, [MATCH_SOCKET_EVENTS.STATE, MATCH_SOCKET_EVENTS.ERROR]);
        expect(second.event).toBe(MATCH_SOCKET_EVENTS.ERROR);
        expect((second.payload as MatchErrorPayload).code).toBe("DUPLICATE_ACTION");

        const finalState = (await fetchMatchState(activePage, matchId)).body.match;
        expect(finalState.players.find((p) => p.playerId === activeId)!.troopsToPlace).toBe(before - 1);
        expect(finalState.revision).toBe(afterFirst.revision);
      } finally {
        socket.disconnect();
      }
    } finally {
      await closeRig(rig);
    }
  });

  test("expectedRevision desatualizado é rejeitado e o cliente conseguE resincronizar", async ({ browser }) => {
    test.setTimeout(60_000);
    const { rig, matchId, activePage, activeId, cookie, owned } = await setUpAtReinforcement(browser);
    try {
      const { socket, initialState } = await connectMatchSocket(cookie, matchId);
      try {
        const before = initialState.players.find((p) => p.playerId === activeId)!.troopsToPlace;
        const territoryId = owned[0]!.territoryId;

        // expectedRevision já nasce desatualizado (uma unidade atrás da revisão real conhecida).
        const staleRevision = Math.max(0, initialState.revision - 1);
        socket.emit(MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS, { actionId: randomUUID(), expectedRevision: staleRevision, territoryId, troopCount: 1 });
        const staleResult = await waitForOneOf(socket, [MATCH_SOCKET_EVENTS.STATE, MATCH_SOCKET_EVENTS.ERROR]);
        expect(staleResult.event).toBe(MATCH_SOCKET_EVENTS.ERROR);
        expect((staleResult.payload as MatchErrorPayload).code).toBe("STALE_REVISION");

        // Nada deve ter mudado no servidor (a ação rejeitada nunca aplicou).
        const afterRejection = (await fetchMatchState(activePage, matchId)).body.match;
        expect(afterRejection.players.find((p) => p.playerId === activeId)!.troopsToPlace).toBe(before);
        expect(afterRejection.revision).toBe(initialState.revision);

        // Resincroniza (busca a revisão real atual) e reenvia com o expectedRevision correto —
        // agora deve aplicar normalmente.
        socket.emit(MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS, { actionId: randomUUID(), expectedRevision: afterRejection.revision, territoryId, troopCount: 1 });
        const resynced = await waitForOneOf(socket, [MATCH_SOCKET_EVENTS.STATE, MATCH_SOCKET_EVENTS.ERROR]);
        expect(resynced.event).toBe(MATCH_SOCKET_EVENTS.STATE);
        expect((resynced.payload as MatchStatePayload).state.players.find((p) => p.playerId === activeId)!.troopsToPlace).toBe(before - 1);
      } finally {
        socket.disconnect();
      }
    } finally {
      await closeRig(rig);
    }
  });

  test("dois comandos concorrentes com a mesma expectedRevision não aplicam os dois nem geram tropas negativas", async ({ browser }) => {
    test.setTimeout(60_000);
    const { rig, matchId, activePage, activeId, cookie, owned } = await setUpAtReinforcement(browser);
    try {
      const { socket, initialState } = await connectMatchSocket(cookie, matchId);
      try {
        const before = initialState.players.find((p) => p.playerId === activeId)!.troopsToPlace;
        expect(owned.length).toBeGreaterThanOrEqual(2);
        const territoryA = owned[0]!.territoryId;
        const territoryB = owned[1]!.territoryId;
        const actionIdA = randomUUID();
        const actionIdB = randomUUID();

        // Um único par de listeners compartilhado (registrado uma vez, não um por comando):
        // `match:state` é um BROADCAST (sem actionId de volta) e `match:error` é dirigido ao
        // remetente com o `actionId` de quem falhou — se cada comando registrasse seu próprio
        // listener independente, o ÚNICO `match:state` emitido (da ação que vencer) dispararia
        // AMBOS os listeners ao mesmo tempo, fazendo parecer que os dois "sucederam" com o
        // mesmo payload. Por isso a correlação aqui é: no máximo 1 `match:state` no total (quem
        // venceu) e exatamente 1 `match:error` cujo `actionId` identifica quem perdeu.
        const stateEvents: MatchStatePayload[] = [];
        const errorEvents: MatchErrorPayload[] = [];
        const collected = new Promise<void>((resolve) => {
          let count = 0;
          const onState = (payload: MatchStatePayload) => { stateEvents.push(payload); if (++count >= 2) finish(); };
          const onError = (payload: MatchErrorPayload) => { errorEvents.push(payload); if (++count >= 2) finish(); };
          const finish = () => { socket.off(MATCH_SOCKET_EVENTS.STATE, onState); socket.off(MATCH_SOCKET_EVENTS.ERROR, onError); resolve(); };
          socket.on(MATCH_SOCKET_EVENTS.STATE, onState);
          socket.on(MATCH_SOCKET_EVENTS.ERROR, onError);
          setTimeout(finish, 8_000);
        });

        // Dispara os dois comandos de propósito na mesma revisão esperada, sem esperar a
        // resposta do primeiro antes de enviar o segundo — simula dois comandos concorrentes de
        // verdade (não uma sequência que só parece concorrente). O servidor processa em algum
        // ordem serial e só um dos dois pode valer, já que ambos partem da mesma revisão.
        socket.emit(MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS, { actionId: actionIdA, expectedRevision: initialState.revision, territoryId: territoryA, troopCount: 1 });
        socket.emit(MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS, { actionId: actionIdB, expectedRevision: initialState.revision, territoryId: territoryB, troopCount: 1 });
        await collected;

        expect(stateEvents).toHaveLength(1);
        expect(errorEvents).toHaveLength(1);
        expect(errorEvents[0]!.code).toBe("STALE_REVISION");
        expect([actionIdA, actionIdB]).toContain(errorEvents[0]!.actionId);

        const finalState = (await fetchMatchState(activePage, matchId)).body.match;
        const finalSelf = finalState.players.find((p) => p.playerId === activeId)!;
        expect(finalSelf.troopsToPlace).toBe(before - 1);
        expect(finalSelf.troopsToPlace).toBeGreaterThanOrEqual(0);
        const territoryAState = finalState.territories.find((t) => t.territoryId === territoryA)!;
        const territoryBState = finalState.territories.find((t) => t.territoryId === territoryB)!;
        expect(territoryAState.troopCount).toBeGreaterThanOrEqual(0);
        expect(territoryBState.troopCount).toBeGreaterThanOrEqual(0);
      } finally {
        socket.disconnect();
      }
    } finally {
      await closeRig(rig);
    }
  });
});
