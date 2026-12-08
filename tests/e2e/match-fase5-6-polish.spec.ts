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
  expectedLosses,
  loadMapAssets,
  territoryButton,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 5, Iteração 5.6 — gate visual: evidências reais (servidor real, Postgres real, navegador
 * Playwright real) do polimento de turno (barra contextual, indicador de fases, resumo de
 * reforço, foco de câmera, dados automáticos animados, feedback de baixas, transição de
 * conquista, stepper de tropas, remanejamento, "aguarde sua vez", objetivo secreto) pedido pelo
 * usuário. Screenshots em `docs/design/reviews/fase-5-polimento/`, com os nomes exatos exigidos.
 *
 * A sequência "seleção → foco da câmera → dados → comparação → baixas → conquista → avanço"
 * pedida como vídeo curto OU sequência de imagens é coberta pelas próprias capturas nomeadas
 * (fase-ataque-selecao → foco-no-confronto → dados-automaticos-3x3 → comparacao-dos-dados →
 * resultado-e-baixas → territorio-conquistado → movimentacao-pos-conquista), na ordem em que são
 * geradas abaixo — optou-se por sequência de imagens (permitida como alternativa ao vídeo) para
 * não introduzir gravação de vídeo só para esta evidência.
 */

const EVIDENCE_DIR = "../../docs/design/reviews/fase-5-polimento";
const assets = loadMapAssets();

interface Scenario {
  rig: Rig;
  matchId: string;
  activePage: Page;
  waitingPage: Page;
  activeId: string;
  otherPlayerId: string;
  originId: string;
  targetId: string;
}

/** Monta uma partida de 2 jogadores até TURN_ATTACK, com um par origem/alvo real e adjacente
 * (a adjacência marítima/terrestre vem de uma distribuição real) — as contagens de tropas em si
 * são forçadas depois via `forceTerritoryTroopCounts` para garantir exatamente 3×3 dados nas
 * capturas, sem depender de uma distribuição aleatória calhar nisso. */
async function setUpScenario(browser: Browser, nicknames: [string, string], attempts = 5): Promise<Scenario> {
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

    const originId = state.territories.filter((t) => t.ownerId === activeId).sort((a, b) => b.troopCount - a.troopCount)[0]!.territoryId;
    const originNeighbors = assets.neighborsByCode.get(originId) ?? [];
    const targetId = state.territories.find((t) => originNeighbors.includes(t.territoryId) && t.ownerId === otherPlayerId)?.territoryId;

    if (targetId) {
      return { rig, matchId, activePage, waitingPage, activeId, otherPlayerId, originId, targetId };
    }
    await closeRig(rig);
  }
  throw new Error(`Não foi possível montar um cenário com vizinho inimigo depois de ${attempts} tentativas.`);
}

