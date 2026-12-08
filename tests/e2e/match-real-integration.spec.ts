import { test, expect, type Page, type BrowserContext } from "@playwright/test";

/**
 * Fase 4 — gate: partida real jogável (Blocos 4.1-4.5), com backend real
 * (Fastify + Socket.IO + Postgres) e mapa real (content/maps/classic).
 *
 * Requer o backend real rodando (pnpm --filter @conquista/server dev) com
 * Postgres disponível (docker compose up -d) antes de executar esta suíte.
 */

async function setIdentity(page: Page, nickname: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Apelido" }).fill(nickname);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("heading", { name: "Prepare sua próxima campanha." }).waitFor();
}

async function createRoom(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Criar sala" }).click();
  await page.getByRole("heading", { name: "SELECIONE O MAPA" }).waitFor();
  await page.getByRole("button", { name: /Clássico/ }).click();
  await page.getByRole("button", { name: "Confirmar mapa" }).click();
  await page.getByRole("heading", { name: "Sala de operações" }).waitFor();
  return (await page.locator(".room-code-card strong").innerText()).trim();
}

async function joinByCode(page: Page, code: string) {
  await page.getByRole("textbox", { name: "Código da sala" }).fill(code);
  await page.getByRole("button", { name: "Entrar com código" }).click();
  await page.getByRole("heading", { name: "Sala de operações" }).waitFor();
}

async function enableAntarctica(host: Page) {
  await host.getByRole("button", { name: "Abrir configurações da sala" }).click();
  const checkbox = host.getByLabel("Antártida");
  await checkbox.click();
  // O checkbox é controlado pelo estado da sala confirmado pelo servidor (fonte única de
  // verdade), então o valor visual só reflete o clique depois do round-trip via socket.
  await expect(checkbox).toBeChecked({ timeout: 10_000 });
  await host.getByRole("button", { name: "Fechar modal" }).click();
}

async function markReadyAndStart(host: Page, players: Page[], nicknames: string[]) {
  const startButton = host.getByRole("button", { name: "Jogar agora" });
  await expect(startButton).toBeDisabled();
  for (let i = 0; i < players.length; i++) {
    await players[i]!.getByRole("button", { name: `Marcar como pronto: ${nicknames[i]}` }).click();
  }
  await host.waitForFunction(() => {
    const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Jogar agora"));
    return !!btn && !(btn as HTMLButtonElement).disabled;
  }, { timeout: 15_000 });
  await startButton.click();
}

async function waitForMatchScreen(page: Page) {
  await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor({ timeout: 20_000 });
}

/** Clica territórios até encontrar um sob o comando do jogador (painel de comando aparece). */
async function selectOwnTerritory(page: Page): Promise<void> {
  const territories = page.getByRole("button", { name: /: \d+ tropas?$/ });
  const count = await territories.count();
  for (let i = 0; i < count; i++) {
    // force:true evita esperas de "actionability" por causa do aviso ("Selecione um
    // território sob seu comando.") que pode sobrepor parte do mapa entre tentativas.
    await territories.nth(i).click({ force: true, timeout: 3_000 });
    if (await page.locator(".territory-command").isVisible()) return;
  }
  throw new Error("Nenhum território próprio encontrado para posicionar tropas.");
}

/** Distribui toda a reserva do jogador em um único território e confirma. */
async function distributeReserveAndConfirm(page: Page) {
  await selectOwnTerritory(page);
  const group = page.locator(".troop-stepper");
  await expect(group).toBeVisible({ timeout: 10_000 });
  await group.press("End");
  await page.getByRole("button", { name: "Posicionar" }).click();
  const confirmButton = page.getByRole("button", { name: "Confirmar distribuição" });
  await expect(confirmButton).toBeEnabled({ timeout: 10_000 });
  await confirmButton.click();
}

