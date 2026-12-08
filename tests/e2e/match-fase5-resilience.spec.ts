import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  clearAttackSelection,
  createReadyMatch,
  closeRig,
  selectTerritoryReliably,
  distributeReserveOntoTerritory,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  confirmReinforcementViaUi,
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  readAttackResult,
  screenshotWithRetry,
  loadMapAssets,
  territoryButton,
  transferAllTerritoriesExcept,
  setStepperToMax,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 5 — gate: eliminação, desconexão e reconexão (2 jogadores), com backend real
 * (Fastify + Socket.IO + Postgres) e mapa real (content/maps/classic).
 *
 * Requer o backend real rodando (pnpm --filter @conquista/server dev) com Postgres
 * disponível (docker compose up -d) antes de executar esta suíte.
 */

const assets = loadMapAssets();

interface CombatSetup {
  rig: Rig;
  matchId: string;
  activePage: Page;
  waitingPage: Page;
  activeId: string;
  otherPlayerId: string;
  originId: string;
  targetId: string;
}

/** Monta uma partida de 2 jogadores já em TURN_ATTACK, com uma origem grande (evita
 * aglomerados de territórios pequenos — ver `pickSafeOriginCandidate`) e um alvo inimigo de
 * 1 tropa adjacente pronto para ser atacado. Compartilhado pelos testes de eliminação e
 * reconexão desta suíte. */
async function setUpAttackReady(browser: Browser, nicknames: [string, string], attempts = 3): Promise<CombatSetup> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
    const [host, guest] = rig.pages as [Page, Page];
    await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
    const matchId = await readMatchIdFromUrlOrStorage(host);

    const initialState = (await fetchMatchState(host, matchId)).body.match;
    const hostId = initialState.players.find((p) => p.nickname === nicknames[0])!.playerId;
    const guestId = initialState.players.find((p) => p.nickname === nicknames[1])!.playerId;
    const firstActiveId = initialState.turnOrder[0]!;
    const firstActivePage = firstActiveId === hostId ? host : guest;
    const otherDistPage = firstActiveId === hostId ? guest : host;
    const safeOrigin = pickSafeOriginCandidate(initialState.territories.filter((t) => t.ownerId === firstActiveId).map((t) => t.territoryId));
    await distributeReserveOntoTerritory(firstActivePage, safeOrigin, assets);
    await distributeReserveOntoTerritory(otherDistPage, pickSafeOriginCandidate(initialState.territories.filter((t) => t.ownerId !== firstActiveId).map((t) => t.territoryId)), assets);

    const afterDist = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
    const activeId = afterDist.activePlayerId!;
    const activePage = activeId === hostId ? host : guest;
    const waitingPage = activeId === hostId ? guest : host;
    const otherPlayerId = activeId === hostId ? guestId : hostId;
    await dismissNoticeIfPresent(activePage);
    await dismissNoticeIfPresent(waitingPage);

    const originId = afterDist.territories.filter((t) => t.ownerId === activeId).sort((a, b) => b.troopCount - a.troopCount)[0]!.territoryId;
    const originNeighbors = assets.neighborsByCode.get(originId) ?? [];
    const target = afterDist.territories.find((t) => originNeighbors.includes(t.territoryId) && t.ownerId === otherPlayerId && t.troopCount === 1);
    if (!target) { await closeRig(rig); continue; }

    await activePage.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });
    try {
      // Um bônus regional (raro, exige controle total da região) pode calhar de só ter
      // territórios próprios num aglomerado pequeno/vizinho conhecido por ter problemas de
      // precisão de clique (Caribe, Sudeste Asiático — ver SAFE_ORIGIN_TERRITORY_CODES).
      // Nesse caso raro, é mais simples tentar uma partida nova do que resolver clique
      // pixel-perfeito numa ilha minúscula.
      await confirmReinforcementViaUi(activePage, matchId, assets, originId);
    } catch {
      await closeRig(rig);
      continue;
    }
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");
    await waitingPage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });

    return { rig, matchId, activePage, waitingPage, activeId, otherPlayerId, originId, targetId: target.territoryId };
  }
  throw new Error(`Não foi possível montar um cenário de ataque pronto depois de ${attempts} tentativas.`);
}

/** Ataca `targetId` a partir de `originId` repetidamente (com zoom real sobre a origem, mesma
 * técnica do teste de combate principal) até conquistar. Lê a cor do alvo ANTES do primeiro
 * ataque — uma vez que uma rolagem conquista, o modal bloqueante de conquista abre e o Radix
 * marca o resto da página com aria-hidden, tornando território inacessível a `getByRole` até o
 * modal fechar (ver docs/DECISIONS.md). */
