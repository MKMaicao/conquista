import { test, expect, type Page, type Browser } from "@playwright/test";
import {
  setUpPlayers,
  setIdentity,
  createRoom,
  joinByCode,
  markReadyAndStart,
  waitForMatchScreen,
  closeRig,
  spreadReserveAndConfirm,
  dismissNoticeIfPresent,
  confirmReinforcementViaUi,
  fetchMatchState,
  forcePlayerObjective,
  giveAllTerritoriesTo,
  forceEliminatedPlayer,
  forceTerritoryTroopCounts,
  transferAllTerritoriesExcept,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  selectTerritoryReliably,
  setStepperToMax,
  territoryButton,
  loadMapAssets,
} from "./fase5-helpers.js";

/**
 * Fase 7, Bloco 7.4 — demais categorias de vitória exigidas pela auditoria: composta, por
 * continente, Dominação sustentada, eliminação total e as duas variantes de M09 (pessoal e
 * alternativa). Mesmo princípio das demais suítes: a configuração do tabuleiro usa o atalho de
 * PREPARAÇÃO já estabelecido (sobrescrever território/objetivo direto no Postgres); a AÇÃO
 * DECISIVA que de fato verifica/declara a vitória é sempre real, pela interface, contra o
 * servidor real — inclusive o combate de eliminação, que usa ataques reais (nunca forjados) até
 * conquistar o último território do alvo.
 */

const assets = loadMapAssets();

async function setUpAtReinforcement(browser: Browser, nicknames: string[], options: { victoryMode?: "SECRET_OBJECTIVES" | "DOMINATION" } = {}) {
  // Não usa `createReadyMatch` quando precisa mudar `victoryMode`: aquele atalho já inicia a
  // partida (e some com "Abrir configurações da sala", botão só do lobby) antes de devolver o
  // controle — o modo de vitória tem que ser escolhido ANTES de "Jogar agora".
  const rig = await setUpPlayers(browser, nicknames);
  const host = rig.pages[0]!;
  await setIdentity(host, nicknames[0]!);
  const roomCode = await createRoom(host);
  for (let i = 1; i < nicknames.length; i++) {
    await setIdentity(rig.pages[i]!, nicknames[i]!);
    await joinByCode(rig.pages[i]!, roomCode);
  }
  // Um único ciclo de abrir/fechar o modal de configurações para os dois ajustes — abrir e
  // fechar duas vezes em sequência arriscou uma corrida com a animação do modal (Framer Motion)
  // e deixava "Jogar agora" sem habilitar depois.
  await host.getByRole("button", { name: "Abrir configurações da sala" }).click();
  await host.getByLabel("Duração do turno").selectOption("300");
  // Cada mudança de configuração manda `expectedRevision` com a revisão LOCAL da sala no
  // momento do clique (ver `lobby-room.tsx`) — disparar a segunda mudança antes do broadcast da
  // primeira voltar usaria uma revisão já desatualizada e seria descartada silenciosamente pelo
  // servidor (STALE_REVISION). Espera o valor confirmado (reflete o estado autoritativo, não só
  // o DOM) antes de seguir para o próximo campo.
  await expect(host.getByLabel("Duração do turno")).toHaveValue("300", { timeout: 10_000 });
  if (options.victoryMode) {
    await host.getByLabel("Modo de vitória").selectOption(options.victoryMode);
    await expect(host.getByLabel("Modo de vitória")).toHaveValue(options.victoryMode, { timeout: 10_000 });
  }
  await host.getByRole("button", { name: "Fechar modal" }).click();
  await expect(host.getByRole("button", { name: "Fechar modal" })).toHaveCount(0);

  await markReadyAndStart(host, rig.pages, nicknames);
  for (const p of rig.pages) await waitForMatchScreen(p);

  await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
  const matchId = await readMatchIdFromUrlOrStorage(host);
  const initial = (await fetchMatchState(host, matchId)).body.match;

  const pageByPlayerId = new Map<string, Page>();
  const idByNickname = new Map<string, string>();
  for (let i = 0; i < rig.pages.length; i++) {
    const player = initial.players.find((p) => p.nickname === nicknames[i])!;
    pageByPlayerId.set(player.playerId, rig.pages[i]!);
    idByNickname.set(nicknames[i]!, player.playerId);
  }
  for (let i = 0; i < rig.pages.length; i++) {
    const playerId = idByNickname.get(nicknames[i]!)!;
    await spreadReserveAndConfirm(rig.pages[i]!, matchId, playerId, assets);
  }
  const afterDistribution = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT", 20_000);
  return { rig, matchId, pageByPlayerId, idByNickname, afterDistribution };
}

