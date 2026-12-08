import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { fetchMatchState, dismissNoticeIfPresent, type ApiMatchState } from "./fase5-helpers.js";

/**
 * Fase 6 — gate: cartas e trocas sobrevivem ao reinício real do servidor (parte 2 de 2 —
 * verificação). Ver o comentário em `match-fase6-server-restart-setup.spec.ts` e em
 * `match-fase5-server-restart-verify.spec.ts` para o porquê de estar dividido em duas partes.
 * Roda só DEPOIS que, de fora, o processo do servidor foi morto e um processo novo já está
 * respondendo em `/health`.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(here, "..", "..", ".fase6-restart-data");

interface Scenario {
  matchId: string;
  activeId: string;
  safeOrigin: string;
  beforeRestart: ApiMatchState;
}

test("depois do reinício do processo do servidor, a mão de cartas e o tradeIndex global continuam intactos no Postgres", async ({ browser }) => {
  test.setTimeout(60_000);
  const scenario = JSON.parse(readFileSync(path.join(DATA_DIR, "scenario.json"), "utf-8")) as Scenario;
  const { matchId, activeId, beforeRestart } = scenario;

  const context = await browser.newContext({ storageState: path.join(DATA_DIR, "active-player-storage-state.json") });
  const page = await context.newPage();
  try {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const afterRestart = (await fetchMatchState(page, matchId)).body.match;

    expect(afterRestart.matchId).toBe(beforeRestart.matchId);
    // Seção 12 (Fase 6): a mão privada do próprio jogador (lida pela API autenticada como ele
    // mesmo) e a posição global da progressão de troca precisam sobreviver ao reinício, igual a
    // qualquer outro campo de MatchState — nenhuma recompensa some nem duplica por causa da
    // reinicialização do processo.
    expect(afterRestart.tradeIndex).toBe(beforeRestart.tradeIndex);
    expect(afterRestart.tradeIndex).toBe(1);
    const activeBefore = beforeRestart.players.find((p) => p.playerId === activeId)!;
    const activeAfter = afterRestart.players.find((p) => p.playerId === activeId)!;
    expect(activeAfter.cardCount).toBe(activeBefore.cardCount);
    expect(activeAfter.cardCount).toBe(1); // sobrou "restart-keep" (CAVALRY) depois da troca
    expect(activeAfter.hand).toEqual(activeBefore.hand);
    expect(activeAfter.hand).toEqual([{ id: "restart-keep", symbol: "CAVALRY" }]);

    // A partida continua jogável de verdade: o painel de cartas no processo NOVO do servidor
    // mostra a mesma mão (símbolos inclusos) ao próprio jogador.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await dismissNoticeIfPresent(page);
    await page.getByRole("button", { name: /^Cartas /i }).click();
    await expect(page.getByRole("button", { name: "Cavalaria" })).toBeVisible({ timeout: 10_000 });
  } finally {
    await context.close();
  }
});
