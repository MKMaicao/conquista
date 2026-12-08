import { test, expect, type Page } from "@playwright/test";
import {
  clickTerritoryPrecise,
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
  territoryButton,
  waitForMatchCondition,
} from "./fase5-helpers.js";

/**
 * Fase 8 — Iteração 8.1 (segunda passada de direção de arte): evidências da sala da partida com
 * servidor real, Postgres real e navegador real. Partida de 4 jogadores; a contagem de tropas de
 * alguns territórios é forçada (1, 2 e 3 dígitos; alvo com 1 tropa para garantir uma conquista)
 * só para as evidências. Seleção, ataque, conquista, remanejamento, zoom e registro são reais,
 * pela interface.
 */

const DIR = "../../docs/design/reviews/fase-8-redesign-global/iteracao-8-1";
const assets = loadMapAssets();
const LAPTOP = { width: 1366, height: 768 };
const WIDE = { width: 1920, height: 1080 };

async function shot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) {
  await page.waitForTimeout(300);
  await screenshotWithRetry(page, `${DIR}/${name}.png`, clip ? { clip } : {});
}

async function mapBox(page: Page) {
  return (await page.locator(".world-map").boundingBox())!;
}

function clampClip(cx: number, cy: number, width: number, height: number, area: { x: number; y: number; width: number; height: number }) {
  const x = Math.min(Math.max(area.x, cx - width / 2), area.x + area.width - width);
  const y = Math.min(Math.max(area.y, cy - height / 2), area.y + area.height - height);
  return { x, y, width, height };
}

async function wheelZoom(page: Page, at: { x: number; y: number }, steps: number) {
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, -320); await page.waitForTimeout(90); }
}