/** Avança o jogador ativo da fase de reforço real até TURN_REDEPLOYMENT (confirma reforço,
 * recua sem atacar) — ponto comum a todos os cenários de objetivo/Dominação desta suíte. */
async function advanceActiveToRedeployment(activePage: Page, matchId: string) {
  await confirmReinforcementViaUi(activePage, matchId, assets);
  await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
  await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
  await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT", 15_000);
}

/** Ataca de verdade, repetindo com tropas forçadas (10 contra 1) até conquistar — mesmo padrão
 * de retry já estabelecido em `match-fase6-cards.spec.ts` (a rolagem é real e aleatória; nem
 * sempre conquista no primeiro dado). */
async function attackUntilConquered(page: Page, matchId: string, originId: string, targetId: string, maxAttempts = 15): Promise<void> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await forceTerritoryTroopCounts(matchId, { [originId]: 10, [targetId]: 1 });
    await page.reload();
    await dismissNoticeIfPresent(page);
    await selectTerritoryReliably(page, originId, assets, "is-selected");
    await expect(territoryButton(page, targetId, assets)).toHaveClass(/is-valid-target/, { timeout: 10_000 });
    await selectTerritoryReliably(page, targetId, assets, "is-target");
    const attackButton = page.getByRole("button", { name: "Atacar", exact: true });
    await expect(attackButton).toBeEnabled({ timeout: 10_000 });
    await attackButton.click({ timeout: 10_000 });
    const conquered = await waitForMatchCondition(
      page,
      matchId,
      (m) => m.pendingConquest !== null || m.phase === "GAME_OVER" || m.territories.find((t) => t.territoryId === targetId)?.ownerId === m.activePlayerId,
      10_000,
    )
      .then(() => true)
      .catch(() => false);
    if (conquered) return;
  }
  throw new Error(`Não conquistou ${targetId} depois de ${maxAttempts} tentativas.`);
}

/** Reduz `defenderId` a um único território (adjacente a algum território de `attackerId`,
 * garantido por construção — depois da transferência, TODOS os outros territórios do mapa
 * pertencem ao atacante) e ataca de verdade até eliminá-lo. */
async function eliminateViaRealAttack(page: Page, matchId: string, attackerId: string, defenderId: string): Promise<void> {
  const state = (await fetchMatchState(page, matchId)).body.match;
  const defenderTerritories = state.territories.filter((t) => t.ownerId === defenderId).map((t) => t.territoryId);

  // Tenta cada território do defensor como "última posição", e cada um dos seus vizinhos como
  // origem, até achar uma combinação clicável de verdade — alguns territórios pequenos/côncavos
  // têm problema conhecido de precisão de clique (ver `selectTerritoryReliably`), então a
  // combinação ideal não é sempre a primeira.
  let lastError: unknown;
  for (const lastStand of defenderTerritories) {
    const neighborIds = assets.neighborsByCode.get(lastStand) ?? [];
    for (const originId of neighborIds) {
      try {
        await transferAllTerritoriesExcept(matchId, defenderId, attackerId, [lastStand]);
        await attackUntilConquered(page, matchId, originId, lastStand);
        return;
      } catch (error) {
        lastError = error;
      }
    }
  }
  throw lastError ?? new Error(`Nenhum território de ${defenderId} tinha um vizinho clicável para servir de origem.`);
}

