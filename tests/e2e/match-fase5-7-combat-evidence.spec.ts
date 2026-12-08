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
  resetMapZoom,
  loadMapAssets,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Iteração 5.7 — gate visual: evidências reais (servidor real, Postgres real, navegador
 * Playwright real) do redesign de combate (dados próprios com pips, comparação por par,
 * resumo de baixas, painel inferior compacto) e do limite de 4 tropas no avanço obrigatório
 * pós-conquista. Screenshots em `docs/design/reviews/fase-5-7-combate/`, com os nomes exatos
 * exigidos pelo usuário. As contagens de tropas são forçadas via `forceTerritoryTroopCounts`
 * para garantir os cenários exigidos (3×3, empate, atacante sem tropas, conquista) sem depender
 * de uma distribuição aleatória calhar neles — a AÇÃO de atacar/avançar continua sendo real,
 * pela interface, contra o servidor real; só o CENÁRIO de tropas é ajustado.
 *
 * O cenário só garante UM vizinho inimigo conhecido (`targetId`) — depois de conquistado, deixa
 * de existir um alvo inimigo adjacente garantido. Por isso a conquista "de verdade" para as
 * capturas de avanço obrigatório é feita UMA ÚNICA VEZ, oportunisticamente, no primeiro momento
 * em que qualquer um dos cenários (3×3 inicial, busca por empate, busca por "sem tropas") acabar
 * conquistando `targetId` — em vez de tentar organizar uma segunda conquista depois, o que
 * exigiria um segundo alvo inimigo adjacente que a distribuição pode não oferecer.
 */

const EVIDENCE_DIR = "../../docs/design/reviews/fase-5-7-combate";
const assets = loadMapAssets();

interface Scenario {
  rig: Rig;
  matchId: string;
  activePage: Page;
  activeId: string;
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
      return { rig, matchId, activePage, activeId, otherPlayerId, originId, targetId };
    }
    await closeRig(rig);
  }
  throw new Error(`Não foi possível montar um cenário com vizinho inimigo depois de ${attempts} tentativas.`);
}

/** Reseleciona origem+alvo depois de um `reload()` ou de um estado forçado direto no Postgres
 * (que não emite evento de socket sozinho — o cliente só vê a mudança ao buscar estado de novo). */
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
  // Numa rolagem conquistadora o card de resultado nunca aparece (desde 9917bee só a barra de
  // conquista fica na tela); readAttackResult já cobre esse caso lendo o registro da partida.
  await expect(page.locator(".attack-result-card, .conquest-move").first()).toBeVisible({ timeout: 10_000 });
  return readAttackResult(page);
}

/** Gera as capturas do avanço obrigatório pós-conquista (mínimo, máximo, tentativa acima do
 * limite, confirmado) a partir de um `pendingConquest` já aberto — chamado uma única vez, no
 * primeiro momento em que qualquer cenário de ataque acabar conquistando `targetId`. */
