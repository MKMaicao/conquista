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
  fetchMatchState,
  readMatchIdFromUrlOrStorage,
  waitForMatchCondition,
  loadMapAssets,
  type Rig,
} from "./fase5-helpers.js";

/**
 * Fase 5 — gate: reinício do servidor preservando a partida (parte 1 de 2 — montagem).
 *
 * Mata e reinicia o processo real do servidor Node é uma operação que não convive bem dentro do
 * MESMO processo Playwright que também controla o navegador (o processo novo do servidor
 * precisaria ser gerado como filho do próprio test runner, o que nesta configuração de sandbox
 * arrisca ficar órfão ou morrer junto com o runner). Por isso a verificação é feita em duas
 * partes controladas de fora, por quem está orquestrando o gate:
 *   1. (este arquivo) monta uma partida real, avança até um estado não-trivial (revisão > 0,
 *      reforço já distribuído) e salva em disco tanto o snapshot do estado quanto o
 *      `storageState` (cookies + localStorage) do navegador do jogador ativo;
 *   2. o processo do servidor é morto e reiniciado de fora (fora deste teste, por quem está
 *      orquestrando);
 *   3. `match-fase5-server-restart-verify.spec.ts` carrega o `storageState` salvo, reconecta ao
 *      MESMO navegador/sessão já autenticado, e confirma que o estado é idêntico e que a partida
 *      continua jogável — tudo isso só pode ter sobrevivido via Postgres real, já que nenhuma
 *      memória do processo anterior chega ao processo novo.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = loadMapAssets();
const DATA_DIR = path.join(here, "..", "..", ".fase5-restart-data");

test("monta a partida e salva o estado para o teste de reinício do servidor", async ({ browser }) => {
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
