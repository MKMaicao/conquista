import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  createReadyMatch,
  closeRig,
  clickTerritory,
  distributeReserveOntoTerritory,
  distributeReserveAndConfirm,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  readAttackResult,
  expectedLosses,
  loadMapAssets,
  territoryButton,
  setStepperValue,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 5 — gate: AFK real (o jogador simplesmente não age dentro do prazo do turno) e a garantia
 * de que os territórios de um jogador AFK continuam defendendo normalmente — com backend real
 * (Fastify + Socket.IO + Postgres), servidor real e o cronômetro de turno de verdade (não
 * simulado): a menor duração exposta na interface (2 minutos) é usada, e o teste realmente
 * espera esse tempo passar sem que o jogador ativo toque em nada, exatamente como aconteceria
 * numa partida real com alguém que travou ou saiu.
 */

const assets = loadMapAssets();

interface AfkScenario {
  rig: Rig;
  matchId: string;
  idlePage: Page;
  idleId: string;
  attackerPage: Page;
  attackerId: string;
  attackerOriginId: string;
  idleNeighborTargets: string[];
}

/** Monta uma partida real de 2 jogadores até TURN_REINFORCEMENT, com a origem do jogador ATIVO
 * (que vai ficar de propósito ausente) empilhada num território "seguro" e a origem do OUTRO
 * jogador escolhida de forma que tenha ao menos um vizinho pertencente ao jogador ausente — sem
 * isso não haveria como o segundo jogador atacar o primeiro depois do AFK. Como a adjacência
 * entre os dois jogadores depende da distribuição aleatória, tenta de novo com uma partida nova
 * quando não houver nenhum vizinho assim. */
async function setUpAfkScenario(browser: Browser, nicknames: [string, string], attempts = 5): Promise<AfkScenario> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const rig = await createReadyMatch(browser, nicknames, { turnDurationSeconds: 120 });
    const [host, guest] = rig.pages as [Page, Page];
    await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
    const matchId = await readMatchIdFromUrlOrStorage(host);

    const initialState = (await fetchMatchState(host, matchId)).body.match;
    const hostId = initialState.players.find((p) => p.nickname === nicknames[0])!.playerId;
    const guestId = initialState.players.find((p) => p.nickname === nicknames[1])!.playerId;
    const firstActiveId = initialState.turnOrder[0]!;
    const idleId = firstActiveId;
    const attackerId = idleId === hostId ? guestId : hostId;
    const idlePage = idleId === hostId ? host : guest;
    const attackerPage = idleId === hostId ? guest : host;

    const idleOrigin = pickSafeOriginCandidate(
      initialState.territories.filter((t) => t.ownerId === idleId).map((t) => t.territoryId),
    );
    await distributeReserveOntoTerritory(idlePage, idleOrigin, assets);

    const attackerOwnedIds = initialState.territories.filter((t) => t.ownerId === attackerId).map((t) => t.territoryId);
    const attackerOrigin = attackerOwnedIds.find((id) => (assets.neighborsByCode.get(id) ?? []).some(
      (n) => initialState.territories.find((t) => t.territoryId === n)?.ownerId === idleId,
    ));
    if (!attackerOrigin) {
      await distributeReserveAndConfirm(attackerPage);
      await closeRig(rig);
      continue;
    }
    await distributeReserveOntoTerritory(attackerPage, attackerOrigin, assets);

    const state = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
    if (state.activePlayerId !== idleId) {
      // A distribuição terminou e quem ficou ativo primeiro não é quem deveria ficar ausente
      // (pode acontecer se `beginTurnFor` pular alguém eliminado/AFK — não deveria nesta fase,
      // mas por segurança recomeça em vez de assumir).
      await closeRig(rig);
      continue;
    }
    await dismissNoticeIfPresent(idlePage);
    await dismissNoticeIfPresent(attackerPage);

    const idleNeighborTargets = (assets.neighborsByCode.get(attackerOrigin) ?? []).filter(
      (n) => state.territories.find((t) => t.territoryId === n)?.ownerId === idleId,
    );
    return { rig, matchId, idlePage, idleId, attackerPage, attackerId, attackerOriginId: attackerOrigin, idleNeighborTargets };
  }
  throw new Error(`Não foi possível montar um cenário de AFK com adjacência real depois de ${attempts} tentativas.`);
}

