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
  forcePlayerHand,
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  loadMapAssets,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 6 — gate: cartas e trocas sobrevivem ao reinício real do servidor (parte 1 de 2 —
 * montagem). Mesmo padrão de duas partes já estabelecido em
 * `match-fase5-server-restart-setup.spec.ts`/`-verify.spec.ts` (ver o comentário lá para o
 * porquê): o processo do servidor é morto e reiniciado de fora, por quem orquestra o gate.
 *
 * Aqui, além do estado básico de partida, o cenário força uma mão de cartas conhecida (seção
 * 12) e já avança o `tradeIndex` global via uma troca REAL antes de salvar — para a parte 2
 * confirmar que tanto a mão QUANTO a posição da progressão global sobrevivem ao reinício, não
 * só os campos já cobertos pelo gate da Fase 5.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = loadMapAssets();
const DATA_DIR = path.join(here, "..", "..", ".fase6-restart-data");

test("monta uma partida com cartas na mão e tradeIndex avançado, e salva o estado para o teste de reinício do servidor", async ({ browser }) => {
  test.setTimeout(60_000);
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

  const state = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT");
  const activeId = state.activePlayerId!;
  const activePage = activeId === hostId ? host : guest;
  await dismissNoticeIfPresent(activePage);

  // Uma troca REAL (via socket, não só forçação de estado) avança o tradeIndex global antes do
  // reinício — confirma que a progressão global (seção 12), não só a mão, sobrevive.
  await forcePlayerHand(matchId, activeId, [
    { id: "restart-a", symbol: "INFANTRY" },
    { id: "restart-b", symbol: "INFANTRY" },
    { id: "restart-c", symbol: "INFANTRY" },
    { id: "restart-keep", symbol: "CAVALRY" },
  ]);
  await activePage.reload();
  await activePage.waitForLoadState("networkidle");
  await dismissNoticeIfPresent(activePage);
  await activePage.getByRole("button", { name: /^Cartas /i }).click();
  await activePage.getByRole("button", { name: "Infantaria", exact: true }).first().click();
  await activePage.getByRole("button", { name: "Infantaria", exact: true }).first().click();
  await activePage.getByRole("button", { name: "Infantaria", exact: true }).first().click();
  await activePage.getByRole("button", { name: "Trocar cartas" }).click({ timeout: 10_000 });
  await waitForMatchCondition(activePage, matchId, (m) => m.tradeIndex === 1, 15_000);
  await activePage.getByRole("button", { name: "Fechar modal" }).click({ timeout: 10_000 });

  const beforeRestart = (await fetchMatchState(host, matchId)).body.match;

  const activeContext = activeId === hostId ? rig.contexts[0]! : rig.contexts[1]!;
  const storageStatePath = path.join(DATA_DIR, "active-player-storage-state.json");
  await activeContext.storageState({ path: storageStatePath });

  writeFileSync(
    path.join(DATA_DIR, "scenario.json"),
    JSON.stringify({ matchId, activeId, safeOrigin, beforeRestart }, null, 2),
  );

  await rig.contexts[0]!.close();
  await rig.contexts[1]!.close();
});