function attachConsoleWatchers(page: Page, label: string, errors: string[]) {
  page.on("pageerror", (err) => errors.push(`[${label} pageerror] ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`[${label} console] ${msg.text()}`);
  });
}

async function fetchMatchState(page: Page, matchId: string) {
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
  return page.evaluate(
    async ({ base, id }) => {
      const res = await fetch(`${base}/v1/matches/${id}`, { credentials: "include" });
      return { status: res.status, body: await res.json() };
    },
    { base: apiBase, id: matchId },
  );
}

async function readMatchIdFromUrlOrStorage(page: Page): Promise<string> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem("conquista.entry-flow");
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { state?: { matchId?: string } };
        if (parsed.state?.matchId) return parsed.state.matchId;
      } catch {
        // ignora e cai no fallback abaixo
      }
    }
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const value = window.localStorage.getItem(key);
      if (!value) continue;
      const match = /"matchId":"([0-9a-f-]{36})"/i.exec(value);
      if (match) return match[1]!;
    }
    throw new Error("matchId não encontrado no localStorage.");
  });
}

test.describe("Fase 4 — partida real com mapa jogável", () => {
  test("partida real com 2 jogadores: mapa, distribuição inicial completa e avanço de fase", async ({ browser }) => {
    test.setTimeout(120_000);
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    const nicknames = ["Jogador Um", "Jogador Dois"];
    const errors: string[] = [];

    for (let i = 0; i < 2; i++) {
      const context = await browser.newContext();
      contexts.push(context);
      const p = await context.newPage();
      attachConsoleWatchers(p, `p${i}`, errors);
      pages.push(p);
    }

    try {
      const host = pages[0]!;
      await setIdentity(host, nicknames[0]!);
      const roomCode = await createRoom(host);
      await setIdentity(pages[1]!, nicknames[1]!);
      await joinByCode(pages[1]!, roomCode);

      await markReadyAndStart(host, pages, nicknames);
      for (const p of pages) await waitForMatchScreen(p);

      await host.getByRole("heading", { name: "Distribuição inicial" }).waitFor();

      // Geometria completa do mapa clássico sempre tem 74 formas (a Antártida desativada
      // fica presente no desenho, só não entra na partida com dono/tropas).
      const territoryShapes = host.getByRole("button", { name: /: \d+ tropas?$/ });
      await expect(territoryShapes).toHaveCount(74);
      const matchIdBefore = await readMatchIdFromUrlOrStorage(host);
      const stateBefore = await fetchMatchState(host, matchIdBefore);
      expect(stateBefore.status).toBe(200);
      // Antártida desativada por padrão (settings.antarcticaEnabled=false): só 71
      // territórios entram de fato na partida (com dono e tropas).
      expect(stateBefore.body.match.territories).toHaveLength(71);

      await host.setViewportSize({ width: 1366, height: 768 });
      await host.screenshot({ path: "../../docs/design/reviews/fase-4/1366x768-partida-distribuicao-inicial.png" });

      await distributeReserveAndConfirm(host);
      await distributeReserveAndConfirm(pages[1]!);

      // Raiz do problema (investigado com rastreamento real de frames do socket.io): quando o
      // ÚLTIMO jogador confirma, o servidor já transiciona a fase no MESMO revision, e o cliente
      // recebe o evento leve `match:player-confirmed` (aplica só o delta local de
      // hasConfirmedInitialDistribution, sem tocar `phase`) e o `match:state` completo (phase já
      // em TURN_REINFORCEMENT) em sequência imediata — o batching automático do React 18 funde os
      // dois `setState` num único render, então o estado intermediário "Próxima fase"
      // (initialPhase === true && distributionFinished === true) é logicamente alcançável mas
      // nunca chega a ser PINTADO na tela. Esperar por esse heading é esperar por um estado que a
      // aplicação não garante renderizar — não é bug de app, contrato ou seletor por digitação;
      // é a suposição errada de que existiria um quadro intermediário visível. A correção é
      // esperar pelo estado real seguinte (fase de reforço), que sempre aparece.
      await host.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });
      await pages[1]!.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });

      await host.setViewportSize({ width: 1920, height: 1080 });
      await host.screenshot({ path: "../../docs/design/reviews/fase-4/1920x1080-partida-mapa.png" });

      // Zoom e pan reais sobre o SVG.
      const svgBox = await host.getByRole("img", { name: "Mapa interativo da partida" }).boundingBox();
      expect(svgBox).not.toBeNull();
      const cx = svgBox!.x + svgBox!.width / 2;
      const cy = svgBox!.y + svgBox!.height / 2;
      await host.mouse.move(cx, cy);
      await host.mouse.wheel(0, -200);
      await host.waitForTimeout(200);
      await host.mouse.move(cx, cy);
      await host.mouse.down();
      await host.mouse.move(cx + 60, cy + 40, { steps: 5 });
      await host.mouse.up();
      await host.screenshot({ path: "../../docs/design/reviews/fase-4/1920x1080-partida-mapa-zoom-pan.png" });

      expect(errors, `Erros de console/página: ${errors.join("; ")}`).toEqual([]);
    } finally {
      for (const context of contexts) await context.close();
    }
  });

  test("partida real com 4 jogadores e Antártida ativada: mapa com 74 territórios distribuídos", async ({ browser }) => {
    test.setTimeout(90_000);
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    const nicknames = ["Comandante A", "Comandante B", "Comandante C", "Comandante D"];
    const errors: string[] = [];

    for (let i = 0; i < 4; i++) {
      const context = await browser.newContext();
      contexts.push(context);
      const p = await context.newPage();
      attachConsoleWatchers(p, `p${i}`, errors);
      pages.push(p);
    }

    try {
      const host = pages[0]!;
      await setIdentity(host, nicknames[0]!);
      const roomCode = await createRoom(host);
      await enableAntarctica(host);
      for (let i = 1; i < 4; i++) {
        await setIdentity(pages[i]!, nicknames[i]!);
        await joinByCode(pages[i]!, roomCode);
      }

      await markReadyAndStart(host, pages, nicknames);
      for (const p of pages) await waitForMatchScreen(p);

      const matchId = await readMatchIdFromUrlOrStorage(host);
      const { status, body } = await fetchMatchState(host, matchId);
      expect(status).toBe(200);
      const territories: Array<{ ownerId: string | null }> = body.match.territories;
      expect(territories).toHaveLength(74);
      expect(territories.every((t) => t.ownerId !== null)).toBe(true);

      const counts = new Map<string, number>();
      for (const t of territories) counts.set(t.ownerId!, (counts.get(t.ownerId!) ?? 0) + 1);
      expect(counts.size).toBe(4);
      const values = [...counts.values()];
      expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);

      await host.screenshot({ path: "../../docs/design/reviews/fase-4/1366x768-partida-4-jogadores-antartida.png" });

      // Distribuição inicial completa (confirmada por todos os 4) — mesma verificação feita no
      // teste de 2 jogadores, generalizada: o estado intermediário "Próxima fase" não é
      // confiavelmente pintável (ver comentário no teste de 2 jogadores), então espera-se pelo
      // heading real seguinte em TODOS os clientes.
      for (const p of pages) await distributeReserveAndConfirm(p);
      for (const p of pages) await p.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });

      expect(errors, `Erros de console/página: ${errors.join("; ")}`).toEqual([]);
    } finally {
      for (const context of contexts) await context.close();
    }
  });

  test("partida real com 8 jogadores: 71 territórios distribuídos de forma equilibrada", async ({ browser }) => {
    test.setTimeout(120_000);
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    const nicknames = ["J1", "J2", "J3", "J4", "J5", "J6", "J7", "J8"];
    const errors: string[] = [];

    for (let i = 0; i < 8; i++) {
      const context = await browser.newContext();
      contexts.push(context);
      const p = await context.newPage();
      attachConsoleWatchers(p, `p${i}`, errors);
      pages.push(p);
    }

    try {
      const host = pages[0]!;
      await setIdentity(host, nicknames[0]!);
      const roomCode = await createRoom(host);
      for (let i = 1; i < 8; i++) {
        await setIdentity(pages[i]!, nicknames[i]!);
        await joinByCode(pages[i]!, roomCode);
      }

      await markReadyAndStart(host, pages, nicknames);
      for (const p of pages) await waitForMatchScreen(p);

      const matchId = await readMatchIdFromUrlOrStorage(host);
      const { status, body } = await fetchMatchState(host, matchId);
      expect(status).toBe(200);
      const territories: Array<{ ownerId: string | null }> = body.match.territories;
      const owned = territories.filter((t) => t.ownerId !== null);
      expect(owned).toHaveLength(71);

      const counts = new Map<string, number>();
      for (const t of owned) counts.set(t.ownerId!, (counts.get(t.ownerId!) ?? 0) + 1);
      expect(counts.size).toBe(8);
      const values = [...counts.values()];
      expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);

      // Distribuição inicial completa (confirmada pelos 8) — mesma verificação do teste de 2
      // jogadores, generalizada para o maior número de jogadores suportado.
      for (const p of pages) await distributeReserveAndConfirm(p);
      for (const p of pages) await p.getByRole("heading", { name: "Reforços" }).waitFor({ timeout: 15_000 });

      expect(errors, `Erros de console/página: ${errors.join("; ")}`).toEqual([]);
    } finally {
      for (const context of contexts) await context.close();
    }
  });
});