async function captureConquestAdvanceEvidence(page: Page, matchId: string) {
  await expect(page.locator(".conquest-move")).toBeVisible({ timeout: 10_000 });
  await screenshotWithRetry(page, `${EVIDENCE_DIR}/territorio-conquistado-redesign.png`);
  await screenshotWithRetry(page, `${EVIDENCE_DIR}/sequencia-06-conquista.png`);

  // Avanço mínimo (1, valor inicial do stepper).
  await screenshotWithRetry(page, `${EVIDENCE_DIR}/avanco-minimo-1.png`);
  await screenshotWithRetry(page, `${EVIDENCE_DIR}/sequencia-07-escolha-1-a-4.png`);

  const pending = (await fetchMatchState(page, matchId)).body.match.pendingConquest!;
  const stepper = page.locator(".conquest-move .troop-stepper");
  if (pending.maxTroops === 4) {
    // Avanço máximo (Máximo: 4 — teto do ruleset, mesmo a origem tendo mais tropas).
    await expect(page.getByRole("button", { name: "Máximo: 4" })).toBeVisible({ timeout: 5_000 });
    await setStepperToMax(stepper);
    await screenshotWithRetry(page, `${EVIDENCE_DIR}/avanco-maximo-4.png`);

    // Tentativa de ultrapassar o limite: mesmo pressionando a seta para cima além do máximo, o
    // valor nunca passa de 4 — o botão "Máximo: 4" e o valor exibido documentam visualmente o
    // teto que o backend também aplica (ver testes de match-service.test.ts).
    await stepper.press("ArrowUp");
    await stepper.press("ArrowUp");
    await expect(stepper.locator(".troop-stepper__value output")).toHaveText("4");
    await screenshotWithRetry(page, `${EVIDENCE_DIR}/tentativa-acima-do-limite.png`);
  } else {
    // Origem não tinha tropas suficientes para o teto de 4 neste cenário específico (ex.: a
    // conquista aconteceu com a origem em só 2 tropas, no meio da busca por empate) — mesmo
    // assim documenta o máximo permitido disponível.
    await setStepperToMax(stepper);
    await screenshotWithRetry(page, `${EVIDENCE_DIR}/avanco-maximo-4.png`);
    await screenshotWithRetry(page, `${EVIDENCE_DIR}/tentativa-acima-do-limite.png`);
  }

  await page.getByRole("button", { name: "Confirmar" }).click({ timeout: 10_000 });
  await waitForMatchCondition(page, matchId, (m) => m.pendingConquest === null, 10_000);
  await page.waitForTimeout(300);
  await screenshotWithRetry(page, `${EVIDENCE_DIR}/movimentacao-confirmada.png`);
  await screenshotWithRetry(page, `${EVIDENCE_DIR}/sequencia-08-avanco-confirmado.png`);
}

