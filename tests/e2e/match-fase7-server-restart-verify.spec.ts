import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { fetchMatchState, screenshotWithRetry, type ApiMatchState } from "./fase5-helpers.js";

/**
 * Fase 7, Bloco 7.4 — gate: vitória por objetivo e o objetivo secreto sobrevivem a um reinício
 * REAL do processo do servidor (parte 2 de 2 — verificação). Ver o comentário em
 * `match-fase7-server-restart-setup.spec.ts` para o porquê de estar dividido em duas partes.
 * Roda só DEPOIS que, de fora, o processo do servidor foi morto e um processo novo já está
 * respondendo em `/health`.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(here, "..", "..", ".fase7-restart-data");

interface Scenario {
  matchId: string;
  activeId: string;
  otherId: string;
  beforeRestart: ApiMatchState;
}

test("depois do reinício do processo do servidor, a vitória por objetivo e o objetivo revelado do vencedor continuam intactos no Postgres", async ({ browser }) => {
  test.setTimeout(60_000);
  const scenario = JSON.parse(readFileSync(path.join(DATA_DIR, "scenario.json"), "utf-8")) as Scenario;
  const { matchId, activeId, otherId, beforeRestart } = scenario;

  // Perspectiva do VENCEDOR: reconecta com um contexto de navegador totalmente novo (processo do
  // servidor já reiniciado) e confirma que a tela final e o próprio objetivo continuam exatos.
  const winnerContext = await browser.newContext({ storageState: path.join(DATA_DIR, "winner-storage-state.json") });
  const winnerPage = await winnerContext.newPage();
  try {
    await winnerPage.goto("/");
    await winnerPage.waitForLoadState("networkidle");
    const afterRestart = (await fetchMatchState(winnerPage, matchId)).body.match;
    expect(afterRestart.matchId).toBe(beforeRestart.matchId);
    expect(afterRestart.phase).toBe("GAME_OVER");
    expect(afterRestart.winnerId).toBe(activeId);
    expect(afterRestart.victoryReason).toBe("OBJECTIVE");
    expect(afterRestart.winningObjectiveId).toBe("M07");
    expect(afterRestart.victoryAt).toBe(beforeRestart.victoryAt);
    const winnerSelf = afterRestart.players.find((p) => p.playerId === activeId)!;
    expect(winnerSelf.objective?.objectiveId).toBe("M07");
    expect(winnerSelf.objective?.completed).toBe(true);

    // A partida continua restaurável de verdade no processo NOVO do servidor: a tela final
    // renderiza a partir do zero, só com o `match:state` do socket (nenhum `match:game-over`
    // jamais chega a um cliente que conecta depois do fim de jogo).
    await winnerPage.goto("/");
    await expect(winnerPage.locator(".victory-card")).toBeVisible({ timeout: 20_000 });
    await expect(winnerPage.getByRole("heading", { name: "Jogador Um" }).or(winnerPage.getByRole("heading", { name: "Jogador Dois" }))).toBeVisible();
    await screenshotWithRetry(winnerPage, "../../docs/design/reviews/fase-7-objetivos-vitoria/persistencia-apos-reinicio-vencedor.png");
  } finally {
    await winnerContext.close();
  }

  // Perspectiva do PERDEDOR: o objetivo do vencedor continua revelado (política de revelação,
  // seção 16), mas nada além disso — nunca o de mais ninguém, mesmo depois do reinício.
  const loserContext = await browser.newContext({ storageState: path.join(DATA_DIR, "loser-storage-state.json") });
  const loserPage = await loserContext.newPage();
  try {
    await loserPage.goto("/");
    await loserPage.waitForLoadState("networkidle");
    const fromLoser = (await fetchMatchState(loserPage, matchId)).body.match;
    const winnerInLoserView = fromLoser.players.find((p) => p.playerId === activeId)!;
    expect(winnerInLoserView.objective?.objectiveId).toBe("M07");
    expect(winnerInLoserView.objective?.completed).toBe(true);
    // O perdedor também recebeu um objetivo de verdade na criação da partida (sorteio padrão de
    // `createMatch`) e continua vendo o PRÓPRIO objetivo depois do reinício — `beforeRestart` foi
    // capturado da perspectiva do VENCEDOR (onde o objetivo do perdedor já vinha redigido para
    // `null`, corretamente), então a comparação aqui é só de forma, não contra aquele snapshot.
    const loserSelf = fromLoser.players.find((p) => p.playerId === otherId)!;
    expect(loserSelf.objective).not.toBeNull();
    expect(loserSelf.objective!.objectiveId).toMatch(/^M\d\d$/);

    await loserPage.goto("/");
    await expect(loserPage.locator(".victory-card")).toBeVisible({ timeout: 20_000 });
  } finally {
    await loserContext.close();
  }
});
