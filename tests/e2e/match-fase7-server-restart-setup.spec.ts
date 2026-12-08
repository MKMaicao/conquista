import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { test, type Page } from "@playwright/test";
import {
  createReadyMatch,
  distributeReserveOntoTerritory,
  distributeReserveAndConfirm,
  dismissNoticeIfPresent,
  pickSafeOriginCandidate,
  confirmReinforcementViaUi,
  forcePlayerObjective,
  giveAllTerritoriesTo,
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  loadMapAssets,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 7, Bloco 7.4 — gate: vitória por objetivo e o objetivo secreto sobrevivem a um reinício
 * REAL do processo do servidor (parte 1 de 2 — montagem). Mesmo padrão de duas partes já
 * estabelecido em `match-fase5-server-restart-setup.spec.ts`/`match-fase6-server-restart-setup.spec.ts`
 * (ver o comentário lá para o porquê): o processo do servidor é morto e reiniciado de fora, por
 * quem orquestra o gate — esta parte só monta o cenário e termina a partida de verdade.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = loadMapAssets();
const DATA_DIR = path.join(here, "..", "..", ".fase7-restart-data");

test("termina uma partida de verdade por objetivo cumprido e salva o estado para o teste de reinício do servidor", async ({ browser }) => {
  test.setTimeout(90_000);
  const rig: Rig = await createReadyMatch(browser, ["Jogador Um", "Jogador Dois"], { maxTurnDuration: true });
  const [host, guest] = rig.pages as [Page, Page];

  await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();
  const matchId = await readMatchIdFromUrlOrStorage(host);

  const initialState = (await fetchMatchState(host, matchId)).body.match;
  const hostId = initialState.players.find((p) => p.nickname === "Jogador Um")!.playerId;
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
  const otherId = afterDistribution.players.find((p) => p.playerId !== activeId)!.playerId;
  const activePage = activeId === hostId ? host : guest;
  const otherPage = activeId === hostId ? guest : host;
  await dismissNoticeIfPresent(activePage);

  const othersOwned = afterDistribution.territories.filter((t) => t.ownerId === otherId).map((t) => t.territoryId);
  await giveAllTerritoriesTo(matchId, activeId, othersOwned.slice(0, 3));
  await forcePlayerObjective(matchId, activeId, {
    objectiveId: "M07",
    targetPlayerId: null,
    individualTarget: 38,
    completed: false,
    requirements: [],
  });
  await activePage.reload();
  await dismissNoticeIfPresent(activePage);

  await confirmReinforcementViaUi(activePage, matchId, assets);
  await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
  await activePage.locator(".turn-action-bar").getByRole("button", { name: "Recuar" }).click({ timeout: 10_000 });
  await waitForMatchCondition(activePage, matchId, (m) => m.phase === "TURN_REDEPLOYMENT", 15_000);
  await activePage.getByRole("button", { name: "Pular remanejamento" }).click({ timeout: 10_000 });

  const beforeRestart = await waitForMatchCondition(activePage, matchId, (m) => m.phase === "GAME_OVER", 15_000);

  const activeContext = activeId === hostId ? rig.contexts[0]! : rig.contexts[1]!;
  const otherContext = activeId === hostId ? rig.contexts[1]! : rig.contexts[0]!;
  await activeContext.storageState({ path: path.join(DATA_DIR, "winner-storage-state.json") });
  await otherContext.storageState({ path: path.join(DATA_DIR, "loser-storage-state.json") });

  writeFileSync(
    path.join(DATA_DIR, "scenario.json"),
    JSON.stringify({ matchId, activeId, otherId, beforeRestart }, null, 2),
  );

  await rig.contexts[0]!.close();
  await rig.contexts[1]!.close();
});