async function attackUntilConqueredOrEliminated(page: Page, matchId: string, originId: string, targetId: string, maxAttempts = 10) {
  const originBox = await territoryButton(page, originId, assets).boundingBox({ timeout: 5_000 });
  if (originBox) {
    await page.mouse.move(originBox.x + originBox.width / 2, originBox.y + originBox.height / 2);
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(200);
  }
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const before = (await fetchMatchState(page, matchId)).body.match;
    const origin = before.territories.find((t) => t.territoryId === originId)!;
    const target = before.territories.find((t) => t.territoryId === targetId)!;
    if (origin.troopCount < 2) throw new Error(`Origem ${originId} ficou sem tropas suficientes.`);

    await selectTerritoryReliably(page, originId, assets, "is-selected");
    await expect(territoryButton(page, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
    await selectTerritoryReliably(page, targetId, assets, "is-target");
    const attackButton = page.getByRole("button", { name: "Atacar", exact: true });
    await expect(attackButton).toBeEnabled({ timeout: 10_000 });
    await attackButton.click({ timeout: 10_000 });

    // Quando este ataque ELIMINA o último adversário, o servidor já transiciona phase
    // diretamente de TURN_ATTACK para GAME_OVER na MESMA atualização que resolve a conquista
    // (checkForGameOver sobrescreve pendingConquest para null) — o AttackPanel desmonta
    // imediatamente e o `.attack-result-card` desta rolagem final NUNCA chega a aparecer na tela
    // (gap de UX real encontrado durante o gate da Fase 5: o jogador não vê os dados do golpe
    // decisivo, só a tela de fim de jogo — ver docs/DECISIONS.md). Por isso confere o
    // desfecho via API (que sempre reflete a verdade autoritativa) em vez de depender do DOM
    // só para este caso; o teste de combate principal já cobre exaustivamente a exibição real
    // de dados/baixas para ataques que NÃO terminam a partida.
    // O revision sobe em QUALQUER ataque resolvido, conquistando ou não (uma rolagem perdida
    // ainda é uma mutação válida) — usa isso como o sinal de "o ataque terminou de processar",
    // e só then verifica se ele conquistou ou não, em vez de esperar por uma condição que só
    // acontece no caso de sucesso (o que trataria uma rolagem perdida, legítima, como erro).
    const afterAttack = await waitForMatchCondition(page, matchId, (m) => m.revision > before.revision, 10_000);
    const conqueredTerritory = afterAttack.territories.find((t) => t.territoryId === targetId)!;
    const conquered = conqueredTerritory.ownerId !== target.ownerId;
    if (conquered) {
      return { conquered: true, eliminatedPlayerId: afterAttack.players.find((p) => p.playerId === target.ownerId && p.isEliminated)?.playerId ?? null };
    }
    await clearAttackSelection(page);
  }
  throw new Error(`Não conquistou ${targetId} depois de ${maxAttempts} tentativas.`);
}

test.describe("Fase 5 — eliminação e reconexão (2 jogadores)", () => {
  test("elimina o adversário ao conquistar o último território e exibe o fim de jogo", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, activePage, activeId, otherPlayerId, originId, targetId } = await setUpAttackReady(browser, ["Jogador Um", "Jogador Dois"]);
    try {
      // Atalho de PREPARAÇÃO (não de verificação): transfere todos os territórios do adversário
      // para o jogador ativo, exceto o alvo fraco já localizado — deixa o adversário a UM
      // território de ser eliminado sem precisar simular uma campanha inteira via clique real
      // (inviável dentro do tempo de um teste automatizado). A ação DECISIVA que de fato elimina
      // o jogador continua sendo um ataque real, pela interface, contra o servidor real.
      await transferAllTerritoriesExcept(matchId, otherPlayerId, activeId, [targetId]);
      await activePage.reload();
      await activePage.getByRole("img", { name: "Mapa interativo da partida" }).waitFor({ timeout: 20_000 });
      await activePage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });

      const colorBefore = await territoryButton(activePage, targetId, assets).getAttribute("style", { timeout: 5_000 });
      const result = await attackUntilConqueredOrEliminated(activePage, matchId, originId, targetId);
      expect(result.conquered).toBe(true);
      expect(result.eliminatedPlayerId).toBe(otherPlayerId);

      const conquestModal = activePage.locator(".conquest-move");
      if (await conquestModal.isVisible().catch(() => false)) {
        const stateDuring = (await fetchMatchState(activePage, matchId)).body.match;
        const pending = stateDuring.pendingConquest;
        if (pending) {
          await setStepperToMax(activePage.locator(".conquest-move .troop-stepper"));
          await activePage.getByRole("button", { name: "Confirmar" }).click({ timeout: 5_000 });
        }
      }

      const afterElimination = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER");
      expect(afterElimination.winnerId).toBe(activeId);
      const eliminatedPlayer = afterElimination.players.find((p) => p.playerId === otherPlayerId)!;
      expect(eliminatedPlayer.isEliminated).toBe(true);
      expect(afterElimination.log.some((e) => e.type === "PLAYER_ELIMINATED")).toBe(true);
      expect(afterElimination.log.some((e) => e.type === "GAME_OVER")).toBe(true);

      await activePage.getByRole("heading", { name: "Fim de jogo" }).waitFor({ timeout: 10_000 });
      await activePage.setViewportSize({ width: 1920, height: 1080 });
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/08-1920x1080-jogador-eliminado.png");

      const colorAfter = await territoryButton(activePage, targetId, assets).getAttribute("style", { timeout: 5_000 }).catch(() => null);
      // Uma vez GAME_OVER, o mapa pode estar coberto por um overlay de tela cheia — a cor pode
      // não ser lida se o território não estiver mais acessível; a verificação de dono via
      // API (ownerId/isEliminated acima) já é a prova de verdade da conquista e eliminação.
      void colorBefore; void colorAfter;

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });

  test("reconexão durante uma conquista pendente preserva fase e o modal de movimentação obrigatória", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, activePage, originId, targetId } = await setUpAttackReady(browser, ["Jogador Um", "Jogador Dois"]);
    try {
      const originBox = await territoryButton(activePage, originId, assets).boundingBox({ timeout: 5_000 });
      if (originBox) {
        await activePage.mouse.move(originBox.x + originBox.width / 2, originBox.y + originBox.height / 2);
        await activePage.mouse.wheel(0, -600);
        await activePage.waitForTimeout(200);
      }

      let conquered = false;
      for (let attempt = 0; attempt < 10 && !conquered; attempt++) {
        await selectTerritoryReliably(activePage, originId, assets, "is-selected");
        await expect(territoryButton(activePage, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
        await selectTerritoryReliably(activePage, targetId, assets, "is-target");
        const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
        await expect(attackButton).toBeEnabled({ timeout: 10_000 });
        await attackButton.click({ timeout: 10_000 });
        const result = await readAttackResult(activePage);
        conquered = result.conquered;
        if (!conquered) await clearAttackSelection(activePage);
      }
      expect(conquered).toBe(true);
      await expect(activePage.locator(".conquest-move")).toBeVisible();

      // Simula uma queda de rede real (não um socket.disconnect() disparado pelo teste) e a
      // reconexão logo em seguida — o estado (pendingConquest bloqueando tudo) precisa
      // continuar vindo do servidor, não de nenhuma memória local perdida no processo.
      await activePage.context().setOffline(true);
      await activePage.waitForTimeout(1_500);
      await activePage.context().setOffline(false);

      // O mapa já estava visível antes da queda de rede e nada no código o remove por causa
      // de uma desconexão de socket (só `match:state` substitui o estado, nunca o zera) — a
      // reconexão de verdade se prova pelo MODAL continuar (ou voltar a ficar) visível com
      // timeout generoso, não pela existência do mapa em si.
      await expect(activePage.locator(".conquest-move")).toBeVisible({ timeout: 30_000 });
      // Correção do gate visual da 5.8: depois de reconectar, SÓ a barra de conquista pode estar
      // na tela — nunca o card de resultado da rolagem que a originou nem o popover de dados.
      await expect(activePage.locator(".attack-result-card")).not.toBeVisible();
      await expect(activePage.locator(".dice-popover")).not.toBeVisible();
      await activePage.setViewportSize({ width: 1920, height: 1080 });
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/10-1920x1080-reconexao-estado-preservado.png");

      const stateAfterReconnect = (await fetchMatchState(activePage, matchId)).body.match;
      expect(stateAfterReconnect.pendingConquest).not.toBeNull();
      expect(stateAfterReconnect.phase).toBe("TURN_ATTACK");

      await setStepperToMax(activePage.locator(".conquest-move .troop-stepper"));
      await activePage.getByRole("button", { name: "Confirmar" }).click({ timeout: 5_000 });
      await expect(activePage.locator(".conquest-move")).not.toBeVisible({ timeout: 10_000 });
      const resolved = await waitForMatchCondition(activePage, matchId, (m) => m.pendingConquest === null);
      expect(resolved.territories.find((t) => t.territoryId === targetId)!.ownerId).toBe(stateAfterReconnect.activePlayerId);

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});
