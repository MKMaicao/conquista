import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  clearAttackSelection,
  createReadyMatch,
  closeRig,
  clickTerritoryPrecise,
  distributeReserveAndConfirm,
  distributeReserveOntoTerritory,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  confirmReinforcementViaUi,
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  readAttackResult,
  screenshotWithRetry,
  expectedLosses,
  loadMapAssets,
  territoryButton,
  setStepperToMax,
  selectTerritoryReliably,
  type Rig,
  type ApiMatchState,
} from "./fase5-helpers.js";

/**
 * Fase 5 — gate: turno terrestre, ataque e conquista (2 jogadores), com backend real
 * (Fastify + Socket.IO + Postgres) e mapa real (content/maps/classic).
 *
 * Requer o backend real rodando (pnpm --filter @conquista/server dev) com Postgres
 * disponível (docker compose up -d) antes de executar esta suíte.
 */

const assets = loadMapAssets();

/** Ataca repetidamente a partir de `originId` contra `targetId` (sempre com o máximo de dados
 * permitido) até conquistar ou até a origem não ter mais tropas suficientes — cada rolagem é
 * verificada contra a matemática de combate (par a par, maior primeiro, empate favorece a
 * defesa) usando os dados REAIS retornados pelo servidor, não uma seed fixa. */
async function attackUntilConquered(page: Page, matchId: string, originId: string, targetId: string, maxAttempts = 10) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const before = (await fetchMatchState(page, matchId)).body.match;
    const origin = before.territories.find((t) => t.territoryId === originId)!;
    const target = before.territories.find((t) => t.territoryId === targetId)!;
    if (origin.troopCount < 2) throw new Error(`Origem ${originId} ficou sem tropas suficientes para continuar atacando.`);

    await selectTerritoryReliably(page, originId, assets, "is-selected");
    await expect(territoryButton(page, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
    await selectTerritoryReliably(page, targetId, assets, "is-target");

    // Iteração 5.5: a quantidade de dados não é mais escolhida pelo cliente — o servidor
    // sempre usa o máximo automático a partir das tropas reais no momento do ataque.
    const attackerDiceCount = Math.min(3, origin.troopCount - 1);
    const attackButton = page.getByRole("button", { name: "Atacar", exact: true });
    await expect(attackButton).toBeEnabled({ timeout: 10_000 });
    await attackButton.click({ timeout: 10_000 });

    const result = await readAttackResult(page);
    expect(result.attackerDice).toHaveLength(attackerDiceCount);
    expect(result.defenderDice).toHaveLength(Math.min(3, target.troopCount));
    const expected = expectedLosses(result.attackerDice, result.defenderDice);
    expect(result.attackerLosses).toBe(expected.attackerLosses);
    expect(result.defenderLosses).toBe(expected.defenderLosses);

    if (result.conquered) return result;
    await clearAttackSelection(page);
  }
  throw new Error(`Não conquistou ${targetId} depois de ${maxAttempts} tentativas — estatisticamente improvável com vantagem de dados.`);
}

interface CombatScenario {
  rig: Rig;
  matchId: string;
  activePage: Page;
  waitingPage: Page;
  activeId: string;
  otherPlayerId: string;
  originId: string;
  /** Todos os vizinhos inimigos de 1 tropa da origem, não só o primeiro — territórios com
   * formas côncavas/vizinhas (ex.: províncias canadenses) às vezes fazem um clique "force" no
   * centro da bounding box do alvo pretendido ser capturado visualmente por um vizinho
   * (comportamento real de clique de mouse em coordenadas, não bug do Playwright); ter mais de
   * um candidato permite ao teste seguir para o próximo em vez de travar nesse caso raro. */
  weakEnemyTargets: string[];
  state: ApiMatchState;
}

/** Monta uma partida de 2 jogadores, empilha a reserva de cada um num único território
 * (deixa o resto com 1 tropa, útil para os cenários de rejeição), e localiza vizinhos
 * inimigos de 1 tropa adjacentes à origem empilhada do jogador ativo — alvos ideais para uma
 * conquista rápida e confiável. Como a distribuição é aleatória, nem toda rodada garante essa
 * adjacência (a origem pode calhar sem nenhum vizinho inimigo fraco); por isso tenta de novo
 * com uma partida nova em vez de arriscar um teste instável. */
