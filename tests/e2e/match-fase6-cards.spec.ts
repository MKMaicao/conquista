import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  createReadyMatch,
  closeRig,
  distributeReserveAndConfirm,
  distributeReserveOntoTerritory,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  confirmReinforcementViaUi,
  spreadReserveAndConfirm,
  fetchMatchState,
  forceTerritoryTroopCounts,
  forcePlayerHand,
  forceEmptyDeckWithDiscard,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  screenshotWithRetry,
  setStepperToMax,
  selectTerritoryReliably,
  territoryButton,
  loadMapAssets,
} from "./fase5-helpers.js";

/**
 * Fase 6, Bloco 6.4 — gate real de cartas normais (servidor real, Postgres real, navegador
 * Playwright real). Nenhuma seed de dados é exposta pela API pública de ataque (diferente dos
 * testes de unidade do servidor) — conquistas aqui usam o mesmo padrão de retry com tropas
 * forçadas (10 vs 1) já estabelecido nas suítes anteriores da Fase 5/5.8, nunca uma seed.
 */

const EVIDENCE_DIR = "../../docs/design/reviews/fase-6-cartas";
const assets = loadMapAssets();

async function attackUntilConquered(page: Page, matchId: string, originId: string, targetId: string, maxAttempts = 15): Promise<void> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await forceTerritoryTroopCounts(matchId, { [originId]: 10, [targetId]: 1 });
    await page.reload();
    await page.waitForLoadState("networkidle");
    await dismissNoticeIfPresent(page);
    await selectTerritoryReliably(page, originId, assets, "is-selected");
    await expect(territoryButton(page, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
    await selectTerritoryReliably(page, targetId, assets, "is-target");
    const attackButton = page.getByRole("button", { name: "Atacar", exact: true });
    await expect(attackButton).toBeEnabled({ timeout: 10_000 });
    await attackButton.click({ timeout: 10_000 });
    const conquered = await waitForMatchCondition(page, matchId, (m) => m.pendingConquest !== null || m.phase === "TURN_REDEPLOYMENT", 10_000)
      .then((m) => m.pendingConquest !== null)
      .catch(() => false);
    if (conquered) return;
  }
  throw new Error(`Não conquistou ${targetId} depois de ${maxAttempts} tentativas.`);
}

/** Cria uma partida de 2 jogadores e completa a distribuição inicial real pela UI, parando
 * exatamente em TURN_REINFORCEMENT (primeiro turno) — ponto comum a todos os cenários de
 * cartas desta suíte, extraído para nunca duplicar (e arriscar divergir) a lógica de
 * identificação de quem é o jogador ativo entre os testes. */
async function setUpTwoPlayerAtReinforcement(browser: Browser) {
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

  const safeOrigin = pickSafeOriginCandidate(
    initialState.territories.filter((t) => t.ownerId === firstActiveId).map((t) => t.territoryId),
  );
  await distributeReserveOntoTerritory(firstActivePage, safeOrigin, assets);
  await distributeReserveAndConfirm(otherDistPage);

  const afterDistribution = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
  const activeId = afterDistribution.activePlayerId!;
  const activePage = activeId === hostId ? host : guest;
  const otherPage = activeId === hostId ? guest : host;
  const otherPlayerId = activeId === hostId ? guestId : hostId;

  return { rig, matchId, activePage, otherPage, activeId, otherPlayerId, afterDistribution };
}

async function setUpTwoPlayerScenario(browser: Browser) {
  const { rig, matchId, activePage, otherPage, activeId, otherPlayerId } = await setUpTwoPlayerAtReinforcement(browser);

  await confirmReinforcementViaUi(activePage, matchId, assets);
  const afterReinforcement = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");

  const originNeighbors = assets.neighborsByCode;
  let originId: string | undefined;
  let targetId: string | undefined;
  for (const territory of afterReinforcement.territories.filter((t) => t.ownerId === activeId)) {
    const neighbors = originNeighbors.get(territory.territoryId) ?? [];
    const enemy = afterReinforcement.territories.find((t) => neighbors.includes(t.territoryId) && t.ownerId === otherPlayerId);
    if (enemy) { originId = territory.territoryId; targetId = enemy.territoryId; break; }
  }
  if (!originId || !targetId) throw new Error("Nenhum par atacável encontrado para montar o cenário de cartas.");

  return { rig, matchId, activePage, otherPage, activeId, otherPlayerId, originId, targetId };
}

