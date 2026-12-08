import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  createReadyMatch,
  closeRig,
  distributeReserveOntoTerritory,
  distributeReserveAndConfirm,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  confirmReinforcementViaUi,
  fetchMatchState,
  forcePlayerObjective,
  giveAllTerritoriesTo,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  screenshotWithRetry,
  loadMapAssets,
} from "./fase5-helpers.js";

/**
 * Fase 7, Bloco 7.4 — gate real de objetivos secretos e vitória (servidor real, Postgres real,
 * navegador Playwright real). O jogo de territórios em si (distribuição inicial, reforço) é
 * jogado de verdade pela interface; o avanço até a configuração exata que satisfaz cada
 * categoria de objetivo usa o mesmo atalho de PREPARAÇÃO de cenário já estabelecido nas Fases
 * 5/6 (sobrescrever território/objetivo direto no Postgres) — a AÇÃO DECISIVA que de fato
 * verifica e declara a vitória (fim do turno do dono, clicando "Pular remanejamento") continua
 * sendo real, pela interface, contra o servidor real.
 */

const EVIDENCE_DIR = "../../docs/design/reviews/fase-7-objetivos-vitoria";
const assets = loadMapAssets();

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

  return { rig, matchId, activePage, otherPage, activeId, otherPlayerId };
}