async function setUpCombatScenario(browser: Browser, nicknames: [string, string], attempts = 3): Promise<CombatScenario> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
    const [host, guest] = rig.pages as [Page, Page];

    await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
    const matchId = await readMatchIdFromUrlOrStorage(host);

    // turnOrder já é conhecido antes da distribuição (sorteado na criação da partida, seção 7)
    // — usa isso para saber de antemão quem vai ativar o primeiro turno e escolher para essa
    // pessoa, especificamente, uma origem grande e isolada (ver distributeReserveOntoTerritory)
    // em vez de deixar ao acaso qual território vira a pilha.
    const initialState = (await fetchMatchState(host, matchId)).body.match;
    const hostId = initialState.players.find((p) => p.nickname === nicknames[0])!.playerId;
    const guestId = initialState.players.find((p) => p.nickname === nicknames[1])!.playerId;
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
    const waitingPage = activeId === hostId ? guest : host;
    const otherPlayerId = activeId === hostId ? guestId : hostId;
    await dismissNoticeIfPresent(activePage);
    await dismissNoticeIfPresent(waitingPage);

    const originId = state.territories
      .filter((t) => t.ownerId === activeId)
      .sort((a, b) => b.troopCount - a.troopCount)[0]!.territoryId;
    const originNeighbors = assets.neighborsByCode.get(originId) ?? [];
    const weakEnemyTargets = state.territories
      .filter((t) => originNeighbors.includes(t.territoryId) && t.ownerId === otherPlayerId && t.troopCount === 1)
      .map((t) => t.territoryId);

    if (weakEnemyTargets.length > 0) {
      return { rig, matchId, activePage, waitingPage, activeId, otherPlayerId, originId, weakEnemyTargets, state };
    }
    await closeRig(rig);
  }
  throw new Error(`Não foi possível montar um cenário com vizinho inimigo fraco depois de ${attempts} tentativas.`);
}

