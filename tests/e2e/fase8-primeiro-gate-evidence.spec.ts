import { test, expect, type Page } from "@playwright/test";
import {
  closeRig,
  confirmReinforcementViaUi,
  createReadyMatch,
  dismissNoticeIfPresent,
  fetchMatchState,
  forceTerritoryTroopCounts,
  loadMapAssets,
  readAttackResult,
  readMatchIdFromUrlOrStorage,
  screenshotWithRetry,
  selectTerritoryReliably,
  spreadReserveAndConfirm,
  waitForMatchCondition,
} from "./fase5-helpers.js";

/**
 * Fase 8 — adendo "estética de tabuleiro" (primeiro gate): fatia vertical do mapa com servidor
 * real, Postgres real e navegador real. Partida de 4 jogadores para o tabuleiro mostrar várias
 * cores; a contagem de tropas de alguns territórios é forçada (1, 2 e 3 dígitos) só para a
 * evidência de legibilidade. Ataque, seleção, zoom e pan são reais, pela interface.
 */

const DIR = "../../docs/design/reviews/fase-8-redesign-global/primeiro-gate";
const assets = loadMapAssets();
const LAPTOP = { width: 1366, height: 768 };
const WIDE = { width: 1920, height: 1080 };

async function shot(page: Page, name: string) {
  await page.waitForTimeout(300);
  await screenshotWithRetry(page, `${DIR}/${name}.png`);
}

test("primeiro gate: mapa, zoom e combate com a estética de tabuleiro", async ({ browser }) => {
  test.setTimeout(420_000);
  const nicknames = ["Comandante Reis", "General Rocha", "Almirante Costa", "Major Andrade"];
  const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
  try {
    for (const p of rig.pages) await p.setViewportSize(LAPTOP);
    const host = rig.pages[0]!;
    const matchId = await readMatchIdFromUrlOrStorage(host);
    const initial = (await fetchMatchState(host, matchId)).body.match;
    for (const [index, page] of rig.pages.entries()) {
      const playerId = initial.players.find((p) => p.nickname === nicknames[index])!.playerId;
      await spreadReserveAndConfirm(page, matchId, playerId, assets);
    }
    const state = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT", 30_000);
    const activeId = state.activePlayerId!;
    const activePage = rig.pages[nicknames.indexOf(state.players.find((p) => p.playerId === activeId)!.nickname)]!;

    // Origem do ataque: território do jogador ativo com vizinho inimigo; números de 1–3 dígitos.
    const owned = state.territories.filter((t) => t.ownerId === activeId);
    const origin = owned.find((t) => (assets.neighborsByCode.get(t.territoryId) ?? []).some((code) => state.territories.find((x) => x.territoryId === code)?.ownerId !== activeId))!;
    const enemy = state.territories.filter((t) => t.ownerId !== activeId);
    await forceTerritoryTroopCounts(matchId, { [origin.territoryId]: 14, [enemy[0]!.territoryId]: 128, [enemy[1]!.territoryId]: 37, [enemy[2]!.territoryId]: 9 });

    await activePage.reload();
    await activePage.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
    await dismissNoticeIfPresent(activePage);
    await dismissNoticeIfPresent(activePage);
    await expect(activePage.locator("[data-region-plate]")).not.toHaveCount(0);
    await shot(activePage, "mapa-nova-estetica-1366x768");
    await activePage.setViewportSize(WIDE);
    await shot(activePage, "mapa-nova-estetica-1920x1080");
    await activePage.setViewportSize(LAPTOP);

    // Zoom real (roda do mouse) sobre a Europa até o modo de rótulos automáticos.
    const box = (await activePage.locator(".world-map").boundingBox())!;
    await activePage.mouse.move(box.x + box.width * 0.53, box.y + box.height * 0.22);
    for (let i = 0; i < 4; i++) { await activePage.mouse.wheel(0, -320); await activePage.waitForTimeout(90); }
    await expect(activePage.locator(".territory-labels text.is-visible").first()).toBeVisible();
    await activePage.mouse.move(box.x + 4, box.y + box.height - 4);
    await shot(activePage, "mapa-zoom-nova-estetica");
    await activePage.getByRole("button", { name: "Ver mapa completo" }).click();

    // Ataque real: confirma reforço, seleciona origem e alvo, rola os dados.
    await confirmReinforcementViaUi(activePage, matchId, assets, origin.territoryId);
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");
    const attackState = (await fetchMatchState(activePage, matchId)).body.match;
    const neighbors = assets.neighborsByCode.get(origin.territoryId) ?? [];
    const target = attackState.territories.find((t) => neighbors.includes(t.territoryId) && t.ownerId !== activeId)!;
    await forceTerritoryTroopCounts(matchId, { [origin.territoryId]: 14, [target.territoryId]: 6 });
    await activePage.reload();
    await activePage.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
    await activePage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
    await dismissNoticeIfPresent(activePage);
    await selectTerritoryReliably(activePage, origin.territoryId, assets, "is-selected");
    await selectTerritoryReliably(activePage, target.territoryId, assets, "is-target");
    await expect(activePage.locator(".attack-link line").first()).toBeVisible();
    await expect(activePage.getByRole("button", { name: "Atacar", exact: true })).toBeEnabled();
    await activePage.waitForTimeout(400);
    await shot(activePage, "combate-selecao-nova-estetica");
    await activePage.getByRole("button", { name: "Atacar", exact: true }).click();
    await expect(activePage.locator(".attack-result-card").or(activePage.locator(".conquest-move")).first()).toBeVisible({ timeout: 10_000 });
    await readAttackResult(activePage);
    await activePage.waitForTimeout(500);
    await shot(activePage, "combate-nova-estetica");

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
  } finally {
    await closeRig(rig);
  }
});
