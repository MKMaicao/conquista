import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  closeRig,
  confirmReinforcementViaUi,
  createReadyMatch,
  createRoom,
  dismissNoticeIfPresent,
  distributeReserveAndConfirm,
  distributeReserveOntoTerritory,
  fetchMatchState,
  forcePlayerHand,
  forcePlayerObjective,
  forceTerritoryTroopCounts,
  giveAllTerritoriesTo,
  joinByCode,
  loadMapAssets,
  pickSafeOriginCandidate,
  readAttackResult,
  readMatchIdFromUrlOrStorage,
  screenshotWithRetry,
  selectTerritoryReliably,
  setIdentity,
  setStepperToMax,
  setUpPlayers,
  waitForMatchCondition,
} from "./fase5-helpers.js";

/**
 * Fase 8 — redesign visual global: evidências reais (servidor real, Postgres real, navegador
 * Playwright real) de TODAS as telas principais. O mesmo roteiro roda duas vezes — uma antes do
 * redesign (`FASE8_SHOT_SET=antes`) e outra depois (padrão) — para gerar as comparações
 * antes/depois exigidas pelo gate. Nenhuma regra é simulada: o cenário usa os mesmos atalhos de
 * PREPARAÇÃO das Fases 5–7 (tropas/mão/objetivo forçados no Postgres) e toda AÇÃO que importa
 * (ataque, conquista, fim de turno, vitória) é real, pela interface.
 */

const SHOT_SET = process.env.FASE8_SHOT_SET === "antes" ? "antes" : "depois";
const BASE_DIR = "../../docs/design/reviews/fase-8-redesign-global";
const DIR = SHOT_SET === "antes" ? `${BASE_DIR}/antes` : `${BASE_DIR}/depois`;
const assets = loadMapAssets();
const WIDE = { width: 1920, height: 1080 };
const LAPTOP = { width: 1366, height: 768 };

async function shot(page: Page, name: string) {
  await page.waitForTimeout(250);
  await screenshotWithRetry(page, `${DIR}/${name}.png`);
}

test.describe.configure({ mode: "serial" });

