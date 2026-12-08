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
  setStepperValue,
  spreadReserveAndConfirm,
  waitForMatchCondition,
} from "./fase5-helpers.js";

/**
 * Fase 8 — Iteração 8.2 (doca de combate): UM confronto completo com servidor real, Postgres
 * real e navegador real — seleção → ataque → baixas → atacar novamente → conquista → avanço.
 * O cenário de tropas é ajustado só no começo (origem forte, alvo com 4) para a conquista vir
 * de ataques repetidos de verdade, sempre pelo mesmo botão e sem mover o mouse.
 */

const DIR = "../../docs/design/reviews/fase-8-redesign-global/iteracao-8-2-combate";
const assets = loadMapAssets();
const LAPTOP = { width: 1366, height: 768 };
const WIDE = { width: 1920, height: 1080 };

async function shot(page: Page, name: string) {
  await page.waitForTimeout(350);
  await screenshotWithRetry(page, `${DIR}/${name}.png`);
}

async function wide(page: Page, name: string) {
  await page.setViewportSize(WIDE);
  await shot(page, name);
  await page.setViewportSize(LAPTOP);
  await page.waitForTimeout(200);
}

test("iteração 8.2: um confronto completo na doca de combate", async ({ browser }) => {
  test.setTimeout(300_000);
  const nicknames = ["Comandante Reis", "General Rocha"];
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
    const page = rig.pages[nicknames.indexOf(state.players.find((p) => p.playerId === activeId)!.nickname)]!;
    const owned = state.territories.filter((t) => t.ownerId === activeId);
    const origin = owned.find((t) => (assets.neighborsByCode.get(t.territoryId) ?? []).some((code) => state.territories.find((x) => x.territoryId === code)?.ownerId !== activeId))!;
    await confirmReinforcementViaUi(page, matchId, assets, origin.territoryId);
    await waitForMatchCondition(page, matchId, (m) => m.phase === "TURN_ATTACK");
    const attackState = (await fetchMatchState(page, matchId)).body.match;
    const target = attackState.territories.find((t) => (assets.neighborsByCode.get(origin.territoryId) ?? []).includes(t.territoryId) && t.ownerId !== activeId)!;
    const originName = assets.nameByCode.get(origin.territoryId)!;
    const targetName = assets.nameByCode.get(target.territoryId)!;
    await forceTerritoryTroopCounts(matchId, { [origin.territoryId]: 24, [target.territoryId]: 4 });
    await page.reload();
    await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
    await page.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
    await dismissNoticeIfPresent(page);

    // 1) Seleção: origem escolhida, a dica usa o nome real.
    await selectTerritoryReliably(page, origin.territoryId, assets, "is-selected");
    await expect(page.locator(".map-brief")).toContainText(`Escolha um território inimigo vizinho de ${originName}.`);
    await shot(page, "01-selecao-origem");

    // 2) Alvo escolhido: a dica some; a ordem curta fica só na doca.
    await selectTerritoryReliably(page, target.territoryId, assets, "is-target");
    const dock = page.locator(".combat-dock");
    await expect(dock).toContainText(originName);
    await expect(dock).toContainText(targetName);
    await expect(page.locator(".map-brief")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Recuar", exact: true })).toHaveCount(1);
    await shot(page, "02-ordem-atacar");
    await wide(page, "02-ordem-atacar-1920x1080");

    // 3) Ataque: um clique confirma uma rodada. Baixas com os nomes do mapa.
    const attackButton = page.getByRole("button", { name: "Atacar", exact: true });
    const attackBox = (await attackButton.boundingBox())!;
    const center = { x: attackBox.x + attackBox.width / 2, y: attackBox.y + attackBox.height / 2 };
    await page.mouse.click(center.x, center.y);
    let result = await readAttackResult(page);
    await expect(page.locator('.attack-result-card__loss[data-side="attacker"]')).toContainText(originName);
    await expect(page.locator('.attack-result-card__loss[data-side="defender"]')).toContainText(targetName);
    await expect(page.locator(".dice-popover")).toHaveCount(0);
    if (!result.conquered) {
      await shot(page, "03-baixas");
      await wide(page, "03-baixas-1920x1080");
      // 4) "Atacar novamente" no MESMO lugar de "Atacar": clica sem mover o mouse.
      const againBox = (await page.getByRole("button", { name: "Atacar novamente" }).boundingBox())!;
      expect(Math.abs(againBox.x - attackBox.x)).toBeLessThan(1);
      expect(Math.abs(againBox.y - attackBox.y)).toBeLessThan(1);
      expect(Math.abs(againBox.width - attackBox.width)).toBeLessThan(1);
    }

    // Repete o ataque real, sempre no mesmo ponto da tela, até conquistar.
    let repeats = 0;
    while (!result.conquered && repeats < 12) {
      await expect(page.getByRole("button", { name: "Atacar novamente" })).toBeVisible();
      await page.mouse.click(center.x, center.y);
      repeats++;
      result = await readAttackResult(page);
      if (repeats === 1 && !result.conquered) await shot(page, "04-atacar-novamente");
    }
    expect(result.conquered, "origem com 24 contra 4 deveria conquistar em até 12 rodadas").toBe(true);

    // 5) Ocupar: a mesma doca pergunta quantas tropas avançam. Sem resultado anterior nem Recuar.
    const conquest = page.locator(".conquest-move");
    await expect(conquest).toContainText("Quantas tropas vão avançar?");
    await expect(conquest).toContainText(`${targetName} conquistada.`);
    await expect(conquest).toContainText(`Ficam em ${originName}`);
    await expect(conquest.getByRole("button", { name: /^Máximo: 4$/ })).toBeVisible();
    await expect(page.locator(".attack-result-card")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Recuar", exact: true })).toHaveCount(0);
    const confirmBox = (await conquest.getByRole("button", { name: "Confirmar avanço" }).boundingBox())!;
    expect(Math.abs(confirmBox.x + confirmBox.width - (attackBox.x + attackBox.width))).toBeLessThan(1);
    await shot(page, "05-conquista");
    await wide(page, "05-conquista-1920x1080");
    await setStepperValue(conquest.locator(".troop-stepper"), 3);
    await expect(conquest.locator(".troop-stepper__value output")).toHaveText("3");
    await shot(page, "06-avanco-escolha");

    // 6) Avanço confirmado: a doca sai e o mapa mostra a nova ocupação.
    const before = (await fetchMatchState(page, matchId)).body.match;
    const originBefore = before.territories.find((t) => t.territoryId === origin.territoryId)!.troopCount;
    await conquest.getByRole("button", { name: "Confirmar avanço" }).click();
    await expect(conquest).toBeHidden({ timeout: 10_000 });
    const after = await waitForMatchCondition(page, matchId, (m) => !m.pendingConquest);
    expect(after.territories.find((t) => t.territoryId === target.territoryId)!.troopCount).toBe(3);
    expect(after.territories.find((t) => t.territoryId === origin.territoryId)!.troopCount).toBe(originBefore - 3);
    await page.waitForTimeout(900);
    await shot(page, "07-avanco-confirmado");

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
  } finally {
    await closeRig(rig);
  }
});
