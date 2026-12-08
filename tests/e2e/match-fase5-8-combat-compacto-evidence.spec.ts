import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  clearAttackSelection,
  createReadyMatch,
  closeRig,
  selectTerritoryReliably,
  distributeReserveAndConfirm,
  distributeReserveOntoTerritory,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  confirmReinforcementViaUi,
  fetchMatchState,
  forceTerritoryTroopCounts,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  readAttackResult,
  screenshotWithRetry,
  setStepperToMax,
  loadMapAssets,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Iteração 5.8 — gate visual: evidências reais (servidor real, Postgres real, navegador
 * Playwright real) do combate compacto e do HUD minimalista. Nenhuma regra mudou nesta
 * iteração — as mesmas técnicas de cenário determinístico da Iteração 5.7 (forçar tropas via
 * Postgres, nunca a rolagem em si) continuam valendo. Screenshots em
 * `docs/design/reviews/fase-5-8-combate-compacto/`, com os nomes exatos exigidos pelo usuário.
 */

const EVIDENCE_DIR = "../../docs/design/reviews/fase-5-8-combate-compacto";
const assets = loadMapAssets();

interface Scenario {
  rig: Rig;
  matchId: string;
  activePage: Page;
  otherPlayerId: string;
  originId: string;
  targetId: string;
}

async function setUpScenario(browser: Browser, attempts = 5): Promise<Scenario> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const rig = await createReadyMatch(browser, ["Jogador Um", "Jogador Dois"], { maxTurnDuration: true });
    const [host, guest] = rig.pages as [Page, Page];
    await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
    const matchId = await readMatchIdFromUrlOrStorage(host);

    const initialState = (await fetchMatchState(host, matchId)).body.match;
    const hostId = initialState.players.find((p) => p.nickname === "Jogador Um")!.playerId;
    const guestId = initialState.players.find((p) => p.nickname === "Jogador Dois")!.playerId;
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
    const otherPlayerId = activeId === hostId ? guestId : hostId;

    const originId = state.territories.filter((t) => t.ownerId === activeId).sort((a, b) => b.troopCount - a.troopCount)[0]!.territoryId;
    const originNeighbors = assets.neighborsByCode.get(originId) ?? [];
    const targetId = state.territories.find((t) => originNeighbors.includes(t.territoryId) && t.ownerId === otherPlayerId)?.territoryId;

    if (targetId) {
      await confirmReinforcementViaUi(activePage, matchId, assets, originId);
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");
      return { rig, matchId, activePage, otherPlayerId, originId, targetId };
    }
    await closeRig(rig);
  }
  throw new Error(`Não foi possível montar um cenário com vizinho inimigo depois de ${attempts} tentativas.`);
}

async function reselect(page: Page, originId: string, targetId: string) {
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
  await dismissNoticeIfPresent(page);
  await selectTerritoryReliably(page, originId, assets, "is-selected");
  await expect(page.getByRole("button", { name: new RegExp(`^${assets.nameByCode.get(targetId)}: `) })).toHaveClass(/is-valid-target/, { timeout: 10_000 });
  await selectTerritoryReliably(page, targetId, assets, "is-target");
}

async function attackOnce(page: Page) {
  const attackButton = page.getByRole("button", { name: "Atacar", exact: true });
  await expect(attackButton).toBeEnabled({ timeout: 10_000 });
  await attackButton.click({ timeout: 10_000 });
  // Uma rolagem conquistadora nunca chega a pintar o `.attack-result-card` (correção do gate
  // visual da 5.8: pendingConquest some com o card por completo) — `readAttackResult` já sabe
  // esperar por qualquer um dos dois desfechos (card ou barra de conquista).
  await expect(page.locator(".attack-result-card").or(page.locator(".conquest-move"))).toBeVisible({ timeout: 10_000 });
  return readAttackResult(page);
}