test.describe("Fase 5, Iteração 5.6 — evidências do gate visual", () => {
  test("gera as capturas obrigatórias do polimento de turno", async ({ browser }) => {
    test.setTimeout(180_000);
    const { rig, matchId, activePage, waitingPage, activeId, originId, targetId } = await setUpScenario(browser, ["Jogador Um", "Jogador Dois"]);
    try {
      await activePage.setViewportSize({ width: 1366, height: 768 });

      // 1) Resumo de novos exércitos — captura ANTES de fechar (abre sozinho ao começar o turno).
      await activePage.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });
      await expect(activePage.locator(".reinforcement-summary")).toBeVisible({ timeout: 10_000 });
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/fase-reforco-resumo.png`);

      await dismissNoticeIfPresent(activePage);
      await dismissNoticeIfPresent(waitingPage);

      // "Aguarde sua vez" — do lado de quem não está jogando, ainda na fase de reforço.
      await screenshotWithRetry(waitingPage, `${EVIDENCE_DIR}/aguarde-sua-vez.png`);

      await confirmReinforcementViaUi(activePage, matchId, assets, originId);
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
      await waitingPage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });

      // Força exatamente 4 tropas na origem (3 dados automáticos) e 3 no alvo (3 dados
      // automáticos) para a captura "dados-automaticos-3x3" — depois recarrega para o cliente
      // buscar o estado atualizado (a escrita direta no Postgres não passa pelo socket).
      await forceTerritoryTroopCounts(matchId, { [originId]: 4, [targetId]: 3 });
      await activePage.reload();
      await activePage.waitForLoadState("networkidle");
      await activePage.setViewportSize({ width: 1366, height: 768 });
      await activePage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
      await dismissNoticeIfPresent(activePage);

      // 2) Seleção de origem — captura a barra contextual pedindo a origem antes de clicar.
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/fase-ataque-selecao.png`);

      await selectTerritoryReliably(activePage, originId, assets, "is-selected");
      await expect(territoryButton(activePage, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
      await selectTerritoryReliably(activePage, targetId, assets, "is-target");

      // 3) Foco automático de câmera — espera a transição (250–400ms) terminar antes de capturar.
      await activePage.waitForTimeout(500);
      await expect(activePage.locator(".attack-confirm-bar")).toBeVisible();
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/foco-no-confronto.png`);

      // 4) Iteração 5.8: a barra de confirmação compacta não mostra mais a contagem de dados
      // (nunca mostrou seletor manual, e o mockup compacto nem inclui esse texto) — os dados
      // continuam automáticos 3×3 por baixo, só não aparecem escritos antes de atacar.
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/dados-automaticos-3x3.png`);

      const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
      await expect(attackButton).toBeEnabled({ timeout: 10_000 });
      await attackButton.click({ timeout: 10_000 });

      // Espera a rolagem "revelar" (a animação de "?" dura até ~750ms) antes de capturar a
      // comparação — sem isso a captura mostra os dados ainda piscando "?".
      // Iteração 8.3: uma rolagem que conquista não mostra card de resultado — vai direto ao avanço.
      await expect(activePage.locator(".attack-result-card").or(activePage.locator(".conquest-move"))).toBeVisible({ timeout: 5_000 });
      const result = await readAttackResult(activePage);
      const expected = expectedLosses(result.attackerDice, result.defenderDice);
      expect(result.attackerLosses).toBe(expected.attackerLosses);
      expect(result.defenderLosses).toBe(expected.defenderLosses);

      // 5) Comparação dos dados (pares alinhados, vencedor destacado) e 6) resultado/baixas.
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/comparacao-dos-dados.png`);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/resultado-e-baixas.png`);

      if (!result.conquered) {
        // 7) "Atacar novamente ou recuar" só existe quando o território NÃO foi conquistado
        // nesta rolagem (o painel já assume o fluxo de conquista automaticamente quando é).
        await expect(activePage.locator(".attack-result-card__actions")).toBeVisible({ timeout: 5_000 });
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/atacar-novamente-ou-recuar.png`);

        // A rolagem 3×3 real já foi capturada acima — para as capturas de conquista/avanço não
        // depende mais do resultado real dessa rolagem específica (com sorte ruim, a origem
        // poderia ficar com menos de 2 tropas antes de zerar um alvo de 3). Força uma resposta
        // deliberadamente favorável (origem forte, alvo fraco) só para garantir uma conquista
        // rápida e determinística nas próximas capturas — a AÇÃO de atacar continua sendo real,
        // pela interface, contra o servidor real; só o CENÁRIO de tropas é ajustado.
        // Com azar real (atacante perde os 3 dados, ~38% num 3×3) a origem fica com 1 tropa e o
        // card mostra "Sem tropas suficientes" em vez de "Atacar novamente" — ambos são estados
        // válidos; o cenário é recomposto logo abaixo de qualquer forma.
        const againButton = activePage.locator(".attack-result-card").getByRole("button", { name: "Atacar novamente" });
        if (await againButton.count()) await clearAttackSelection(activePage);
        else await expect(activePage.locator(".attack-result-card__actions")).toContainText("Sem tropas suficientes");
        await forceTerritoryTroopCounts(matchId, { [originId]: 10, [targetId]: 1 });
        await activePage.reload();
        await activePage.waitForLoadState("networkidle");
        await activePage.setViewportSize({ width: 1366, height: 768 });
        await activePage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
        await dismissNoticeIfPresent(activePage);

        let conquered = false;
        for (let attempt = 0; attempt < 10 && !conquered; attempt++) {
          await selectTerritoryReliably(activePage, originId, assets, "is-selected");
          await expect(territoryButton(activePage, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
          await selectTerritoryReliably(activePage, targetId, assets, "is-target");
          const retryAttackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
          await expect(retryAttackButton).toBeEnabled({ timeout: 10_000 });
          await retryAttackButton.click({ timeout: 10_000 });
          const again = await readAttackResult(activePage);
          conquered = again.conquered;
          if (!conquered) await clearAttackSelection(activePage);
        }
        expect(conquered).toBe(true);
      }

      // 8) Território conquistado (modal bloqueante com os dados que decidiram a conquista).
      await expect(activePage.locator(".conquest-move")).toBeVisible({ timeout: 10_000 });
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/territorio-conquistado.png`);

      // 9) Movimentação pós-conquista (stepper de tropas já visível no mesmo modal).
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/movimentacao-pos-conquista.png`);

      const pendingBefore = (await fetchMatchState(activePage, matchId)).body.match.pendingConquest!;
      await activePage.getByRole("button", { name: "Confirmar" }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.pendingConquest === null, 10_000);
      void pendingBefore;

      // 10) Fase de remanejamento.
      await activePage.getByRole("button", { name: "Recuar", exact: true }).click({ timeout: 10_000 });
      await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT", 10_000);
      await activePage.getByRole("heading", { name: "Remanejamento" }).waitFor({ timeout: 10_000 });
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/fase-remanejamento.png`);

      // 11) Objetivo secreto (casca visual — aviso de privacidade antes de revelar).
      const objectiveButton = activePage.getByRole("button", { name: /Objetivo/i });
      if (await objectiveButton.isVisible().catch(() => false)) {
        await objectiveButton.click({ timeout: 5_000 });
        await expect(activePage.getByText("Seu objetivo será revelado")).toBeVisible({ timeout: 5_000 });
        await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/objetivo-secreto.png`);
        await activePage.keyboard.press("Escape");
      }

      // 12) e 13) Responsivo — o mapa completo em cada resolução exigida.
      await activePage.setViewportSize({ width: 1920, height: 1080 });
      await activePage.waitForTimeout(200);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/responsivo-1920x1080.png`);
      await activePage.setViewportSize({ width: 1366, height: 768 });
      await activePage.waitForTimeout(200);
      await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/responsivo-1366x768.png`);

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
      void activeId;
    } finally {
      await closeRig(rig);
    }
  });
});
