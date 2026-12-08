import { test, expect, type Page } from "@playwright/test";
import {
  createReadyMatch,
  closeRig,
  spreadReserveAndConfirm,
  confirmReinforcementViaUi,
  dismissNoticeIfPresent,
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  loadMapAssets,
  pickSafeOriginCandidate,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 5 — gate: partida real com 4 e com 8 jogadores, com backend real (Fastify + Socket.IO +
 * Postgres) e mapa real. Não repete uma campanha de combate inteira (já coberta pelas suítes de
 * 2 jogadores) — o que este teste prova especificamente é que a ROTAÇÃO DE TURNO server-side
 * funciona corretamente para mais de 2 jogadores: cada jogador, na ordem real de `turnOrder`,
 * consegue reforçar, avançar por ataque (recuando sem atacar) e por remanejamento (pulando), e a
 * vez chega de volta ao primeiro jogador depois de uma rodada completa.
 */

const assets = loadMapAssets();

async function playOneFullRound(rig: Rig, nicknames: string[]) {
  const host = rig.pages[0]!;
  await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
  const matchId = await readMatchIdFromUrlOrStorage(host);
  const initial = (await fetchMatchState(host, matchId)).body.match;
  expect(initial.turnOrder.length).toBe(nicknames.length);

  const pageByPlayerId = new Map<string, Page>();
  for (let i = 0; i < rig.pages.length; i++) {
    const player = initial.players.find((p) => p.nickname === nicknames[i])!;
    pageByPlayerId.set(player.playerId, rig.pages[i]!);
  }

  // A distribuição inicial não é por turno — cada jogador confirma a própria independentemente
  // dos demais — mas a revisão da partida é compartilhada por TODAS as ações, de qualquer
  // jogador (controle de concorrência otimista real, ver `expectedRevision`). Disparar as
  // distribuições de 4-8 jogadores de fato em paralelo faz cada clique correr contra os cliques
  // dos outros pela mesma revisão, e o servidor rejeita legitimamente quem perder a corrida —
  // exatamente o comportamento que "dois comandos concorrentes não causam tropas negativas"
  // deveria produzir, mas aqui atrapalha só a MONTAGEM do cenário. Por isso a distribuição roda
  // em sequência (um jogador de cada vez); a concorrência real entre jogadores é verificada à
  // parte, com um par de comandos disparados de propósito ao mesmo tempo.
  for (let i = 0; i < rig.pages.length; i++) {
    const playerId = initial.players.find((p) => p.nickname === nicknames[i])!.playerId;
    await spreadReserveAndConfirm(rig.pages[i]!, matchId, playerId, assets);
  }

  const afterDist = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT", 20_000);
  expect(afterDist.turnOrder).toEqual(initial.turnOrder);

  for (let turn = 0; turn < nicknames.length; turn++) {
    const state = (await fetchMatchState(host, matchId)).body.match;
    expect(state.phase).toBe("TURN_REINFORCEMENT");
    const activeId = state.activePlayerId!;
    expect(activeId).toBe(state.turnOrder[turn]);
    const activePage = pageByPlayerId.get(activeId)!;
    await dismissNoticeIfPresent(activePage);
    await activePage.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });

    const owned = state.territories.filter((t) => t.ownerId === activeId).map((t) => t.territoryId);
    await confirmReinforcementViaUi(activePage, matchId, assets, pickSafeOriginCandidate(owned));
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);

    await activePage.getByRole("button", { name: "Recuar", exact: true }).click({ timeout: 10_000 });
    const afterAttackSkip = await waitForMatchCondition(
      activePage,
      matchId,
      (m) => m.phase !== "TURN_ATTACK" || m.activePlayerId !== activeId,
      15_000,
    );
    if (afterAttackSkip.phase === "TURN_REDEPLOYMENT" && afterAttackSkip.activePlayerId === activeId) {
      await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.activePlayerId !== activeId, 15_000);
    }
  }

  const final = (await fetchMatchState(host, matchId)).body.match;
  expect(final.phase).toBe("TURN_REINFORCEMENT");
  expect(final.activePlayerId).toBe(initial.turnOrder[0]);
  expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
}

test.describe("Fase 5 — escala de jogadores", () => {
  test("partida real com 4 jogadores completa uma rodada de turnos", async ({ browser }) => {
    test.setTimeout(150_000);
    const nicknames = ["Jogador Um", "Jogador Dois", "Jogador Três", "Jogador Quatro"];
    const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
    try {
      await playOneFullRound(rig, nicknames);
    } finally {
      await closeRig(rig);
    }
  });

  test("partida real com 8 jogadores completa uma rodada de turnos", async ({ browser }) => {
    test.setTimeout(280_000);
    const nicknames = ["Jogador 1", "Jogador 2", "Jogador 3", "Jogador 4", "Jogador 5", "Jogador 6", "Jogador 7", "Jogador 8"];
    const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
    try {
      await playOneFullRound(rig, nicknames);
    } finally {
      await closeRig(rig);
    }
  });
});