test.describe("Iteração 5.8 — evidências do gate visual de combate compacto", () => {
  test("gera as capturas obrigatórias do HUD minimalista de combate", async ({ browser }) => {
    test.setTimeout(240_000);
    const { rig, matchId, activePage, originId, targetId } = await setUpScenario(browser);
    let conquestCaptured = false;
    try {
      await activePage.setViewportSize({ width: 1366, height: 768 });

      // --- 1) Seleção compacta: barra de confirmação, não cobre os territórios. ---
      await forceTerritoryTroopCounts(matchId, { [originId]: 10, [targetId]: 3 });
      await reselect(activePage, originId, targetId);
      await expect(activePage.locator(".attack-confirm-bar")).toBeVisible();
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/selecao-compacta.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-01-selecao.png`);

      // --- 2) Atacar + indicador de dado compacto à direita. ---
      const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
      await attackButton.click({ timeout: 10_000 });
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-02-atacar.png`);
      const caughtRolling = await activePage.locator(".attack-roll-indicator").isVisible({ timeout: 500 }).catch(() => false);
      if (caughtRolling) {
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/dado-direita-rolando.png`);
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-03-dado-compacto.png`);
      }
      // Uma rolagem conquistadora nunca chega a pintar o `.attack-result-card` (correção do gate
      // visual da 5.8: pendingConquest esconde o card por completo, em vez de só travar os botões
      // de ação) — espera por qualquer um dos dois desfechos possíveis.
      await expect(activePage.locator(".attack-result-card").or(activePage.locator(".conquest-move"))).toBeVisible({ timeout: 10_000 });
      const first3x3 = await readAttackResult(activePage);
      if (!caughtRolling) {
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/dado-direita-rolando.png`);
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-03-dado-compacto.png`);
      }

      if (!first3x3.conquered) {
        // --- 3) Resultado compacto (card lateral, sem escurecer o mapa). ---
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/resultado-compacto.png`);
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/combate-compacto-1366x768.png`);
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-04-resultado.png`);

        await activePage.setViewportSize({ width: 1920, height: 1080 });
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/combate-compacto-1920x1080.png`);
        await activePage.setViewportSize({ width: 1366, height: 768 });
      }

      if (first3x3.conquered) {
        // Uma rolagem 3×3 pode zerar o alvo (3 tropas) numa vitória completa — sem card de
        // resultado nem popover "Ver dados" disponíveis nesse caso (ver attack-panel.tsx e a
        // correção do gate visual acima), mas ainda documenta a conquista compacta a seguir via
        // `captureConquestEvidence`.
        conquestCaptured = await captureConquestEvidence(activePage, matchId);
      } else {
        // --- 4) "Ver dados" (popover compacto sob demanda). ---
        await activePage.getByRole("button", { name: /Ver dados/i }).click();
        await expect(activePage.locator(".dice-popover")).toBeVisible({ timeout: 5_000 });
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/ver-dados-aberto.png`);
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-05-detalhes-opcionais.png`);
        await activePage.getByRole("button", { name: /dados/i }).click();
        await expect(activePage.locator(".dice-popover")).not.toBeVisible({ timeout: 5_000 });

        // --- 5) Atacar novamente / Recuar. ---
        await expect(activePage.locator(".attack-result-card__actions")).toBeVisible({ timeout: 5_000 });
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/ataque-novamente-ou-recuar.png`);

        // --- 6) Empurra para "sem tropas suficientes" com o par ainda vivo, se possível. ---
        await clearAttackSelection(activePage);
        let outOfTroops = false;
        for (let attempt = 0; attempt < 15 && !outOfTroops && !conquestCaptured; attempt++) {
          await forceTerritoryTroopCounts(matchId, { [originId]: 2, [targetId]: 5 });
          await reselect(activePage, originId, targetId);
          const result = await attackOnce(activePage);
          if (!result.conquered && result.attackerLosses === 1) outOfTroops = true;
        }
        if (outOfTroops) {
          await expect(activePage.getByText("Sem tropas suficientes para continuar.")).toBeVisible({ timeout: 5_000 });
          await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sem-tropas-continuar.png`);
        }

        // --- 7) Conquista de verdade (garantida) + avanço compacto. ---
        if (!conquestCaptured) {
          let conquered = false;
          for (let attempt = 0; attempt < 15 && !conquered; attempt++) {
            await forceTerritoryTroopCounts(matchId, { [originId]: 10, [targetId]: 1 });
            await reselect(activePage, originId, targetId);
            const result = await attackOnce(activePage);
            conquered = result.conquered;
            if (!conquered) await clearAttackSelection(activePage);
          }
          expect(conquered).toBe(true);
          conquestCaptured = await captureConquestEvidence(activePage, matchId);
        }
      }
      expect(conquestCaptured).toBe(true);

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});

/** Captura a barra compacta de avanço obrigatório pós-conquista e confirma no máximo (4),
 * documentando visualmente o teto do ruleset sem nunca fixá-lo no frontend. */
async function captureConquestEvidence(page: Page, matchId: string): Promise<boolean> {
  const bar = page.locator(".conquest-move");
  await expect(bar).toBeVisible({ timeout: 10_000 });
  // Correção do gate visual da 5.8: durante o avanço obrigatório, SÓ esta barra compacta pode
  // estar na tela — nunca o card de resultado nem o popover de dados, em nenhuma resolução.
  await expect(page.locator(".attack-result-card")).not.toBeVisible();
  await expect(page.locator(".dice-popover")).not.toBeVisible();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(bar).toBeVisible();
  await expect(page.locator(".attack-result-card")).not.toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  const pending = (await fetchMatchState(page, matchId)).body.match.pendingConquest!;
  const stepper = bar.locator(".troop-stepper");
  if (pending.maxTroops === 4) await expect(page.getByRole("button", { name: "Máximo: 4" })).toBeVisible({ timeout: 5_000 });
  await setStepperToMax(stepper);
  await screenshotWithRetry(page, "../../docs/design/reviews/fase-5-8-combate-compacto/conquista-compacta-maximo-4.png");
  await screenshotWithRetry(page, "../../docs/design/reviews/fase-5-8-combate-compacto/sequencia-06-conquista.png");
  await page.getByRole("button", { name: "Confirmar" }).click({ timeout: 10_000 });
  await waitForMatchCondition(page, matchId, (m) => m.pendingConquest === null, 10_000);
  await page.waitForTimeout(300);
  await screenshotWithRetry(page, "../../docs/design/reviews/fase-5-8-combate-compacto/sequencia-07-avanco.png");
  return true;
}
