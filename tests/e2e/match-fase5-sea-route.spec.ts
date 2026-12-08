import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  createReadyMatch,
  closeRig,
  selectTerritoryReliably,
  resetMapZoom,
  distributeReserveOntoTerritory,
  distributeReserveAndConfirm,
  dismissNoticeIfPresent,
  confirmReinforcementViaUi,
  fetchMatchState,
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
 * Fase 5 — gate: ataque por conexão marítima Brasil ↔ África (2 jogadores), com backend real
 * (Fastify + Socket.IO + Postgres) e mapa real (content/maps/classic).
 *
 * BRA e WAF (África Ocidental) são a ponte marítima "flagship" destacada desde a Fase 4. A
 * distribuição inicial é aleatória, então nem toda rodada os separa entre os dois jogadores —
 * por isso a montagem tenta partidas novas até conseguir esse cenário específico, em vez de
 * manipular o banco (a ADJACÊNCIA marítima em si, o ponto central deste teste, precisa
 * continuar vindo de uma distribuição real, não de um atalho).
 */

const assets = loadMapAssets();

interface SeaRouteScenario {
  rig: Rig;
  matchId: string;
  activePage: Page;
  activeId: string;
  otherPlayerId: string;
  originId: string;
  targetId: string;
}

async function setUpSeaRouteScenario(browser: Browser, nicknames: [string, string], attempts = 8): Promise<SeaRouteScenario> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true });
    const [host, guest] = rig.pages as [Page, Page];
    await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
    const matchId = await readMatchIdFromUrlOrStorage(host);

    const initialState = (await fetchMatchState(host, matchId)).body.match;
    const bra = initialState.territories.find((t) => t.territoryId === "BRA")!;
    const waf = initialState.territories.find((t) => t.territoryId === "WAF")!;
    if (!bra.ownerId || !waf.ownerId || bra.ownerId === waf.ownerId) {
      await closeRig(rig);
      continue;
    }

    const hostId = initialState.players.find((p) => p.nickname === nicknames[0])!.playerId;
    const guestId = initialState.players.find((p) => p.nickname === nicknames[1])!.playerId;
    // turnOrder[0] é sempre quem ativa o primeiro turno (seção 7) — como BRA e WAF já estão
    // confirmados em jogadores diferentes, quem for ativo primeiro necessariamente é dono de
    // UM dos dois, e esse vira a origem do ataque. Só essa pessoa precisa da reserva toda
    // empilhada especificamente ali (a força do ALVO não importa para verificar a adjacência
    // marítima em si); a outra pessoa distribui do jeito normal, em qualquer território.
    const firstActiveId = initialState.turnOrder[0]!;
    const originId = bra.ownerId === firstActiveId ? "BRA" : "WAF";
    const firstActivePage = firstActiveId === hostId ? host : guest;
    const otherDistPage = firstActiveId === hostId ? guest : host;
    await distributeReserveOntoTerritory(firstActivePage, originId, assets);
    await distributeReserveAndConfirm(otherDistPage);

    const afterDist = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
    const activeId = afterDist.activePlayerId!;
    const activePage = activeId === hostId ? host : guest;
    const waitingPage = activeId === hostId ? guest : host;
    await dismissNoticeIfPresent(activePage);
    await dismissNoticeIfPresent(waitingPage);

    const targetId = originId === "BRA" ? "WAF" : "BRA";
    const otherPlayerId = activeId === hostId ? guestId : hostId;

    try {
      await activePage.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });
      await confirmReinforcementViaUi(activePage, matchId, assets, originId);
    } catch {
      await closeRig(rig);
      continue;
    }
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK");
    await waitingPage.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });

    return { rig, matchId, activePage, activeId, otherPlayerId, originId, targetId };
  }
  throw new Error(`Não foi possível montar um cenário com BRA e WAF em jogadores diferentes depois de ${attempts} tentativas.`);
}

test.describe("Fase 5 — ataque por conexão marítima (2 jogadores)", () => {
  test("ataque real pela ponte marítima Brasil ↔ África Ocidental", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, activePage, originId, targetId } = await setUpSeaRouteScenario(browser, ["Jogador Um", "Jogador Dois"]);
    try {
      // O zoom aplicado durante `distributeReserveOntoTerritory` (empilhar a reserva na origem)
      // é estado do cliente e persiste até a fase de ataque — desfaz esse zoom antes de contar
      // com cliques por coordenada de novo, senão o território OPOSTO pode ficar fora da área
      // visível ou com bounding box que não corresponde mais à posição real na tela.
      await resetMapZoom(activePage);

      // `clickTerritory` já usa o clique preciso (foco + teclado) para WAF, que é conhecidamente
      // côncavo o bastante para o clique por coordenada capturar sistematicamente um vizinho
      // (ver `CONCAVE_TERRITORY_CODES` em fase5-helpers.ts) — mas ainda assim verifica o
      // resultado aqui, porque um misclique durante a seleção de ORIGEM em TURN_ATTACK "envenena"
      // a seleção (o território pretendido pode virar não-interativo por não ser vizinho válido
      // da seleção errada), então é melhor falhar alto e claro do que seguir com o alvo errado.
      await selectTerritoryReliably(activePage, originId, assets, "is-selected");
      const originSelected = await territoryButton(activePage, originId, assets)
        .evaluate((el) => el.classList.contains("is-selected"), undefined, { timeout: 3_000 })
        .catch(() => false);
      if (!originSelected) throw new Error(`Não foi possível selecionar ${originId} como origem (clique capturado por um vizinho).`);

      await expect(territoryButton(activePage, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
      // Confirma que a rota é mesmo a ponte marítima destacada (classe .is-flagship na linha
      // desenhada entre os dois territórios), não uma coincidência de adjacência terrestre.
      await expect(activePage.locator('[data-route-key="BRA|WAF"] .is-flagship')).toHaveCount(1);

      await selectTerritoryReliably(activePage, targetId, assets, "is-target");
      const targetSelected = await territoryButton(activePage, targetId, assets)
        .evaluate((el) => el.classList.contains("is-target"), undefined, { timeout: 3_000 })
        .catch(() => false);
      if (!targetSelected) throw new Error(`Não foi possível selecionar ${targetId} como alvo (clique capturado por um vizinho).`);
      await expect(activePage.locator(".attack-confirm-bar")).toBeVisible();

      await activePage.setViewportSize({ width: 1920, height: 1080 });
      await screenshotWithRetry(activePage, "../../docs/design/reviews/fase-5/09-1920x1080-ataque-maritimo-brasil-africa.png");

      const freshBefore = (await fetchMatchState(activePage, matchId)).body.match;
      const origin = freshBefore.territories.find((t) => t.territoryId === originId)!;
      const target = freshBefore.territories.find((t) => t.territoryId === targetId)!;
      const attackerDiceCount = Math.min(3, origin.troopCount - 1);
      const attackButton = activePage.getByRole("button", { name: "Atacar", exact: true });
      await expect(attackButton).toBeEnabled({ timeout: 10_000 });
      await attackButton.click({ timeout: 10_000 });

      const result = await readAttackResult(activePage);
      const expected = expectedLosses(result.attackerDice, result.defenderDice);
      expect(result.attackerLosses).toBe(expected.attackerLosses);
      expect(result.defenderLosses).toBe(expected.defenderLosses);
      expect(result.attackerDice.length).toBe(attackerDiceCount);
      expect(result.defenderDice.length).toBe(Math.min(3, target.troopCount));

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});