test.describe("Fase 7 — objetivos secretos e vitória territorial (evidências do gate)", () => {
  test("painel privado (fechado → aviso → revelado → progresso → cumprido) e tela final de vitória territorial (M07)", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, activePage, otherPage, activeId, otherPlayerId } = await setUpTwoPlayerAtReinforcement(browser);

    // ── Painel privado: fechado (botão "Objetivo · Privado" no cabeçalho, modal ainda fechado) ──
    await dismissNoticeIfPresent(activePage);
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/objetivo-fechado.png`);

    // ── Aviso antes de revelar (modal aberto, objetivo ainda não revelado) ──
    await activePage.getByRole("button", { name: /^Objetivo /i }).click();
    await expect(activePage.getByText("Proteja sua estratégia")).toBeVisible({ timeout: 10_000 });
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/aviso-antes-de-revelar.png`);

    // ── Objetivo revelado (progresso inicial, bem abaixo da meta) ──
    await forcePlayerObjective(matchId, activeId, {
      objectiveId: "M07",
      targetPlayerId: null,
      individualTarget: 38,
      completed: false,
      requirements: [{ label: "Territórios controlados", current: 5, target: 38, met: false }],
    });
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);
    await activePage.getByRole("button", { name: /^Objetivo /i }).click();
    await activePage.getByRole("button", { name: "Revelar objetivo" }).click();
    await expect(activePage.getByText("Seu objetivo")).toBeVisible({ timeout: 10_000 });
    await expect(activePage.getByText("Controlar 38 territórios.")).toBeVisible();
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/objetivo-revelado.png`);

    // ── Progresso do objetivo (avançou, ainda não cumprido) ──
    await forcePlayerObjective(matchId, activeId, {
      objectiveId: "M07",
      targetPlayerId: null,
      individualTarget: 38,
      completed: false,
      requirements: [{ label: "Territórios controlados", current: 25, target: 38, met: false }],
    });
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);
    await activePage.getByRole("button", { name: /^Objetivo /i }).click();
    await activePage.getByRole("button", { name: "Revelar objetivo" }).click();
    await expect(activePage.getByText("25/38")).toBeVisible({ timeout: 10_000 });
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/progresso-do-objetivo.png`);

    // ── Privacidade real, ponta a ponta: o OUTRO jogador (autenticado como ele mesmo, via a
    // mesma rota HTTP corrigida no Bloco 7.4 — ver docs/DECISIONS.md) nunca recebe o conteúdo do
    // objetivo alheio, mesmo este já estando revelado para o próprio dono. ──
    const viewFromOther = (await fetchMatchState(otherPage, matchId)).body.match;
    expect(viewFromOther.players.find((p) => p.playerId === activeId)!.objective).toBeNull();

    // ── Objetivo cumprido (requisito já marcado como atendido, antes mesmo do fim do turno) ──
    await forcePlayerObjective(matchId, activeId, {
      objectiveId: "M07",
      targetPlayerId: null,
      individualTarget: 38,
      completed: true,
      requirements: [{ label: "Territórios controlados", current: 40, target: 38, met: true }],
    });
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);
    await activePage.getByRole("button", { name: /^Objetivo /i }).click();
    await activePage.getByRole("button", { name: "Revelar objetivo" }).click();
    const metRequirement = activePage.locator(".objective-details li.is-met");
    await expect(metRequirement).toBeVisible({ timeout: 10_000 });
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/objetivo-cumprido.png`);
    await activePage.getByRole("button", { name: "Fechar modal" }).click();

    // ── Avança de verdade pela interface até o fim do turno do dono ──
    const state = (await fetchMatchState(activePage, matchId)).body.match;
    const ownedByOther = state.territories.filter((t) => t.ownerId === otherPlayerId).map((t) => t.territoryId);
    // Dá o controle de quase todo o mapa ao dono do objetivo (deixa só 3 territórios para o
    // outro jogador, para o mapa continuar com uma aparência plausível na captura) — a meta de
    // M07 (38) é batida com folga (71 territórios no total no mapa Clássico sem Antártida).
    await giveAllTerritoriesTo(matchId, activeId, ownedByOther.slice(0, 3));
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);

    await confirmReinforcementViaUi(activePage, matchId, assets);
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
    await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT", 15_000);
    await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

    // ── Tela final de vitória (perspectiva do vencedor) ──
    await expect(activePage.getByRole("heading", { name: "Jogador Um" }).or(activePage.getByRole("heading", { name: "Jogador Dois" }))).toBeVisible({
      timeout: 15_000,
    });
    await expect(activePage.getByText("Cumpriu o objetivo secreto")).toBeVisible();
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/tela-final-vitoria.png`);

    // ── Duas resoluções obrigatórias ──
    await activePage.setViewportSize({ width: 1366, height: 768 });
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/vitoria-1366x768.png`);
    await activePage.setViewportSize({ width: 1920, height: 1080 });
    await screenshotWithRetry(activePage, `${EVIDENCE_DIR}/vitoria-1920x1080.png`);

    // ── Perspectiva do jogador derrotado (mesma tela final, outro navegador) ──
    await expect(otherPage.locator(".victory-card")).toBeVisible({ timeout: 15_000 });
    // O perdedor nunca vê o objetivo do vencedor revelado além do já previsto pela política —
    // aqui a vitória FOI por objetivo, então o texto do objetivo do vencedor aparece também
    // para quem perdeu (seção 16: revelação do vencedor-por-objetivo é pública).
    await expect(otherPage.getByText("Controlar 38 territórios.")).toBeVisible({ timeout: 10_000 });
    await screenshotWithRetry(otherPage, `${EVIDENCE_DIR}/jogador-derrotado.png`);

    // ── Reconexão depois do fim de jogo: um contexto de navegador TOTALMENTE NOVO (mesma
    // sessão de convidado, nunca o mesmo processo de página) reabre a partida já encerrada e a
    // tela final é restaurada do zero, sem precisar reproduzir nenhuma animação de transição. ──
    const reconnectedContext = await browser.newContext({ storageState: await otherPage.context().storageState() });
    const reconnectedPage = await reconnectedContext.newPage();
    await reconnectedPage.goto("/");
    await expect(reconnectedPage.locator(".victory-card")).toBeVisible({ timeout: 20_000 });
    await expect(reconnectedPage.getByRole("heading", { name: "Jogador Um" }).or(reconnectedPage.getByRole("heading", { name: "Jogador Dois" }))).toBeVisible();
    await screenshotWithRetry(reconnectedPage, `${EVIDENCE_DIR}/reconexao-partida-finalizada.png`);
    await reconnectedContext.close();

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    await closeRig(rig);
  });
});