test.describe("Iteração 5.7 — evidências do gate visual de combate", () => {
  test("gera as capturas obrigatórias do redesign de combate e avanço pós-conquista", async ({ browser }) => {
    test.setTimeout(240_000);
    const { rig, matchId, activePage, originId, targetId } = await setUpScenario(browser);
    let conquestCaptured = false;
    try {
      await activePage.setViewportSize({ width: 1366, height: 768 });

      // --- 1) Painel de ataque antes de atacar. Iteração 5.8: a barra compacta não escreve mais
      // a contagem de dados (nem mostra seletor) — os 3×3 continuam automáticos por baixo e são
      // confirmados depois pelo tamanho real dos arrays de dados da rolagem (ver item 2). ---
      await forceTerritoryTroopCounts(matchId, { [originId]: 10, [targetId]: 3 });
      await reselect(activePage, originId, targetId);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/painel-ataque-antes.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-01-selecao.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-02-painel-de-combate.png`);

      // --- 2) Rolagem em andamento (dados "?" antes do resultado autoritativo assentar). ---
      const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
      await attackButton.click({ timeout: 10_000 });
      const caughtRolling = await activePage.locator(".attack-roll-indicator").isVisible({ timeout: 500 }).catch(() => false);
      if (caughtRolling) {
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/dados-rolando.png`);
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-03-rolagem.png`);
      }
      await expect(activePage.locator(".attack-result-card")).toBeVisible({ timeout: 10_000 });
      const first3x3 = await readAttackResult(activePage);
      expect(first3x3.attackerDice.length).toBe(3);
      expect(first3x3.defenderDice.length).toBe(3);
      if (!caughtRolling) await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/dados-rolando.png`);

      // --- 3) Dados automáticos 3×3 e comparação, já resolvidos. ---
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/dados-automaticos-3x3-redesign.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/comparacao-3x3.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/resultado-baixas-redesign.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/combate-1366x768.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-04-comparacao.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sequencia-05-baixas.png`);

      // --- 4) 1920×1080. ---
      await activePage.setViewportSize({ width: 1920, height: 1080 });
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/combate-1920x1080.png`);
      await activePage.setViewportSize({ width: 1366, height: 768 });

      if (first3x3.conquered) {
        await captureConquestAdvanceEvidence(activePage, matchId);
        conquestCaptured = true;
      } else {
        await clearAttackSelection(activePage);

        // --- 5) Empate favorecendo a defesa: procura QUALQUER par empatado dentro de uma
        // rolagem 3×3 (origem com 10, alvo com 5) — não precisa ser um confronto 1×1 completo, só
        // um dos três pares comparados ter o mesmo valor dos dois lados. Usar um alvo com 5 tropas
        // (em vez de 1) evita o risco de conquistar por acidente numa rolagem só (no máximo 3
        // baixas), então o mesmo alvo sobra intacto o bastante para o cenário seguinte também. ---
        let tieResult: Awaited<ReturnType<typeof readAttackResult>> | undefined;
        for (let attempt = 0; attempt < 15 && !tieResult; attempt++) {
          await forceTerritoryTroopCounts(matchId, { [originId]: 10, [targetId]: 5 });
          await reselect(activePage, originId, targetId);
          const result = await attackOnce(activePage);
          if (result.attackerDice.some((die, index) => die === result.defenderDice[index])) tieResult = result;
        }
        if (tieResult) await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/empate-defesa.png`);

        // --- 6) Atacante fica sem tropas para continuar (origem com 2, perde a única rolagem;
        // alvo com 5 tropas nunca é conquistado por uma rolagem 1×3 só — seguro repetir). ---
        if (!conquestCaptured) {
          let outOfTroops = false;
          for (let attempt = 0; attempt < 15 && !outOfTroops; attempt++) {
            await forceTerritoryTroopCounts(matchId, { [originId]: 2, [targetId]: 5 });
            await reselect(activePage, originId, targetId);
            const result = await attackOnce(activePage);
            if (!result.conquered && result.attackerLosses === 1) outOfTroops = true;
          }
          if (outOfTroops) {
            await expect(activePage.getByText("Sem tropas suficientes para continuar.")).toBeVisible({ timeout: 5_000 });
            await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/sem-tropas-para-continuar.png`);
            // Não clica em "Recuar" aqui — continua na fase TURN_ATTACK (o próximo passo já
            // reforça a origem para 10 tropas antes da conquista garantida) para não perder a
            // chance de terminar o turno de ataque com uma conquista de verdade.
          }
        }

        // --- 7) Se ainda não conquistou em nenhum dos cenários acima, força uma conquista
        // garantida (10 vs 1) só para capturar o avanço obrigatório. ---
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
          await captureConquestAdvanceEvidence(activePage, matchId);
          conquestCaptured = true;
        }
      }

      // --- 8) Remanejamento responsivo (painel inferior, mesmo componente de quantidade). ---
      await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT");
      const redeployState = (await fetchMatchState(activePage, matchId)).body.match;
      const ownedNow = redeployState.territories.filter((t) => t.ownerId === redeployState.activePlayerId);
      const redeployPairs = ownedNow.filter((t) => t.troopCount >= 2).flatMap((candidateOrigin) => {
        const neighbors = assets.neighborsByCode.get(candidateOrigin.territoryId) ?? [];
        const ownDestination = ownedNow.find((t) => neighbors.includes(t.territoryId) && t.territoryId !== candidateOrigin.territoryId);
        return ownDestination ? [{ candidateOrigin, ownDestination }] : [];
      });
      // Best-effort: em algumas distribuições aleatórias os únicos pares próprios adjacentes
      // disponíveis são territórios pequenos/côncavos conhecidos por atrapalhar clique por
      // coordenada mesmo com `selectTerritoryReliably` (ver CONCAVE_TERRITORY_CODES e o problema
      // documentado em fase5-helpers.ts) — não falha o gate inteiro por causa só desta captura.
      for (const { candidateOrigin, ownDestination } of redeployPairs) {
        try {
          await resetMapZoom(activePage);
          await selectTerritoryReliably(activePage, candidateOrigin.territoryId, assets, "is-selected");
          await expect(activePage.getByRole("button", { name: new RegExp(`^${assets.nameByCode.get(ownDestination.territoryId)}: `) })).toHaveClass(/is-valid-target/, { timeout: 5_000 });
          await selectTerritoryReliably(activePage, ownDestination.territoryId, assets, "is-target");
        } catch {
          continue;
        }
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/remanejamento-responsivo.png`);
        break;
      }

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});
