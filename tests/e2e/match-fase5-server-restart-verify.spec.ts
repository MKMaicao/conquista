import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { test, expect } from "@playwright/test";
import {
  fetchMatchState,
  waitForMatchCondition,
  confirmReinforcementViaUi,
  dismissNoticeIfPresent,
  loadMapAssets,
  type ApiMatchState,
} from "./fase5-helpers.js";

/**
 * Fase 5 — gate: reinício do servidor preservando a partida (parte 2 de 2 — verificação).
 * Ver o comentário em `match-fase5-server-restart-setup.spec.ts` para o porquê de estar
 * dividido em duas partes. Este arquivo só roda DEPOIS que, de fora, o processo do servidor foi
 * morto e um processo novo já está respondendo em `/health` — carrega a sessão real já
 * autenticada (mesmos cookies + localStorage) e confirma que a partida sobreviveu inteira no
 * Postgres e continua jogável no processo novo.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = loadMapAssets();
const DATA_DIR = path.join(here, "..", "..", ".fase5-restart-data");

interface Scenario {
  matchId: string;
  activeId: string;
  safeOrigin: string;
  beforeRestart: ApiMatchState;
}

test("depois do reinício do processo do servidor, a partida está intacta no Postgres e continua jogável", async ({ browser }) => {
  test.setTimeout(60_000);
  const scenario = JSON.parse(readFileSync(path.join(DATA_DIR, "scenario.json"), "utf-8")) as Scenario;
  const { matchId, beforeRestart, safeOrigin } = scenario;

  const context = await browser.newContext({ storageState: path.join(DATA_DIR, "active-player-storage-state.json") });
  const page = await context.newPage();
  try {
    // `fetchMatchState` roda `fetch` dentro da página via `page.evaluate` — precisa de um
    // documento carregado num origin de verdade primeiro (uma página `about:blank` recusa o
    // fetch cross-origin), por isso navega antes de qualquer chamada à API.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const afterRestart = (await fetchMatchState(page, matchId)).body.match;
    // Não compara a revisão nem `players` byte a byte: fechar os contextos do navegador no fim
    // do teste de montagem (parte 1) já dispara desconexões reais de socket, que o servidor
    // registra como mutações legítimas (`setConnectionStatus`, cada uma soma +1 na revisão) —
    // isso aconteceu ANTES de matar o processo, então é esperado que a revisão real no momento
    // de matar o servidor já estivesse mais alta que o snapshot salvo no meio da montagem. O que
    // importa aqui é que nada foi PERDIDO: a partida, a fase, a ordem de turno, quem é o
    // jogador ativo e a distribuição de territórios/tropas continuam exatamente as mesmas.
    expect(afterRestart.matchId).toBe(beforeRestart.matchId);
    expect(afterRestart.phase).toBe(beforeRestart.phase);
    expect(afterRestart.turnOrder).toEqual(beforeRestart.turnOrder);
    expect(afterRestart.activePlayerId).toBe(beforeRestart.activePlayerId);
    expect(afterRestart.territories).toEqual(beforeRestart.territories);
    expect(afterRestart.revision).toBeGreaterThanOrEqual(beforeRestart.revision);
    const activeBefore = beforeRestart.players.find((p) => p.playerId === beforeRestart.activePlayerId)!;
    const activeAfter = afterRestart.players.find((p) => p.playerId === afterRestart.activePlayerId)!;
    expect(activeAfter.troopsToPlace).toBe(activeBefore.troopsToPlace);
    expect(activeAfter.regionReinforcements).toEqual(activeBefore.regionReinforcements);

    // E a partida continua jogável de verdade no processo novo do servidor: o mesmo navegador
    // recarrega, o socket reconecta, e o jogador ativo consegue reforçar e confirmar
    // normalmente — não é só um dado estático sobrevivendo, é a partida real seguindo em frente.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 20_000 });
    await dismissNoticeIfPresent(page);
    await confirmReinforcementViaUi(page, matchId, assets, safeOrigin);
    const afterReinforcement = await waitForMatchCondition(page, matchId, (m) => m.phase === "TURN_ATTACK", 15_000);
    expect(afterReinforcement.revision).toBeGreaterThan(afterRestart.revision);
  } finally {
    await context.close();
  }
});