test.describe("Fase 8 — evidências do redesign global", () => {
  test("entrada, criar/entrar e seletor de mapa", async ({ browser }) => {
    const context = await browser.newContext({ viewport: LAPTOP });
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("textbox", { name: "Apelido" }).waitFor();
    await shot(page, "entrada-1366x768");
    await page.getByRole("textbox", { name: "Apelido" }).fill("Comandante Reis");
    await page.setViewportSize(WIDE);
    await shot(page, "entrada-1920x1080");
    await page.setViewportSize(LAPTOP);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("heading", { name: "Prepare sua próxima campanha." }).waitFor();
    await shot(page, "sala-1366x768");
    await page.getByRole("textbox", { name: "Código da sala" }).fill("ZZ");
    await page.getByRole("button", { name: "Entrar com código" }).click();
    await expect(page.locator("#room-error")).toBeVisible();
    await shot(page, "sala-erro-codigo");
    await page.getByRole("button", { name: "Criar sala" }).click();
    await page.getByRole("heading", { name: "SELECIONE O MAPA" }).waitFor();
    await shot(page, "seletor-mapa-vazio-1366x768");
    await page.getByRole("button", { name: /Clássico/ }).click();
    await shot(page, "seletor-mapa-1366x768");
    await page.setViewportSize(WIDE);
    await shot(page, "seletor-mapa-1920x1080");
    await context.close();
  });

  test("lobby com 8 jogadores e espectador", async ({ browser }) => {
    test.setTimeout(420_000);
    const nicknames = ["Comandante Reis", "General Rocha", "Almirante Costa", "Major Andrade", "Coronel Nunes", "Capitã Duarte", "Tenente Lima", "Sargento Prado", "Cadete Souza"];
    const rig = await setUpPlayers(browser, nicknames);
    try {
      const host = rig.pages[0]!;
      await host.setViewportSize(LAPTOP);
      await setIdentity(host, nicknames[0]!);
      const code = await createRoom(host);
      await shot(host, "lobby-1-jogador-1366x768");
      for (let i = 1; i < 8; i++) {
        await setIdentity(rig.pages[i]!, nicknames[i]!);
        await joinByCode(rig.pages[i]!, code);
      }
      // O nono convidado entra como espectador pela API (contrato `asSpectator`) — a interface
      // ainda não oferece esse caminho (lacuna registrada em docs/DECISIONS.md, Fase 8).
      const overflow = rig.pages[8]!;
      await overflow.goto("/");
      const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
      await overflow.evaluate(async ({ base, nickname, roomCode }) => {
        await fetch(`${base}/v1/guest-session`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nickname, avatarId: "avatar-02" }) });
        await fetch(`${base}/v1/rooms/${roomCode}/join`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ asSpectator: true }) });
      }, { base: apiBase, nickname: nicknames[8]!, roomCode: code });
      await rig.pages[1]!.reload();
      await rig.pages[1]!.getByRole("heading", { name: "Sala de operações" }).waitFor();
      for (const i of [1, 2, 4, 5]) await rig.pages[i]!.getByRole("button", { name: `Marcar como pronto: ${nicknames[i]}` }).click();
      await expect(host.getByRole("heading", { name: /Espectadores/ })).toContainText("1", { timeout: 15_000 });
      await host.waitForTimeout(800);
      await shot(host, "lobby-8-jogadores-1366x768");
      await host.setViewportSize(WIDE);
      await shot(host, "lobby-8-jogadores-1920x1080");
      await host.setViewportSize({ width: 1536, height: 864 });
      await shot(host, "lobby-8-jogadores-1536x864");
    } finally {
      await closeRig(rig);
    }
  });

  test("partida: distribuição, reforço, cartas, objetivo, jogadores, ataque, combate, conquista e vitória", async ({ browser }) => {
    test.setTimeout(300_000);
    const scenario = await setUpMatch(browser);
    const { rig, matchId, activePage: page, activeId, otherPlayerId } = scenario;
    try {
      // ── Reforço ──
      await dismissNoticeIfPresent(page);
      await shot(page, "partida-reforco-resumo");
      await dismissNoticeIfPresent(page);
      const state = (await fetchMatchState(page, matchId)).body.match;
      const originId = state.territories.filter((t) => t.ownerId === activeId).sort((a, b) => b.troopCount - a.troopCount)[0]!.territoryId;
      await selectTerritoryReliably(page, originId, assets, "is-selected");
      await shot(page, "partida-reforco");
      await page.setViewportSize(WIDE);
      await shot(page, "partida-1920x1080");
      await page.setViewportSize({ width: 1536, height: 864 });
      await shot(page, "partida-1536x864");
      await page.setViewportSize(LAPTOP);

      // ── Cartas (mão forçada: conjunto válido disponível) ──
      await forcePlayerHand(matchId, activeId, [
        { id: "f8-a", symbol: "INFANTRY" },
        { id: "f8-b", symbol: "CAVALRY" },
        { id: "f8-c", symbol: "ARTILLERY" },
        { id: "f8-d", symbol: "INFANTRY" },
      ]);
      await page.reload();
      await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
      await dismissNoticeIfPresent(page);
      await page.getByRole("button", { name: /^Cartas/ }).click();
      await expect(page.getByRole("heading", { name: "Cartas" })).toBeVisible();
      const hand = page.getByRole("region", { name: "Sua mão de cartas" });
      await hand.getByRole("button", { name: /^Infantaria/ }).first().click();
      await hand.getByRole("button", { name: /^Cavalaria/ }).click();
      await hand.getByRole("button", { name: /^Artilharia/ }).click();
      await shot(page, "painel-cartas");
      await page.getByRole("button", { name: "Fechar modal" }).click();

      // ── Objetivo secreto ──
      await forcePlayerObjective(matchId, activeId, {
        objectiveId: "M07",
        targetPlayerId: null,
        individualTarget: 38,
        completed: false,
        requirements: [{ label: "Territórios controlados", current: 25, target: 38, met: false }],
      });
      await page.reload();
      await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
      await dismissNoticeIfPresent(page);
      await page.getByRole("button", { name: /^Objetivo/ }).click();
      await expect(page.getByRole("button", { name: "Revelar objetivo" })).toBeVisible();
      await shot(page, "objetivo-aviso");
      await page.getByRole("button", { name: "Revelar objetivo" }).click();
      await expect(page.getByText("25/38")).toBeVisible();
      await shot(page, "objetivo-secreto");
      await page.getByRole("button", { name: "Fechar modal" }).click();

      // ── Jogadores ──
      await page.getByRole("button", { name: /^Jogadores/ }).click();
      await expect(page.getByRole("heading", { name: "Jogadores" })).toBeVisible();
      await shot(page, "jogadores");
      await page.getByRole("button", { name: "Fechar modal" }).click();

      // ── Ataque ──
      await confirmReinforcementViaUi(page, matchId, assets, originId);
      await waitForMatchCondition(page, matchId, (m) => m.phase === "TURN_ATTACK");
      const attackState = (await fetchMatchState(page, matchId)).body.match;
      const neighbors = assets.neighborsByCode.get(originId) ?? [];
      const targetId = attackState.territories.find((t) => neighbors.includes(t.territoryId) && t.ownerId === otherPlayerId)!.territoryId;
      await forceTerritoryTroopCounts(matchId, { [originId]: 12, [targetId]: 4 });
      await reselect(page, originId, targetId);
      await shot(page, "partida-ataque");
      await page.getByRole("button", { name: "Atacar", exact: true }).click();
      await expect(page.locator(".attack-result-card").or(page.locator(".conquest-move"))).toBeVisible({ timeout: 10_000 });
      let result = await readAttackResult(page);
      if (!result.conquered) {
        await shot(page, "combate-compacto");
        await page.getByRole("button", { name: /Ver dados/i }).click();
        await expect(page.locator(".dice-popover")).toBeVisible();
        await shot(page, "combate-ver-dados");
        await page.getByRole("button", { name: /dados do ataque/i }).click();
      }

      // ── Conquista garantida ──
      for (let attempt = 0; attempt < 15 && !result.conquered; attempt++) {
        await forceTerritoryTroopCounts(matchId, { [originId]: 12, [targetId]: 1 });
        await reselect(page, originId, targetId);
        await page.getByRole("button", { name: "Atacar", exact: true }).click();
        await expect(page.locator(".attack-result-card").or(page.locator(".conquest-move"))).toBeVisible({ timeout: 10_000 });
        result = await readAttackResult(page);
      }
      expect(result.conquered).toBe(true);
      await expect(page.locator(".conquest-move")).toBeVisible();
      await expect(page.locator(".attack-result-card")).not.toBeVisible();
      await setStepperToMax(page.locator(".conquest-move .troop-stepper"));
      await shot(page, "territorio-conquistado");
      await page.getByRole("button", { name: "Confirmar" }).click();
      await waitForMatchCondition(page, matchId, (m) => m.pendingConquest === null, 10_000);
      await shot(page, "pos-conquista");

      // ── Remanejamento ──
      await page.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click();
      await waitForMatchCondition(page, matchId, (m) => m.phase === "TURN_REDEPLOYMENT");
      await page.waitForTimeout(400);
      await shot(page, "partida-remanejamento");

      // ── Vitória (objetivo cumprido; declarada pelo fim de turno real) ──
      await forcePlayerObjective(matchId, activeId, {
        objectiveId: "M07",
        targetPlayerId: null,
        individualTarget: 38,
        completed: true,
        requirements: [{ label: "Territórios controlados", current: 40, target: 38, met: true }],
      });
      const finalState = (await fetchMatchState(page, matchId)).body.match;
      const keep = finalState.territories.filter((t) => t.ownerId === otherPlayerId).map((t) => t.territoryId).slice(0, 3);
      await giveAllTerritoriesTo(matchId, activeId, keep);
      await page.reload();
      await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
      await page.getByRole("button", { name: "Pular remanejamento" }).click();
      await expect(page.locator(".victory-card")).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(700);
      await shot(page, "tela-vitoria");
      await page.setViewportSize(WIDE);
      await shot(page, "tela-vitoria-1920x1080");
      await expect(scenario.otherPage.locator(".victory-card")).toBeVisible({ timeout: 15_000 });
      await shot(scenario.otherPage, "tela-derrota");

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});

async function setUpMatch(browser: Browser) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const rig = await createReadyMatch(browser, ["Jogador Um", "Jogador Dois"], { maxTurnDuration: true });
    const [host, guest] = rig.pages as [Page, Page];
    for (const p of rig.pages) await p.setViewportSize(LAPTOP);
    await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
    const matchId = await readMatchIdFromUrlOrStorage(host);
    const initial = (await fetchMatchState(host, matchId)).body.match;
    const hostId = initial.players.find((p) => p.nickname === "Jogador Um")!.playerId;
    const guestId = initial.players.find((p) => p.nickname === "Jogador Dois")!.playerId;
    const firstId = initial.turnOrder[0]!;
    const firstPage = firstId === hostId ? host : guest;
    const secondPage = firstId === hostId ? guest : host;
    await shot(firstPage, "partida-distribuicao");
    const origin = pickSafeOriginCandidate(initial.territories.filter((t) => t.ownerId === firstId).map((t) => t.territoryId));
    await distributeReserveOntoTerritory(firstPage, origin, assets);
    await distributeReserveAndConfirm(secondPage);
    const state = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
    const activeId = state.activePlayerId!;
    const otherPlayerId = activeId === hostId ? guestId : hostId;
    const activePage = activeId === hostId ? host : guest;
    const otherPage = activeId === hostId ? guest : host;
    const strongest = state.territories.filter((t) => t.ownerId === activeId).sort((a, b) => b.troopCount - a.troopCount)[0]!.territoryId;
    const hasEnemyNeighbor = (assets.neighborsByCode.get(strongest) ?? []).some((code) => state.territories.find((t) => t.territoryId === code)?.ownerId === otherPlayerId);
    if (hasEnemyNeighbor) {
      await shot(otherPage, "partida-aguardando-vez");
      return { rig, matchId, activePage, otherPage, activeId, otherPlayerId };
    }
    await closeRig(rig);
  }
  throw new Error("Não foi possível montar o cenário com vizinho inimigo.");
}

async function reselect(page: Page, originId: string, targetId: string) {
  await page.reload();
  await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
  await page.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
  await dismissNoticeIfPresent(page);
  await selectTerritoryReliably(page, originId, assets, "is-selected");
  await expect(page.getByRole("button", { name: new RegExp(`^${assets.nameByCode.get(targetId)}: `) })).toHaveClass(/is-valid-target/, { timeout: 10_000 });
  await selectTerritoryReliably(page, targetId, assets, "is-target");
}
