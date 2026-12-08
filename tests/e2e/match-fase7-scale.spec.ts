import { test, expect, type Page } from "@playwright/test";
import {
  createReadyMatch,
  closeRig,
  spreadReserveAndConfirm,
  dismissNoticeIfPresent,
  confirmReinforcementViaUi,
  fetchMatchState,
  giveAllTerritoriesTo,
  forcePlayerObjective,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  loadMapAssets,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 7, Bloco 7.4 — objetivos secretos e vitória em escala (4 e 8 jogadores). Não repete toda
 * a categoria de vitória (já exaustivamente coberta com 2/3 jogadores em
 * `match-fase7-victory-categories.spec.ts`) — o que este teste prova especificamente é que o
 * SORTEIO de objetivos e a DECLARAÇÃO de vitória continuam corretos quando o número de
 * participantes cresce: cada jogador recebe exatamente um objetivo elegível válido, M09 (quando
 * sorteado) sempre aponta outro participante real, e o fim de turno do dono ainda dispara a
 * vitória por objetivo corretamente com mais gente na mesa.
 */

const assets = loadMapAssets();

async function playUntilObjectiveVictory(rig: Rig, nicknames: string[]) {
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

  // Seção 15: cada jogador recebe exatamente um objetivo elegível (nunca M12-M15), e M09 (quando
  // sorteado) sempre aponta outro participante REAL da própria partida. Lido da perspectiva de
  // CADA jogador autenticado como ele mesmo — pela mesma rota HTTP corrigida no Bloco 7.4
  // (ver docs/DECISIONS.md), o objetivo de outro jogador vem `null` para qualquer um que não
  // seja o próprio dono, então cada leitura precisa vir da PRÓPRIA página daquele jogador.
  for (let i = 0; i < rig.pages.length; i++) {
    const playerId = initial.players.find((p) => p.nickname === nicknames[i])!.playerId;
    const selfView = (await fetchMatchState(rig.pages[i]!, matchId)).body.match;
    const self = selfView.players.find((p) => p.playerId === playerId)!;
    expect(self.objective).not.toBeNull();
    expect(["M12", "M13", "M14", "M15"]).not.toContain(self.objective!.objectiveId);
    if (self.objective!.objectiveId === "M09") {
      expect(self.objective!.targetPlayerId).not.toBeNull();
      expect(self.objective!.targetPlayerId).not.toBe(playerId);
      expect(initial.players.map((p) => p.playerId)).toContain(self.objective!.targetPlayerId);
    } else {
      expect(self.objective!.targetPlayerId).toBeNull();
    }
    // Reafirma, pela MESMA leitura, que ninguém mais vê o objetivo deste jogador.
    for (const other of selfView.players) {
      if (other.playerId !== playerId) expect(other.objective).toBeNull();
    }
  }

  for (let i = 0; i < rig.pages.length; i++) {
    const playerId = initial.players.find((p) => p.nickname === nicknames[i])!.playerId;
    await spreadReserveAndConfirm(rig.pages[i]!, matchId, playerId, assets);
  }
  const afterDist = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT", 30_000);
  const activeId = afterDist.activePlayerId!;
  const activePage = pageByPlayerId.get(activeId)!;

  // Dá o controle de quase todo o mapa ao jogador ativo e força o próprio modelo (M07, contagem
  // pura) — mesmo atalho de preparação de cenário já usado nos demais specs desta fase. O que
  // importa aqui é que o MECANISMO de verificação/declaração funcione igual com mais jogadores
  // na mesa, não repetir a prova de cada categoria.
  const othersOwned = afterDist.territories.filter((t) => t.ownerId !== activeId).map((t) => t.territoryId);
  await giveAllTerritoriesTo(matchId, activeId, othersOwned.slice(0, nicknames.length - 1));
  await forcePlayerObjective(matchId, activeId, {
    objectiveId: "M07",
    targetPlayerId: null,
    individualTarget: 38,
    completed: false,
    requirements: [],
  });
  await activePage.reload();
  await dismissNoticeIfPresent(activePage);

  await confirmReinforcementViaUi(activePage, matchId, assets);
  await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
  await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
  await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT", 15_000);
  await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

  const final = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 15_000);
  expect(final.winnerId).toBe(activeId);
  expect(final.victoryReason).toBe("OBJECTIVE");
  expect(final.winningObjectiveId).toBe("M07");

  // Todos os outros jogadores (inclusive os que nunca interagiram além da distribuição inicial)
  // também recebem a tela final, cada um na própria página/sessão.
  for (const [playerId, page] of pageByPlayerId) {
    if (playerId === activeId) continue;
    await expect(page.locator(".victory-card")).toBeVisible({ timeout: 15_000 });
  }

  expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
}

test.describe("Fase 7 — objetivos secretos e vitória em escala (4 e 8 jogadores)", () => {
  test("4 jogadores: cada um recebe objetivo válido; vitória por objetivo declarada corretamente", async ({ browser }) => {
    test.setTimeout(150_000);
    const nicknames = ["Jogador Um", "Jogador Dois", "Jogador Três", "Jogador Quatro"];
    const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
    try {
      await playUntilObjectiveVictory(rig, nicknames);
    } finally {
      await closeRig(rig);
    }
  });

  test("8 jogadores: cada um recebe objetivo válido; vitória por objetivo declarada corretamente", async ({ browser }) => {
    test.setTimeout(280_000);
    const nicknames = ["Jogador 1", "Jogador 2", "Jogador 3", "Jogador 4", "Jogador 5", "Jogador 6", "Jogador 7", "Jogador 8"];
    const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
    try {
      await playUntilObjectiveVictory(rig, nicknames);
    } finally {
      await closeRig(rig);
    }
  });
});