test.describe("Fase 5 — combate real: reforço, ataque, conquista e remanejamento (2 jogadores)", () => {
  test("turno completo: reforço, seleção de ataque, dados, baixas, conquista, movimentação obrigatória e remanejamento", async ({ browser }) => {
    test.setTimeout(120_000);
    const scenario = await setUpCombatScenario(browser, ["Jogador Um", "Jogador Dois"]);
    const { rig, matchId, activePage, waitingPage, activeId, otherPlayerId, originId, weakEnemyTargets } = scenario;
    let { state } = scenario;

    try {
      // Espera o próprio cliente (via socket, não só a confirmação via HTTP do teste) já
      // mostrar a fase de reforço antes de clicar — evita testar contra um estado local ainda
      // desatualizado (mesma categoria de corrida já vista nas checagens abaixo).
      await activePage.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });
      await confirmReinforcementViaUi(activePage, matchId, assets, originId);
      state = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");

      // --- Rejeição: agir fora da própria vez (o outro jogador tenta selecionar um território). ---
      await waitingPage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
      // Clique preciso (foco + teclado, imune a coordenada/geometria) — aqui o clique deve ser
      // REJEITADO pelo servidor/estado local, então não dá para usar `selectTerritoryReliably`
      // (que exige a classe de sucesso aparecer); `clickTerritoryPrecise` continua confiável
      // mesmo assim, só sem a verificação pós-clique.
      const anyOwnByWaiting = state.territories.find((t) => t.ownerId === otherPlayerId)!;
      await clickTerritoryPrecise(waitingPage, anyOwnByWaiting.territoryId, assets);
      await expect(waitingPage.locator(".match-notice")).toContainText("Aguarde a sua vez.", { timeout: 10_000 });
      await waitingPage.locator(".match-notice button").click({ timeout: 5_000 });

      // --- Rejeição: atacar a partir de um território com só 1 tropa. ---
      const weakOwnTerritory = state.territories.find((t) => t.ownerId === activeId && t.territoryId !== originId && t.troopCount === 1);
      if (weakOwnTerritory) {
        await clickTerritoryPrecise(activePage, weakOwnTerritory.territoryId, assets);
        await expect(activePage.locator(".match-notice")).toContainText("ao menos 2 tropas", { timeout: 10_000 });
        await activePage.locator(".match-notice button").click({ timeout: 5_000 }); // fecha o aviso antes de continuar
      }

      // --- Seleciona a origem forte via clique preciso (foco + teclado) — a Iteração 5.7 trocou
      // o painel de ataque para um bottom sheet largo e centralizado (ver spec da 5.7), que agora
      // cobre visualmente o centro-inferior do mapa; um território "seguro" cuja bounding box caia
      // nessa faixa faz um clique por COORDENADA (mesmo com zoom) acertar o painel por cima em vez
      // do território (bug real de automação descoberto rodando este teste depois da 5.7). Como
      // `selectTerritoryReliably` tenta primeiro o clique preciso (imune a qualquer sobreposição
      // visual, já que não depende de coordenada de tela), ele já resolve isso sem exigir zoom.
      await selectTerritoryReliably(activePage, originId, assets, "is-selected");

      // --- Seleciona um dos alvos inimigos fracos já localizados na montagem do cenário. Confere
      // qual território realmente ficou marcado como alvo e tenta o próximo candidato da lista
      // quando não bate, em vez de travar num único alvo fixo.
      let targetId: string | undefined;
      for (const candidate of weakEnemyTargets) {
        await expect(territoryButton(activePage, candidate, assets)).toHaveClass(/is-valid-target/, { timeout: 3_000 });
        try {
          await selectTerritoryReliably(activePage, candidate, assets, "is-target");
          targetId = candidate;
          break;
        } catch {
          // Este candidato não pegou (clique capturado por um vizinho ou pelo painel de combate
          // por cima na coordenada) — tenta o próximo.
        }
      }
      if (!targetId) throw new Error(`Nenhum dos candidatos ${weakEnemyTargets.join(", ")} ficou marcado como alvo após o clique.`);

      await activePage.setViewportSize({ width: 1366, height: 768 });
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/01-1366x768-selecao-origem-destino.png");

      await expect(activePage.locator(".attack-confirm-bar")).toBeVisible();
      await expect(activePage.getByRole("button", { name: "Atacar", exact: true })).toBeEnabled({ timeout: 10_000 });
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/02-1366x768-painel-de-ataque.png");

      // Lê a cor do alvo AGORA, antes de qualquer ataque — assim que uma rolagem conquista,
      // `pendingConquest` é definido no MESMO `match:state` que já traz a nova cor, e o modal
      // bloqueante de conquista abre quase instantaneamente (antes mesmo de `readAttackResult`
      // retornar) — Radix marca todo o resto da página (o mapa inteiro) com aria-hidden="true"
      // enquanto o modal está aberto, e `getByRole`/`getByLabel` (usados por `territoryButton`),
      // por consultarem a ÁRVORE DE ACESSIBILIDADE, nunca encontram o território nessa janela.
      // Capturar a cor "antes" cedo o bastante evita depender de adivinhar quando o modal abre.
      const colorBefore = await territoryButton(activePage, targetId, assets).getAttribute("style", { timeout: 5_000 });

      const freshBeforeAttack = (await fetchMatchState(activePage, matchId)).body.match;
      const targetBefore = freshBeforeAttack.territories.find((t) => t.territoryId === targetId)!;
      await activePage.getByRole("button", { name: "Atacar", exact: true }).click({ timeout: 10_000 });

      // Captura os dados assim que aparecem (podem já ter resolvido pelo tempo do screenshot,
      // mas a captura ainda documenta a rolagem — a animação de "?" dura só 650ms).
      await activePage.waitForTimeout(120);
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/03-1366x768-dados-lancados.png");

      const firstResult = await readAttackResult(activePage);
      const expectedFirst = expectedLosses(firstResult.attackerDice, firstResult.defenderDice);
      expect(firstResult.attackerLosses).toBe(expectedFirst.attackerLosses);
      expect(firstResult.defenderLosses).toBe(expectedFirst.defenderLosses);
      expect(firstResult.defenderDice.length).toBe(Math.min(3, targetBefore.troopCount));
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/04-1366x768-resultado-e-baixas.png");

      let finalResult = firstResult;
      if (!firstResult.conquered) {
        // Estatisticamente improvável (3 dados vs 1, alvo com 1 tropa), mas ATACAR NOVAMENTE
        // cobre exatamente esse fluxo se acontecer.
        await clearAttackSelection(activePage);
        finalResult = await attackUntilConquered(activePage, matchId, originId, targetId);
      }
      expect(finalResult.conquered).toBe(true);

      // --- Conquista: modal bloqueante de movimentação obrigatória + troca de dono/cor. ---
      const conquestModal = activePage.locator(".conquest-move");
      await expect(conquestModal).toBeVisible();
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/05-1366x768-conquista.png");

      const stateDuringConquest = (await fetchMatchState(activePage, matchId)).body.match;
      const pending = stateDuringConquest.pendingConquest;
      if (!pending) throw new Error("pendingConquest já era null ao buscar o estado fresco, mesmo com o modal visível.");
      await setStepperToMax(activePage.locator(".conquest-move .troop-stepper"));
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/06-1366x768-movimentacao-pos-conquista.png");
      await activePage.getByRole("button", { name: "Confirmar" }).click({ timeout: 5_000 });
      try {
        await expect(conquestModal).not.toBeVisible({ timeout: 10_000 });
      } catch (error) {
        const noticeText = await activePage.locator(".match-notice").innerText({ timeout: 2_000 }).catch(() => "(sem aviso)");
        console.log("DEBUG modal de conquista não fechou", { pending, noticeText });
        throw error;
      }

      const afterConquest = await waitForMatchCondition(activePage, matchId, (m) => m.pendingConquest === null);
      const conqueredTerritory = afterConquest.territories.find((t) => t.territoryId === targetId)!;
      expect(conqueredTerritory.ownerId).toBe(activeId);
      const colorAfter = await territoryButton(activePage, targetId, assets).getAttribute("style", { timeout: 5_000 });
      expect(colorAfter).not.toBe(colorBefore);
      expect(afterConquest.log.some((e) => e.type === "TERRITORY_CONQUERED")).toBe(true);

      // --- Recuar: encerra a fase de ataque voluntariamente. ---
      await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT");
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/07-1366x768-remanejamento.png");

      // --- Remanejamento válido, se houver um par próprio adjacente (não garantido pela
      // distribuição aleatória; testa quando existe, sem falhar o resto do gate quando não). ---
      const afterRedeployStart = (await fetchMatchState(activePage, matchId)).body.match;
      const ownedNow = afterRedeployStart.territories.filter((t) => t.ownerId === activeId);
      let redeployed = false;
      for (const candidateOrigin of ownedNow.filter((t) => t.troopCount >= 2)) {
        const neighbors = assets.neighborsByCode.get(candidateOrigin.territoryId) ?? [];
        const ownDestination = ownedNow.find((t) => neighbors.includes(t.territoryId) && t.territoryId !== candidateOrigin.territoryId);
        if (!ownDestination) continue;
        try {
          // `selectTerritoryReliably` tenta primeiro o clique preciso (foco + teclado), imune a
          // zoom acumulado de passos anteriores (seleção de ataque, foco de câmera na conquista)
          // ter empurrado este candidato para fora da viewport — cai para zoom+coordenada só se
          // precisar, e falha alto (capturado abaixo) para tentar o próximo par candidato.
          await selectTerritoryReliably(activePage, candidateOrigin.territoryId, assets, "is-selected");
          await expect(territoryButton(activePage, ownDestination.territoryId, assets)).toHaveClass(/is-valid-target/, { timeout: 5_000 });
          await selectTerritoryReliably(activePage, ownDestination.territoryId, assets, "is-target");
        } catch {
          continue;
        }
        // Nunca é possível esvaziar a origem: o máximo do stepper é sempre troopCount - 1.
        await expect(activePage.getByRole("button", { name: `Máximo: ${candidateOrigin.troopCount - 1}` })).toBeVisible({ timeout: 5_000 });
        // Valor inicial do stepper já é 1 ao selecionar origem+destino — nenhum ajuste necessário.
        await activePage.getByRole("button", { name: "Remanejar" }).click({ timeout: 10_000 });
        redeployed = true;
        break;
      }

      if (!redeployed) {
        // Nenhum par próprio adjacente nesta distribuição aleatória específica — pula
        // remanejamento (fluxo igualmente válido e testado) em vez de falhar o gate.
        await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });
      }

      const afterTurn = await waitForMatchCondition(activePage, matchId, (m) => m.activePlayerId !== activeId);
      expect(afterTurn.phase).toBe("TURN_REINFORCEMENT");
      expect(afterTurn.turnNumber).toBeGreaterThan(state.turnNumber);

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});
