import { test, expect, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import {
  closeRig,
  confirmReinforcementViaUi,
  createReadyMatch,
  dismissNoticeIfPresent,
  fetchMatchState,
  forceTerritoryTroopCounts,
  loadMapAssets,
  readMatchIdFromUrlOrStorage,
  screenshotWithRetry,
  selectTerritoryReliably,
  setStepperValue,
  spreadReserveAndConfirm,
  waitForMatchCondition,
} from "./fase5-helpers.js";

/**
 * Fase 8 — Iteração 8.3 (o momento do ataque): confronto real com servidor, Postgres e navegador
 * reais, gravado em vídeo a 1366×768 — ataque sem conquista, ataque repetido (sem esperar a
 * fumaça e sem mover o mouse) e conquista com avanço. O cenário de tropas é ajustado só no
 * começo (origem forte, alvo com 4) para a conquista vir de ataques repetidos de verdade.
 */

const DIR = "../../docs/design/reviews/fase-8-redesign-global/iteracao-8-3-ataque";
const VIDEO_DIR = "test-results/videos-8-3";
const assets = loadMapAssets();
const LAPTOP = { width: 1366, height: 768 };
const WIDE = { width: 1920, height: 1080 };

/** Lê o desfecho SÓ pelo que o jogador vê sem abrir os dados: as baixas na faixa (e nos selos do
 * mapa) ou a pergunta do avanço. Não usa `readAttackResult`, que abre o popover de dados e
 * apareceria na gravação como se o jogador tivesse pedido os detalhes. */
async function readVisibleOutcome(page: Page) {
  const card = page.locator(".attack-result-card");
  const conquest = page.locator(".conquest-move");
  await expect(card.or(conquest)).toBeVisible({ timeout: 10_000 });
  if (await conquest.isVisible().catch(() => false)) return { conquered: true, attackerLosses: -1, defenderLosses: -1 };
  const loss = async (side: string) => Number(/−(\d+)/.exec(await card.locator(`.attack-result-card__loss[data-side="${side}"]`).innerText())?.[1]);
  return { conquered: false, attackerLosses: await loss("attacker"), defenderLosses: await loss("defender") };
}

async function shotAt(page: Page, name: string, settle = 350) {
  if (settle) await page.waitForTimeout(settle);
  await screenshotWithRetry(page, `${DIR}/${name}.png`);
}

test("iteração 8.3: confronto completo gravado a 1366×768", async ({ browser }) => {
  test.setTimeout(300_000);
  await confronto(browser, LAPTOP, "", true);
});

test("iteração 8.3: o mesmo confronto conferido a 1920×1080", async ({ browser }) => {
  test.setTimeout(300_000);
  await confronto(browser, WIDE, "1920x1080-", false);
});

async function confronto(browser: Browser, viewport: { width: number; height: number }, prefix: string, record: boolean) {
  const shot = (page: Page, name: string, settle = 350) => shotAt(page, `${prefix}${name}`, settle);
  const nicknames = ["Comandante Reis", "General Rocha"];
  const recordStart = Date.now();
  const rig = await createReadyMatch(browser, nicknames, { maxTurnDuration: true, contextOptions: record ? { viewport, recordVideo: { dir: VIDEO_DIR, size: viewport } } : { viewport } });
  let activePage: Page | undefined;
  let clipStart = 0;
  let clipEnd = 0;
  try {
    const host = rig.pages[0]!;
    const matchId = await readMatchIdFromUrlOrStorage(host);
    const initial = (await fetchMatchState(host, matchId)).body.match;
    for (const [index, page] of rig.pages.entries()) {
      const playerId = initial.players.find((p) => p.nickname === nicknames[index])!.playerId;
      await spreadReserveAndConfirm(page, matchId, playerId, assets);
    }
    const state = await waitForMatchCondition(host, matchId, (m) => m.phase === "TURN_REINFORCEMENT", 30_000);
    const activeId = state.activePlayerId!;
    const page = rig.pages[nicknames.indexOf(state.players.find((p) => p.playerId === activeId)!.nickname)]!;
    activePage = page;
    const owned = state.territories.filter((t) => t.ownerId === activeId);
    const origin = owned.find((t) => (assets.neighborsByCode.get(t.territoryId) ?? []).some((code) => state.territories.find((x) => x.territoryId === code)?.ownerId !== activeId))!;
    await confirmReinforcementViaUi(page, matchId, assets, origin.territoryId);
    await waitForMatchCondition(page, matchId, (m) => m.phase === "TURN_ATTACK");
    const attackState = (await fetchMatchState(page, matchId)).body.match;
    const target = attackState.territories.find((t) => (assets.neighborsByCode.get(origin.territoryId) ?? []).includes(t.territoryId) && t.ownerId !== activeId)!;
    const originName = assets.nameByCode.get(origin.territoryId)!;
    const targetName = assets.nameByCode.get(target.territoryId)!;
    await forceTerritoryTroopCounts(matchId, { [origin.territoryId]: 24, [target.territoryId]: 7 });
    await page.reload();
    await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor();
    await page.getByRole("heading", { name: "Ataque" }).waitFor({ timeout: 15_000 });
    await dismissNoticeIfPresent(page);
    // Recarregar a página (como numa reconexão) não traz nenhum efeito de ataque antigo.
    await expect(page.locator(".combat-fx__impact, .combat-fx__loss")).toHaveCount(0);
    await page.waitForTimeout(600);
    clipStart = Date.now();

    // 1) Selecionar: dica com o nome real; ao escolher o alvo, a dica some e só a faixa fica.
    await selectTerritoryReliably(page, origin.territoryId, assets, "is-selected");
    await expect(page.locator(".map-brief")).toContainText(`Escolha um território inimigo vizinho de ${originName}.`);
    await page.waitForTimeout(500);
    await selectTerritoryReliably(page, target.territoryId, assets, "is-target");
    await expect(page.locator(".map-brief")).toHaveCount(0);
    await expect(page.locator(".combat-dock")).toContainText(originName);
    await expect(page.locator(".combat-dock")).toContainText(targetName);
    await shot(page, "01-ordem");

    // 2) Atacar: impacto no alvo assim que o servidor responde; baixas junto aos contadores.
    const attackButton = page.getByRole("button", { name: "Atacar", exact: true });
    const box = (await attackButton.boundingBox())!;
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(center.x, center.y);
    await page.waitForTimeout(400);
    await page.mouse.click(center.x, center.y);
    await expect(page.locator(".combat-fx__impact")).toHaveCount(1, { timeout: 10_000 });
    await shot(page, "02-impacto", 90);
    let result = await readVisibleOutcome(page);
    for (const [side, losses] of [["attacker", result.attackerLosses], ["defender", result.defenderLosses]] as const) {
      await expect(page.locator(`[data-loss-badge="${side}"]`)).toHaveCount(losses > 0 ? 1 : 0);
      if (losses > 0) await expect(page.locator(`[data-loss-badge="${side}"]`)).toHaveText(`−${losses}`);
    }
    await expect(page.locator(".dice-popover")).toHaveCount(0);
    if (!result.conquered) {
      await shot(page, "03-baixas", 700);
    }

    // 3) Repetir sem esperar a fumaça e sem mover o mouse: mesmo ponto da tela.
    let repeats = 0;
    let clickedDuringSmoke = false;
    while (!result.conquered && repeats < 12) {
      const again = page.getByRole("button", { name: "Atacar novamente" });
      await expect(again).toBeVisible();
      const againBox = (await again.boundingBox())!;
      expect(Math.abs(againBox.x - box.x)).toBeLessThan(1);
      expect(Math.abs(againBox.y - box.y)).toBeLessThan(1);
      if (repeats === 0) await page.waitForTimeout(150);
      else await page.waitForTimeout(900);
      if (await page.locator(".combat-fx__impact").count()) clickedDuringSmoke = true;
      await page.mouse.click(center.x, center.y);
      repeats++;
      result = await readVisibleOutcome(page);
      if (repeats === 1 && !result.conquered) await shot(page, "04-atacar-novamente", 120);
    }
    expect(clickedDuringSmoke, "o segundo ataque deve ser aceito enquanto a fumaça do primeiro ainda está na tela").toBe(true);
    expect(result.conquered, "origem com 24 contra 7 deveria conquistar em até 12 rodadas").toBe(true);

    // 4) Conquistar: o alvo muda de cor e a MESMA faixa pergunta quantas tropas vão avançar.
    const conquest = page.locator(".conquest-move");
    await expect(conquest).toContainText("Quantas tropas vão avançar?");
    await expect(conquest).toContainText(`${targetName} conquistada.`);
    await expect(conquest).toContainText(`Ficam em ${originName}`);
    await expect(conquest.getByRole("button", { name: /^Máximo: 4$/ })).toBeVisible();
    await expect(page.locator(".attack-result-card")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Recuar", exact: true })).toHaveCount(0);
    await shot(page, "05-conquista", 250);
    await setStepperValue(conquest.locator(".troop-stepper"), 3);
    await page.waitForTimeout(700);
    const before = (await fetchMatchState(page, matchId)).body.match;
    const originBefore = before.territories.find((t) => t.territoryId === origin.territoryId)!.troopCount;
    await conquest.getByRole("button", { name: "Confirmar avanço" }).click();
    await expect(conquest).toBeHidden({ timeout: 10_000 });
    // Depois do avanço, o resultado anterior não volta à tela nem por um instante.
    await expect(page.locator(".attack-result-card")).toHaveCount(0);
    await shot(page, "06-tropas-atravessam", 250);
    const after = await waitForMatchCondition(page, matchId, (m) => !m.pendingConquest);
    expect(after.territories.find((t) => t.territoryId === target.territoryId)!.troopCount).toBe(3);
    expect(after.territories.find((t) => t.territoryId === origin.territoryId)!.troopCount).toBe(originBefore - 3);
    await page.waitForTimeout(1200);
    await shot(page, "07-avanco-confirmado", 0);
    clipEnd = Date.now();

    expect(rig.errors, `Erros de console/página: ${rig.errors.join("; ")}`).toEqual([]);
  } finally {
    const videoPath = activePage ? await activePage.video()?.path() : undefined;
    await closeRig(rig);
    if (record && videoPath && clipStart && clipEnd) {
      mkdirSync(DIR, { recursive: true });
      const raw = `${DIR}/confronto-1366x768-bruto.webm`;
      copyFileSync(videoPath, raw);
      const from = Math.max(0, (clipStart - recordStart) / 1000 - 0.2);
      const length = (clipEnd - clipStart) / 1000 + 0.8;
      // Corta só o confronto (a gravação começa no lobby). Sem ffmpeg, fica o vídeo bruto.
      try {
        execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", from.toFixed(2), "-i", raw, "-t", length.toFixed(2), "-vf", "fps=30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-an", `${DIR}/confronto-1366x768.mp4`]);
      } catch { /* mantém o bruto */ }
    }
  }
}