test.describe("Fase 6 — gate real de cartas normais", () => {
  test("conquista real concede carta; troca via UI credita reforço; símbolos nunca vazam para o adversário", async ({ browser }) => {
    test.setTimeout(180_000);
    const { rig, matchId, activePage, otherPage, activeId, originId, targetId } = await setUpTwoPlayerScenario(browser);
    try {
      await activePage.setViewportSize({ width: 1366, height: 768 });

      await attackUntilConquered(activePage, matchId, originId, targetId);
      await setStepperToMax(activePage.locator(".conquest-move .troop-stepper"));
      await activePage.getByRole("button", { name: "Confirmar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.pendingConquest === null);

      // "Recuar" do rodapé global: só reaparece depois que o próprio componente limpa
      // `attackResult` ao confirmar o avanço pós-conquista (ver useEffect dedicado em
      // match-room.tsx) — escopado a `.turn-action-bar` para não ambiguar com o botão
      // equivalente dentro do card de resultado (que não existe mais numa rolagem conquistadora).
      await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT");
      await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

      // Fim do turno de verdade: a conquista real precisa ter concedido exatamente 1 carta
      // (seção 12) antes de qualquer forçação de cenário abaixo.
      const afterTurn = await waitForMatchCondition(activePage, matchId, (m) => m.activePlayerId !== activeId);
      const conqueror = afterTurn.players.find((p) => p.playerId === activeId)!;
      expect(conqueror.cardCount).toBeGreaterThanOrEqual(1);
      const activeNickname = conqueror.nickname;

      // Fecha o turno do adversário (sem conquistar) para devolver a vez ao jogador que acabou
      // de ganhar a carta — só então ele está de volta em TURN_REINFORCEMENT, fase em que a
      // troca é permitida.
      const otherActiveId = afterTurn.activePlayerId!;
      const otherActivePage = otherActiveId === activeId ? activePage : otherPage;
      await waitForMatchCondition(otherActivePage, matchId, (m) => m.phase === "TURN_REINFORCEMENT" && m.activePlayerId === otherActiveId);
      await confirmReinforcementViaUi(otherActivePage, matchId, assets);
      await waitForMatchCondition(otherActivePage, matchId, (m) => m.phase === "TURN_ATTACK");
      await otherActivePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(otherActivePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT");
      await otherActivePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });
      const backToConqueror = await waitForMatchCondition(activePage, matchId, (m) => m.activePlayerId === activeId);
      expect(backToConqueror.activePlayerId).toBe(activeId);

      // Sobrescreve a mão real (ganha pela conquista, símbolo aleatório) por um conjunto exato e
      // conhecido — só para tornar a TROCA em si determinística; a concessão da carta acima já
      // foi 100% real, sem nenhuma forçação.
      await forcePlayerHand(matchId, activeId, [
        { id: "e2e-inf", symbol: "INFANTRY" },
        { id: "e2e-cav", symbol: "CAVALRY" },
        { id: "e2e-art", symbol: "ARTILLERY" },
      ]);
      await activePage.reload();
      await activePage.waitForLoadState("networkidle");
      await dismissNoticeIfPresent(activePage);

      const cardsButton = activePage.getByRole("button", { name: /^Cartas /i });
      await expect(cardsButton).toContainText("3 cartas");
      await cardsButton.click();
      await expect(activePage.getByRole("heading", { name: "Cartas" })).toBeVisible({ timeout: 5_000 });
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/mao-propria-tres-simbolos.png`);

      await activePage.getByRole("button", { name: "Infantaria" }).click();
      await activePage.getByRole("button", { name: "Cavalaria" }).click();
      await activePage.getByRole("button", { name: "Artilharia" }).click();
      await expect(activePage.getByText("Conjunto válido. A troca será confirmada pelo servidor.")).toBeVisible();
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/conjunto-valido-selecionado.png`);

      const troopsBefore = (await fetchMatchState(activePage, matchId)).body.match.players.find((p) => p.playerId === activeId)!.troopsToPlace;
      await activePage.getByRole("button", { name: "Trocar cartas" }).click();
      const afterTrade = await waitForMatchCondition(activePage, matchId, (m) => m.players.find((p) => p.playerId === activeId)!.cardCount === 0);
      expect(afterTrade.players.find((p) => p.playerId === activeId)!.troopsToPlace).toBeGreaterThan(troopsBefore);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/troca-confirmada.png`);
      await activePage.getByRole("button", { name: "Fechar modal" }).click();

      // Privacidade: o adversário nunca viu (nem antes nem depois da troca) os símbolos —
      // só a contagem pública no painel "Jogadores".
      await otherActivePage.reload();
      await otherActivePage.waitForLoadState("networkidle");
      await dismissNoticeIfPresent(otherActivePage);
      await otherActivePage.getByRole("button", { name: /Jogadores/i }).click();
      const conquerorRow = otherActivePage.getByRole("article").filter({ hasText: activeNickname });
      await expect(conquerorRow.getByText(/0 cartas/)).toBeVisible({ timeout: 5_000 });
      await screenshotWithRetry(otherActivePage, `${EVIDENCE_DIR}/contagem-publica-adversario.png`);
      for (const label of ["Infantaria", "Cavalaria", "Artilharia"]) {
        expect(await otherActivePage.getByText(label, { exact: true }).count()).toBe(0);
      }

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });

  test("troca obrigatória (5+ cartas) bloqueia 'Confirmar reforço' até um conjunto ser trocado", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, activePage, activeId } = await setUpTwoPlayerAtReinforcement(browser);
    try {
      await forcePlayerHand(matchId, activeId, [
        { id: "m1", symbol: "INFANTRY" }, { id: "m2", symbol: "INFANTRY" }, { id: "m3", symbol: "INFANTRY" },
        { id: "m4", symbol: "CAVALRY" }, { id: "m5", symbol: "ARTILLERY" },
      ]);
      await activePage.reload();
      await activePage.waitForLoadState("networkidle");
      await dismissNoticeIfPresent(activePage);

      await expect(activePage.getByRole("button", { name: /Cartas .*Troca obrigatória/i })).toBeVisible({ timeout: 5_000 });
      await expect(activePage.getByText("Troque cartas antes de confirmar")).toBeVisible();
      await expect(activePage.getByRole("button", { name: "Confirmar reforço" })).toBeDisabled();
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/troca-obrigatoria-bloqueando-reforco.png`);

      await activePage.getByRole("button", { name: /^Cartas /i }).click();
      // Cada clique seleciona uma carta e muda seu próprio aria-label para "Infantaria,
      // selecionada" (ver cards-panel.tsx) — por isso `.first()` sempre aponta para a PRÓXIMA
      // ainda não selecionada, e 3 cliques seguidos selecionam as 3 cartas de infantaria (m1-m3).
      const unselectedInfantry = () => activePage.getByRole("button", { name: "Infantaria", exact: true });
      await unselectedInfantry().first().click();
      await unselectedInfantry().first().click();
      await unselectedInfantry().first().click();
      await expect(activePage.getByRole("button", { name: "Trocar cartas" })).toBeEnabled({ timeout: 5_000 });
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/troca-obrigatoria-conjunto-selecionado.png`);
      await activePage.getByRole("button", { name: "Trocar cartas" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.players.find((p) => p.playerId === activeId)!.cardCount === 2, 15_000);
      await activePage.getByRole("button", { name: "Fechar modal" }).click({ timeout: 10_000 });

      // A troca creditou reforço novo (seção 12) — ainda falta distribuí-lo antes de poder
      // confirmar; o bloqueio de "troca obrigatória" em si já foi provado acima (botão
      // desabilitado + aviso visível com 5 cartas, ANTES de qualquer troca).
      await confirmReinforcementViaUi(activePage, matchId, assets);
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });

  test("reconexão durante a partida restaura a própria mão de cartas, nunca a de outro jogador", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, activePage, otherPage, activeId } = await setUpTwoPlayerScenario(browser);
    try {
      const hand = [
        { id: "r1", symbol: "CAVALRY" as const },
        { id: "r2", symbol: "CAVALRY" as const },
        { id: "r3", symbol: "CAVALRY" as const },
      ];
      await forcePlayerHand(matchId, activeId, hand);
      await activePage.reload();
      await activePage.waitForLoadState("networkidle");
      await dismissNoticeIfPresent(activePage);
      await expect(activePage.getByRole("button", { name: /^Cartas /i })).toContainText("3 cartas");

      // Queda de rede real (não um socket.disconnect() do teste) seguida de reconexão.
      await activePage.context().setOffline(true);
      await activePage.waitForTimeout(1_500);
      await activePage.context().setOffline(false);
      await expect(activePage.getByRole("button", { name: /^Cartas /i })).toContainText("3 cartas", { timeout: 20_000 });

      await activePage.getByRole("button", { name: /^Cartas /i }).click();
      await expect(activePage.getByRole("button", { name: "Cavalaria" })).toHaveCount(3);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/reconexao-mao-restaurada.png`);

      // O adversário, mesmo depois dessa reconexão, continua só vendo a contagem.
      await otherPage.getByRole("button", { name: /Jogadores/i }).click();
      await expect(otherPage.getByText(/3 cartas/)).toBeVisible({ timeout: 5_000 });
      expect(await otherPage.getByText("Cavalaria", { exact: true }).count()).toBe(0);

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});

async function setUpScaleScenario(browser: Browser, nicknames: string[]) {
  const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
  const firstPage = rig.pages[0]!;
  await firstPage.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
  const matchId = await readMatchIdFromUrlOrStorage(firstPage);
  const initialState = (await fetchMatchState(firstPage, matchId)).body.match;
  // `rig.pages[i]` corresponde a `nicknames[i]` (ordem de criação/entrada), mas a ordem de
  // `match.players` é a ordem de turno embaralhada no servidor — nunca presumir que coincidem.
  for (let i = 0; i < nicknames.length; i++) {
    const player = initialState.players.find((p) => p.nickname === nicknames[i])!;
    await spreadReserveAndConfirm(rig.pages[i]!, matchId, player.playerId, assets);
  }
  const afterDistribution = await waitForMatchCondition(firstPage, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
  return { rig, matchId, nicknames, afterDistribution };
}

test.describe("Fase 6 — contagem pública de cartas em escala (4 e 8 jogadores)", () => {
  for (const playerCount of [4, 8] as const) {
    test(`com ${playerCount} jogadores, todos veem a contagem pública do jogador ativo, nunca os símbolos`, async ({ browser }) => {
      test.setTimeout(180_000);
      const nicknames = Array.from({ length: playerCount }, (_, i) => `Jogador ${i + 1}`);
      const { rig, matchId, afterDistribution } = await setUpScaleScenario(browser, nicknames);
      try {
        const activeId = afterDistribution.activePlayerId!;
        const activeNickname = afterDistribution.players.find((p) => p.playerId === activeId)!.nickname;
        const activeIndex = nicknames.indexOf(activeNickname);
        const activePage = rig.pages[activeIndex]!;

        await forcePlayerHand(matchId, activeId, [
          { id: "s1", symbol: "ARTILLERY" }, { id: "s2", symbol: "ARTILLERY" },
        ]);

        for (const page of rig.pages) {
          await page.reload();
          await page.waitForLoadState("networkidle");
          await dismissNoticeIfPresent(page);
        }

        for (let i = 0; i < rig.pages.length; i++) {
          if (i === activeIndex) continue;
          const page = rig.pages[i]!;
          await page.getByRole("button", { name: /Jogadores/i }).click();
          await expect(page.getByText(/2 cartas/)).toBeVisible({ timeout: 10_000 });
          expect(await page.getByText("Artilharia", { exact: true }).count()).toBe(0);
          await page.getByRole("button", { name: "Fechar modal" }).click();
        }

        if (playerCount === 4) {
          await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/contagem-publica-4-jogadores.png`);
        } else {
          await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/contagem-publica-8-jogadores.png`);
        }

        expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
      } finally {
        await closeRig(rig);
      }
    });
  }
});

test.describe("Fase 6 — reembaralhamento do monte", () => {
  test("conquista com o monte vazio: a carta ainda é concedida a partir do descarte reembaralhado", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, activePage, activeId, originId, targetId } = await setUpTwoPlayerScenario(browser);
    try {
      await forceEmptyDeckWithDiscard(matchId, [
        { id: "d1", symbol: "INFANTRY" }, { id: "d2", symbol: "CAVALRY" }, { id: "d3", symbol: "ARTILLERY" },
      ]);

      await attackUntilConquered(activePage, matchId, originId, targetId);
      await setStepperToMax(activePage.locator(".conquest-move .troop-stepper"));
      await activePage.getByRole("button", { name: "Confirmar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.pendingConquest === null);
      await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT");
      await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

      const afterTurn = await waitForMatchCondition(activePage, matchId, (m) => m.activePlayerId !== activeId);
      expect(afterTurn.players.find((p) => p.playerId === activeId)!.cardCount).toBe(1);

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});
