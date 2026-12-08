import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  createReadyMatch,
  closeRig,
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
  loadMapAssets,
  selectTerritoryReliably,
  territoryButton,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 5, Iteração 5.6 — robustez específica pedida pelo usuário além das capturas visuais:
 * clique duplo no botão Atacar não pode gerar dois ataques, `prefers-reduced-motion` precisa
 * pular a animação de rolagem, e uma reconexão no meio da animação deve restaurar o estado
 * autoritativo atual (não precisa continuar no quadro exato). Tudo contra servidor real e
 * Postgres real.
 */

const assets = loadMapAssets();

interface Scenario {
  rig: Rig;
  matchId: string;
  activePage: Page;
  originId: string;
  targetId: string;
}

async function setUpAttackReady(browser: Browser, nicknames: [string, string], attempts = 5): Promise<Scenario> {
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
    const otherPlayerId = activeId === hostId ? guestId : hostId;
    await dismissNoticeIfPresent(activePage);
    await dismissNoticeIfPresent(activeId === hostId ? guest : host);

    const originId = state.territories.filter((t) => t.ownerId === activeId).sort((a, b) => b.troopCount - a.troopCount)[0]!.territoryId;
    const originNeighbors = assets.neighborsByCode.get(originId) ?? [];
    const targetId = state.territories.find((t) => originNeighbors.includes(t.territoryId) && t.ownerId === otherPlayerId)?.territoryId;
    if (!targetId) { await closeRig(rig); continue; }

    await confirmReinforcementViaUi(activePage, matchId, assets, originId);
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
    return { rig, matchId, activePage, originId, targetId };
  }
  throw new Error(`Não foi possível montar um cenário atacável depois de ${attempts} tentativas.`);
}

test.describe("Fase 5, Iteração 5.6 — robustez de interação e conexão", () => {
  test("clique duplo em ATACAR não dispara dois ataques", async ({ browser }) => {
    test.setTimeout(60_000);
    const { rig, matchId, activePage, originId, targetId } = await setUpAttackReady(browser, ["Jogador Um", "Jogador Dois"]);
    try {
      const before = (await fetchMatchState(activePage, matchId)).body.match;
      await selectTerritoryReliably(activePage, originId, assets, "is-selected");
      await expect(territoryButton(activePage, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
      await selectTerritoryReliably(activePage, targetId, assets, "is-target");

      const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
      await expect(attackButton).toBeEnabled({ timeout: 10_000 });
      // Dois cliques de propósito, de volta, sem esperar a resposta do primeiro — o botão
      // precisa desabilitar (attackPending) assim que o primeiro clique dispara, então o
      // segundo clique do Playwright ainda alcança o DOM mas não deveria emitir uma segunda
      // ação (o clique num botão disabled não dispara onClick no React).
      await Promise.all([attackButton.click({ timeout: 5_000 }), attackButton.click({ timeout: 5_000 }).catch(() => undefined)]);

      await readAttackResult(activePage);
      const after = (await fetchMatchState(activePage, matchId)).body.match;
      // Uma única rolagem soma exatamente 1 na revisão (uma ação aplicada), nunca 2.
      expect(after.revision).toBe(before.revision + 1);
    } finally {
      await closeRig(rig);
    }
  });

  test("prefers-reduced-motion pula a animação de rolagem dos dados", async ({ browser }) => {
    test.setTimeout(60_000);
    const { rig, matchId, activePage, originId, targetId } = await setUpAttackReady(browser, ["Jogador Um", "Jogador Dois"]);
    try {
      await activePage.emulateMedia({ reducedMotion: "reduce" });
      await selectTerritoryReliably(activePage, originId, assets, "is-selected");
      await expect(territoryButton(activePage, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
      await selectTerritoryReliably(activePage, targetId, assets, "is-target");

      const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
      await expect(attackButton).toBeEnabled({ timeout: 10_000 });
      await attackButton.click({ timeout: 10_000 });

      // Com reduced motion, o resultado real já deve estar visível de imediato — nunca deveria
      // aparecer a classe `is-rolling` (dados piscando "?"), nem por um instante.
      const sawRolling = await activePage.locator(".attack-roll-indicator").isVisible({ timeout: 500 }).catch(() => false);
      expect(sawRolling).toBe(false);
      const result = await readAttackResult(activePage);
      expect(result.attackerDice.length).toBeGreaterThan(0);
    } finally {
      await closeRig(rig);
    }
  });

  test("reconexão no meio da animação restaura o estado autoritativo atual, não o quadro exato", async ({ browser }) => {
    test.setTimeout(60_000);
    const { rig, matchId, activePage, originId, targetId } = await setUpAttackReady(browser, ["Jogador Um", "Jogador Dois"]);
    try {
      // Garante uma rolagem sem conquista (alvo com bastante tropa) para ter certeza de que o
      // AttackPanel comum (não o modal de conquista) é o que precisa sobreviver à reconexão.
      await forceTerritoryTroopCounts(matchId, { [targetId]: 3 });
      await activePage.reload();
      await activePage.waitForLoadState("networkidle");
      await activePage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
      await dismissNoticeIfPresent(activePage);

      await selectTerritoryReliably(activePage, originId, assets, "is-selected");
      await expect(territoryButton(activePage, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
      await selectTerritoryReliably(activePage, targetId, assets, "is-target");
      const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
      await expect(attackButton).toBeEnabled({ timeout: 10_000 });
      await attackButton.click({ timeout: 10_000 });

      // Derruba a rede JÁ NO MEIO da janela de animação (a rolagem "?" dura ~750ms no cliente,
      // mas o resultado autoritativo já chegou do servidor antes disso) e reconecta logo depois.
      await activePage.waitForTimeout(150);
      await activePage.context().setOffline(true);
      await activePage.waitForTimeout(1_000);
      await activePage.context().setOffline(false);

      // Não precisa continuar exatamente na animação — só precisa restaurar o estado real e
      // continuar utilizável (o painel de resultado, já resolvido, precisa estar visível).
      await expect(activePage.locator(".attack-result-card")).toBeVisible({ timeout: 15_000 });
      const result = await readAttackResult(activePage);
      const state = (await fetchMatchState(activePage, matchId)).body.match;
      expect(state.revision).toBeGreaterThanOrEqual(1);
      expect(result.attackerDice.length).toBeGreaterThan(0);
    } finally {
      await closeRig(rig);
    }
  });
});