test.describe("Fase 7 — demais categorias de vitória (composta, continente, Dominação, eliminação)", () => {
  test("vitória composta (M08: territórios + tropas mínimas) ao fim do turno do dono", async ({ browser }) => {
    test.setTimeout(90_000);
    const { rig, matchId, pageByPlayerId, afterDistribution } = await setUpAtReinforcement(browser, ["Comandante A", "Comandante B"]);
    const activeId = afterDistribution.activePlayerId!;
    const otherId = afterDistribution.players.find((p) => p.playerId !== activeId)!.playerId;
    const activePage = pageByPlayerId.get(activeId)!;

    // M08: contagem de territórios + ao menos 2 tropas em CADA — `giveAllTerritoriesTo` já
    // deixa troopCount 3 em tudo que transfere, satisfazendo o mínimo automaticamente.
    const otherOwned = afterDistribution.territories.filter((t) => t.ownerId === otherId).map((t) => t.territoryId);
    await giveAllTerritoriesTo(matchId, activeId, otherOwned.slice(0, 3));
    await forcePlayerObjective(matchId, activeId, {
      objectiveId: "M08",
      targetPlayerId: null,
      individualTarget: 26,
      completed: false,
      requirements: [],
    });
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);

    await advanceActiveToRedeployment(activePage, matchId);
    await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

    const final = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 15_000);
    expect(final.winnerId).toBe(activeId);
    expect(final.victoryReason).toBe("OBJECTIVE");
    expect(final.winningObjectiveId).toBe("M08");

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    await closeRig(rig);
  });

  test("vitória por continentes (M01: Ásia + América do Sul) ao fim do turno do dono", async ({ browser }) => {
    test.setTimeout(90_000);
    const { rig, matchId, pageByPlayerId, afterDistribution } = await setUpAtReinforcement(browser, ["Comandante A", "Comandante B"]);
    const activeId = afterDistribution.activePlayerId!;
    const activePage = pageByPlayerId.get(activeId)!;

    // M01 não tem meta numérica — só precisa controlar os DOIS continentes inteiros. Dar todo
    // o mapa ao dono do objetivo garante isso trivialmente contra o avaliador real.
    await giveAllTerritoriesTo(matchId, activeId);
    await forcePlayerObjective(matchId, activeId, {
      objectiveId: "M01",
      targetPlayerId: null,
      individualTarget: null,
      completed: false,
      requirements: [],
    });
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);

    await advanceActiveToRedeployment(activePage, matchId);
    await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

    const final = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 15_000);
    expect(final.winnerId).toBe(activeId);
    expect(final.victoryReason).toBe("OBJECTIVE");
    expect(final.winningObjectiveId).toBe("M01");
    await expect(activePage.getByText("Controlar Ásia e América do Sul.")).toBeVisible({ timeout: 10_000 });

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    await closeRig(rig);
  });

  test("Dominação sustentada: declarada no início do turno seguinte, não no do próprio dominante", async ({ browser }) => {
    test.setTimeout(90_000);
    const { rig, matchId, pageByPlayerId, afterDistribution } = await setUpAtReinforcement(browser, ["Comandante A", "Comandante B"], {
      victoryMode: "DOMINATION",
    });
    const activeId = afterDistribution.activePlayerId!;
    const activePage = pageByPlayerId.get(activeId)!;

    // ≥60% do mapa Clássico sem Antártida (71 territórios) = 43. Dar tudo ao ativo garante isso
    // com folga; a verificação roda no início do turno do PRÓXIMO jogador (seção 15), nunca no
    // do próprio dominante — por isso o fim de turno aqui é o do jogador ativo, não de quem vai
    // efetivamente ganhar (o mesmo jogador, neste caso de 2 jogadores).
    await giveAllTerritoriesTo(matchId, activeId);
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);

    await advanceActiveToRedeployment(activePage, matchId);
    await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

    const final = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 15_000);
    expect(final.winnerId).toBe(activeId);
    expect(final.victoryReason).toBe("DOMINATION");
    expect(final.winningObjectiveId).toBeNull();
    await expect(activePage.getByText("Dominação do mapa")).toBeVisible({ timeout: 10_000 });
    // Dominação nunca revela nenhum objetivo, mesmo o do próprio vencedor, na tela final.
    await expect(activePage.locator(".victory-objective")).toHaveCount(0);

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    await closeRig(rig);
  });

  test("eliminação total dos adversários: vitória imediata por ataque real, sem esperar o fim do turno", async ({ browser }) => {
    test.setTimeout(90_000);
    const { rig, matchId, pageByPlayerId, afterDistribution } = await setUpAtReinforcement(browser, ["Comandante A", "Comandante B"]);
    const activeId = afterDistribution.activePlayerId!;
    const otherId = afterDistribution.players.find((p) => p.playerId !== activeId)!.playerId;
    const activePage = pageByPlayerId.get(activeId)!;

    await confirmReinforcementViaUi(activePage, matchId, assets);
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);

    await eliminateViaRealAttack(activePage, matchId, activeId, otherId);

    const final = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 20_000);
    expect(final.winnerId).toBe(activeId);
    expect(final.victoryReason).toBe("ELIMINATION");
    await expect(activePage.getByText("Eliminou todos os adversários")).toBeVisible({ timeout: 10_000 });

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    await closeRig(rig);
  });

  test("M09 (eliminação pessoal): vitória ao fim do turno do dono, só quando ELE MESMO eliminou o rival indicado", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, pageByPlayerId, afterDistribution } = await setUpAtReinforcement(browser, ["Comandante A", "Comandante B", "Comandante C"]);
    const activeId = afterDistribution.activePlayerId!;
    const [targetId, bystanderId] = afterDistribution.players.map((p) => p.playerId).filter((id) => id !== activeId);
    const activePage = pageByPlayerId.get(activeId)!;

    await forcePlayerObjective(matchId, activeId, {
      objectiveId: "M09",
      targetPlayerId: targetId!,
      individualTarget: 38,
      completed: false,
      requirements: [],
    });
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);

    await confirmReinforcementViaUi(activePage, matchId, assets);
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);

    // Com 3 jogadores vivos, eliminar só o alvo NÃO aciona a eliminação total (ver
    // `checkForGameOver` — só dispara com 1 jogador restante) — o terceiro continua de pé,
    // então a única vitória possível aqui é a de M09 no fim do turno do próprio dono.
    await eliminateViaRealAttack(activePage, matchId, activeId, targetId!);

    // A conquista do último território do alvo abre o avanço obrigatório (mesmo em partidas de
    // 3+ jogadores, onde a eliminação de UM rival nunca é, sozinha, o fim de jogo) — confirma
    // pelo controle real, mesmo padrão de `match-fase5-combat.spec.ts`.
    await expect(activePage.locator(".conquest-move")).toBeVisible({ timeout: 10_000 });
    await setStepperToMax(activePage.locator(".conquest-move .troop-stepper"));
    await activePage.getByRole("button", { name: "Confirmar" }).click({ timeout: 5_000 });
    await waitForMatchCondition(activePage, matchId, (m) => m.pendingConquest === null, 10_000);

    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
    await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
    await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT", 15_000);
    await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

    const final = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 15_000);
    expect(final.winnerId).toBe(activeId);
    expect(final.victoryReason).toBe("OBJECTIVE");
    expect(final.winningObjectiveId).toBe("M09");
    const target = final.players.find((p) => p.playerId === targetId)!;
    expect(target.isEliminated).toBe(true);
    expect(target.eliminatedByPlayerId).toBe(activeId);
    const bystander = final.players.find((p) => p.playerId === bystanderId)!;
    expect(bystander.isEliminated).toBe(false);

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    await closeRig(rig);
  });

  test("M09 (alternativa): quando um TERCEIRO elimina o alvo, a vitória passa a exigir a contagem territorial alternativa", async ({ browser }) => {
    test.setTimeout(120_000);
    const { rig, matchId, pageByPlayerId, afterDistribution } = await setUpAtReinforcement(browser, ["Comandante A", "Comandante B", "Comandante C"]);
    const activeId = afterDistribution.activePlayerId!;
    const [targetId, thirdPartyId] = afterDistribution.players.map((p) => p.playerId).filter((id) => id !== activeId);
    const activePage = pageByPlayerId.get(activeId)!;

    // O alvo de M09 (indicado para o jogador ATIVO) é eliminado por um TERCEIRO jogador, nunca
    // pelo próprio dono do objetivo — usa o atalho de preparação (equivalente ao efeito real de
    // `attackLocked`) porque o foco deste teste é a VERIFICAÇÃO de vitória, não a mecânica de
    // combate em si (já provada real no teste anterior).
    await forceEliminatedPlayer(matchId, targetId!, thirdPartyId!);
    await forcePlayerObjective(matchId, activeId, {
      objectiveId: "M09",
      targetPlayerId: targetId!,
      individualTarget: 38,
      completed: false,
      requirements: [],
    });
    // Meta alternativa (38 territórios) batida com folga.
    await giveAllTerritoriesTo(matchId, activeId, [thirdPartyId!]);
    await activePage.reload();
    await dismissNoticeIfPresent(activePage);

    await advanceActiveToRedeployment(activePage, matchId);
    await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

    const final = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 15_000);
    expect(final.winnerId).toBe(activeId);
    expect(final.victoryReason).toBe("OBJECTIVE");
    expect(final.winningObjectiveId).toBe("M09");

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
    await closeRig(rig);
  });
});