test("iteração 8.1: HUD de comando, tabuleiro e combate refinados", async ({ browser }) => {
  test.setTimeout(480_000);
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
    const activeIndex = nicknames.indexOf(state.players.find((p) => p.playerId === activeId)!.nickname);
    const activePage = rig.pages[activeIndex]!;
    const waitingPage = rig.pages[(activeIndex + 1) % rig.pages.length]!;

    // Origem do ataque: território do jogador ativo com vizinho inimigo; números de 1–3 dígitos.
    const owned = state.territories.filter((t) => t.ownerId === activeId);
    const origin = owned.find((t) => (assets.neighborsByCode.get(t.territoryId) ?? []).some((code) => state.territories.find((x) => x.territoryId === code)?.ownerId !== activeId))!;
    const enemy = state.territories.filter((t) => t.ownerId !== activeId);
    await forceTerritoryTroopCounts(matchId, { [origin.territoryId]: 14, [enemy[0]!.territoryId]: 128, [enemy[1]!.territoryId]: 37, [enemy[2]!.territoryId]: 9 });

    // HUD de comando, trilha, legendas e oceano (reforço, zoom mínimo).
    await activePage.reload();
    await activePage.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
    await dismissNoticeIfPresent(activePage);
    await dismissNoticeIfPresent(activePage);
    await expect(activePage.locator(".map-brief")).toBeVisible();
    await expect(activePage.locator("[data-region-plate]")).not.toHaveCount(0);
    await shot(activePage, "hud-comando-refinado-1366x768");
    const footer = (await activePage.locator(".match-action-bar").boundingBox())!;
    await shot(activePage, "trilha-turno-refinada", { x: 0, y: footer.y - 8, width: LAPTOP.width, height: footer.height + 8 });
    let box = await mapBox(activePage);
    await shot(activePage, "oceano-cartografico", { x: box.x + box.width * 0.52, y: box.y + box.height * 0.5, width: box.width * 0.48, height: box.height * 0.5 });
    const plate = (await activePage.locator('[data-region-plate="north_africa"]').boundingBox())!;
    await shot(activePage, "bonus-continentes-integrados", { x: Math.max(0, plate.x - 150), y: Math.max(box.y, plate.y - 120), width: 520, height: 260 });
    await activePage.setViewportSize(WIDE);
    await shot(activePage, "hud-comando-refinado-1920x1080");
    await activePage.setViewportSize(LAPTOP);

    // Registro aberto.
    await activePage.locator(".match-log > button").click();
    await expect(activePage.locator(".match-log.is-open")).toBeVisible();
    await shot(activePage, "estado-registro-aberto");
    await activePage.locator(".match-log > button").click();

    // Fora do turno: outro jogador vê a mesma partida.
    await waitingPage.reload();
    await waitingPage.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
    await dismissNoticeIfPresent(waitingPage);
    await expect(waitingPage.locator(".map-brief.is-waiting")).toBeVisible();
    await shot(waitingPage, "estado-fora-do-turno");

    // Zoom real (roda do mouse) sobre a Europa: nomes automáticos; depois zoom máximo.
    box = await mapBox(activePage);
    await wheelZoom(activePage, { x: box.x + box.width * 0.53, y: box.y + box.height * 0.22 }, 4);
    await expect(activePage.locator(".territory-labels text.is-visible").first()).toBeVisible();
    await activePage.mouse.move(box.x + 4, box.y + box.height - 4);
    await shot(activePage, "zoom-territorios-refinado");
    await wheelZoom(activePage, { x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 }, 10);
    await activePage.mouse.move(box.x + 4, box.y + box.height - 4);
    await shot(activePage, "zoom-maximo");
    await activePage.getByRole("button", { name: "Ver mapa completo" }).click();
    await activePage.waitForTimeout(450);
    await shot(activePage, "zoom-minimo");

    // Marcadores: número direto com 1, 2 e 3 dígitos (zoom sobre o território de 128 tropas).
    const bigMarker = activePage.locator(`[data-troop-marker="${enemy[0]!.territoryId}"]`);
    let marker = (await bigMarker.boundingBox())!;
    await wheelZoom(activePage, { x: marker.x + marker.width / 2, y: marker.y + marker.height / 2 }, 3);
    await activePage.mouse.move(box.x + 4, box.y + box.height - 4);
    await activePage.waitForTimeout(250);
    marker = (await bigMarker.boundingBox())!;
    await shot(activePage, "detalhe-marcadores-numeros", clampClip(marker.x + marker.width / 2, marker.y + marker.height / 2, 600, 340, box));
    await activePage.getByRole("button", { name: "Ver mapa completo" }).click();
    await activePage.waitForTimeout(450);

    // Ataque real: confirma reforço, seleciona origem e alvo.
    await confirmReinforcementViaUi(activePage, matchId, assets, origin.territoryId);
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");
    const attackState = (await fetchMatchState(activePage, matchId)).body.match;
    const neighbors = assets.neighborsByCode.get(origin.territoryId) ?? [];
    const target = attackState.territories.find((t) => neighbors.includes(t.territoryId) && t.ownerId !== activeId)!;
    await forceTerritoryTroopCounts(matchId, { [origin.territoryId]: 30, [target.territoryId]: 6 });
    await activePage.reload();
    await activePage.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
    await activePage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
    await dismissNoticeIfPresent(activePage);
    await selectTerritoryReliably(activePage, origin.territoryId, assets, "is-selected");
    await selectTerritoryReliably(activePage, target.territoryId, assets, "is-target");
    await expect(activePage.locator(".attack-link line").first()).toBeVisible();
    await expect(activePage.getByRole("button", { name: "Atacar", exact: true })).toBeEnabled();
    await activePage.waitForTimeout(450);
    await shot(activePage, "selecao-ataque-refinada");
    box = await mapBox(activePage);
    await shot(activePage, "detalhe-marcadores-ficha", { x: box.x + box.width * 0.25, y: box.y + box.height * 0.12, width: box.width * 0.5, height: box.height * 0.62 });

    await activePage.getByRole("button", { name: "Atacar", exact: true }).click();
    await expect(activePage.locator(".attack-result-card").or(activePage.locator(".conquest-move")).first()).toBeVisible({ timeout: 10_000 });
    const first = await readAttackResult(activePage);
    await activePage.waitForTimeout(500);
    if (!first.conquered) await shot(activePage, "resultado-combate-refinado");

    // Conquista: alvo com 1 tropa; repete o ataque real até conquistar (3 dados contra 1).
    let conquered = first.conquered;
    for (let attempt = 0; !conquered && attempt < 8; attempt++) {
      await forceTerritoryTroopCounts(matchId, { [origin.territoryId]: 30, [target.territoryId]: 1 });
      await activePage.reload();
      await activePage.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
      await activePage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
      await dismissNoticeIfPresent(activePage);
      await selectTerritoryReliably(activePage, origin.territoryId, assets, "is-selected");
      await selectTerritoryReliably(activePage, target.territoryId, assets, "is-target");
      await activePage.getByRole("button", { name: "Atacar", exact: true }).click();
      await expect(activePage.locator(".attack-result-card").or(activePage.locator(".conquest-move")).first()).toBeVisible({ timeout: 10_000 });
      conquered = await activePage.locator(".conquest-move").isVisible().catch(() => false);
    }
    expect(conquered, "a conquista com 3 dados contra 1 deveria acontecer em até 8 rolagens").toBe(true);
    await activePage.waitForTimeout(500);
    await shot(activePage, "estado-conquista");
    await activePage.locator(".conquest-move").getByRole("button", { name: "Confirmar" }).click();
    await expect(activePage.locator(".conquest-move")).toBeHidden({ timeout: 10_000 });

    // Remanejamento: encerra o ataque e move tropas para o território conquistado.
    await activePage.getByRole("button", { name: "Recuar", exact: true }).click();
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT");
    await activePage.getByRole("heading", { name: "Remanejamento" }).waitFor({ timeout: 10_000 });
    await dismissNoticeIfPresent(activePage);
    await selectTerritoryReliably(activePage, origin.territoryId, assets, "is-selected");
    // No remanejamento o destino recebe `is-redeploy-target` (não `is-target`): clique preciso.
    await clickTerritoryPrecise(activePage, target.territoryId, assets);
    await expect(territoryButton(activePage, target.territoryId, assets)).toHaveClass(/is-redeploy-target/, { timeout: 5_000 });
    await expect(activePage.locator(".attack-link.is-redeploy line").first()).toBeVisible();
    await activePage.waitForTimeout(450);
    await shot(activePage, "estado-remanejamento");

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
  } finally {
    await closeRig(rig);
  }
});