test.describe("Fase 5 — AFK em tempo real", () => {
  test("jogador ausente é marcado AFK pelo cronômetro real e seus territórios continuam defendendo normalmente", async ({ browser }) => {
    test.setTimeout(240_000);
    const { rig, matchId, idlePage, idleId, attackerPage, attackerId, attackerOriginId, idleNeighborTargets } =
      await setUpAfkScenario(browser, ["Jogador Ausente", "Jogador Atento"]);
    try {
      // O jogador ativo (idlePage) simplesmente não faz nada — sem colocar reforço, sem
      // confirmar. O cronômetro real do turno (2 minutos, o menor exposto na interface) precisa
      // mesmo expirar; o teste espera até 130s reais por isso, sem simular o timeout.
      const afterTimeout = await waitForMatchCondition(
        attackerPage,
        matchId,
        (m) => m.activePlayerId === attackerId,
        130_000,
      );
      expect(afterTimeout.players.find((p) => p.playerId === idleId)!.status).toBe("AFK");
      expect(afterTimeout.log.some((entry) => entry.type === "TURN_TIMEOUT")).toBe(true);

      // Agora é a vez do jogador atento: reforça e ataca um território do jogador AFK, igual a
      // um ataque normal — a defesa deve continuar automática, com o número máximo de dados
      // permitido pelas tropas do defensor, exatamente como se o dono estivesse jogando.
      await attackerPage.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });
      // O resumo de novos exércitos (Iteração 5.6) abre automaticamente assim que o turno do
      // jogador atento começa — sem fechar, ele sobrepõe o painel de reforço, e `.fill()` sem
      // timeout explícito (linha abaixo) trava esperando o campo ficar "acionável" até o
      // test.setTimeout inteiro estourar, em vez de falhar rápido e claro.
      await dismissNoticeIfPresent(attackerPage);
      const beforeReinforcement = (await fetchMatchState(attackerPage, matchId)).body.match;
      const attackerSelf = beforeReinforcement.players.find((p) => p.playerId === attackerId)!;
      if (attackerSelf.troopsToPlace > 0) {
        await clickTerritory(attackerPage, attackerOriginId, assets);
        await setStepperValue(attackerPage.locator(".troop-stepper"), attackerSelf.troopsToPlace);
        await attackerPage.getByRole("button", { name: "Posicionar" }).click({ timeout: 10_000 });
        await waitForMatchCondition(attackerPage, matchId, (m) => m.players.find((p) => p.playerId === attackerId)!.troopsToPlace === 0, 10_000);
      }
      await attackerPage.getByRole("button", { name: "Confirmar reforço" }).click({ timeout: 10_000 });
      await waitForMatchCondition(attackerPage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);

      let targetId: string | null = null;
      for (const candidate of idleNeighborTargets) {
        await clickTerritory(attackerPage, attackerOriginId, assets);
        const isValidTarget = await territoryButton(attackerPage, candidate, assets)
          .evaluate((el) => el.classList.contains("is-valid-target"), undefined, { timeout: 5_000 })
          .catch(() => false);
        if (!isValidTarget) continue;
        await clickTerritory(attackerPage, candidate, assets);
        const selected = await territoryButton(attackerPage, candidate, assets)
          .evaluate((el) => el.classList.contains("is-target"), undefined, { timeout: 3_000 })
          .catch(() => false);
        if (selected) { targetId = candidate; break; }
      }
      if (!targetId) throw new Error("Nenhum território do jogador AFK ficou selecionável como alvo.");

      const beforeAttack = (await fetchMatchState(attackerPage, matchId)).body.match;
      const target = beforeAttack.territories.find((t) => t.territoryId === targetId)!;
      const origin = beforeAttack.territories.find((t) => t.territoryId === attackerOriginId)!;
      // Iteração 5.5: a quantidade de dados não é mais escolhida pelo cliente — o servidor
      // sempre usa o máximo automático a partir das tropas reais no momento do ataque.
      const attackerDiceCount = Math.min(3, origin.troopCount - 1);
      const attackButton = attackerPage.getByRole("button", { name: "Atacar", exact: true });
      await expect(attackButton).toBeEnabled({ timeout: 10_000 });
      await attackButton.click({ timeout: 10_000 });

      const result = await readAttackResult(attackerPage);
      // A defesa automática usa sempre o MÁXIMO de dados permitido pelas tropas do defensor
      // (até 3) — isso não depende do dono estar "jogando" ou AFK, é sempre calculado a partir
      // da contagem de tropas do território, exatamente o que este teste confirma na prática.
      expect(result.defenderDice.length).toBe(Math.min(3, target.troopCount));
      expect(result.attackerDice).toHaveLength(attackerDiceCount);
      const expected = expectedLosses(result.attackerDice, result.defenderDice);
      expect(result.attackerLosses).toBe(expected.attackerLosses);
      expect(result.defenderLosses).toBe(expected.defenderLosses);

      expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    } finally {
      await closeRig(rig);
    }
  });
});
