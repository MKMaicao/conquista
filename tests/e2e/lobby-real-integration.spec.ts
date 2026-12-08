import { test, expect, type Page, type BrowserContext } from "@playwright/test";

/**
 * Fase 3 / Bloco 3.2 — integração real (não mocks): sessão, criação de sala,
 * entrada por código, oito jogadores, espectador, cores, pronto,
 * configurações e reconexão, usando oito contextos de navegador reais
 * contra o backend real (Fastify + Socket.IO + Postgres).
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

test.describe("Fase 3 — lobby real com oito jogadores", () => {
  test("sessão, sala, oito jogadores, espectador, cor, pronto, configurações e reconexão", async ({ browser }) => {
    test.setTimeout(180_000);

    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    const nicknames = ["Jogador Um", "Jogador Dois", "Jogador Tres", "Jogador Quatro", "Jogador Cinco", "Jogador Seis", "Jogador Sete", "Jogador Oito"];

    for (let i = 0; i < 8; i++) {
      const context = await browser.newContext();
      contexts.push(context);
      const p = await context.newPage();
      p.on("pageerror", (err) => console.log(`[page ${i} error]`, err.message));
      p.on("console", (msg) => { if (msg.type() === "error") console.log(`[page ${i} console error]`, msg.text()); });
      pages.push(p);
    }

    try {
      // --- Sessão + criação de sala (host = Jogador Um) ---
      const host = pages[0]!;
      await setIdentity(host, nicknames[0]!);
      const roomCode = await createRoom(host);
      expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);

      // --- Sessão + entrada por código para os outros sete jogadores ---
      for (let i = 1; i < 8; i++) {
        await setIdentity(pages[i]!, nicknames[i]!);
        await joinByCode(pages[i]!, roomCode);
      }

      // Host deve ver os oito jogadores em tempo real.
      for (const nickname of nicknames) {
        await host.getByText(nickname).first().waitFor({ timeout: 15_000 });
      }
      const grid = host.getByRole("list", { name: "Oito assentos da sala" });
      await expect(grid.getByRole("listitem")).toHaveCount(8);

      // --- Espectador: sala cheia via UI (nono jogador) ---
      const overflowContext = await browser.newContext();
      contexts.push(overflowContext);
      const overflow = await overflowContext.newPage();
      await setIdentity(overflow, "Nono Jogador");
      await overflow.getByRole("textbox", { name: "Código da sala" }).fill(roomCode);
      await overflow.getByRole("button", { name: "Entrar com código" }).click();
      await expect(overflow.locator("#room-error")).toContainText("oito assentos estão ocupados", { timeout: 10_000 });

      // --- Espectador: entrada real via API (contrato asSpectator) refletida ao vivo no host ---
      const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
      const spectatorSession = await overflow.evaluate(async (base) => {
        const res = await fetch(`${base}/v1/guest-session`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nickname: "Observador Real", avatarId: "avatar-01" }),
        });
        return res.json();
      }, apiBase);
      expect(spectatorSession.playerId).toBeTruthy();
      const spectatorJoin = await overflow.evaluate(async ({ base, code }) => {
        const res = await fetch(`${base}/v1/rooms/${code}/join`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ asSpectator: true }),
        });
        return { status: res.status, body: await res.json() };
      }, { base: apiBase, code: roomCode });
      expect(spectatorJoin.status).toBe(200);
      expect(spectatorJoin.body.room.players.find((p: { nickname: string }) => p.nickname === "Observador Real")?.role).toBe("SPECTATOR");
      // A entrada por HTTP não abre socket sozinha (por desenho: o socket só sincroniza uma
      // adesão já existente). O reload de um jogador (não o anfitrião — ver nota abaixo)
      // força GET /v1/rooms/:roomId e reconecta o socket, trazendo o novo espectador.
      //
      // NOTA IMPORTANTE: não usamos host.reload() aqui de propósito. Uma descoberta real
      // desta suíte: recarregar a página do ANFITRIÃO dispara a transferência automática
      // de host já implementada no Bloco 2.2 (qualquer desconexão do host promove o
      // próximo participante conectado), porque um reload é, do ponto de vista do
      // servidor, uma desconexão de socket seguida de uma nova conexão — não há período
      // de carência. Isso é comportamento de backend já testado e aprovado (não alterado
      // aqui); só evitamos exercitá-lo neste ponto do teste para poder validar o restante
      // do fluxo (pronto/início) com o anfitrião original. Reportado à parte no relatório.
      await pages[2]!.reload();
      await pages[2]!.getByRole("heading", { name: "Sala de operações" }).waitFor({ timeout: 10_000 });
      await pages[2]!.getByRole("heading", { name: /Espectadores/ }).waitFor();
      await pages[2]!.getByText("Observador Real").waitFor({ timeout: 10_000 });

      // --- Cor: Jogador Dois troca de cor; host vê em tempo real ---
      await pages[1]!.getByRole("button", { name: "Trocar cor de Jogador Dois" }).click();
      await pages[1]!.getByRole("button", { name: "Escolher cor Laranja" }).click();
      await host.waitForFunction(() => {
        const article = Array.from(document.querySelectorAll("article.seat-card")).find((el) => el.textContent?.includes("Jogador Dois"));
        const player = article?.querySelector<HTMLElement>(".cq-player");
        return player ? getComputedStyle(player).getPropertyValue("--player-color").trim() === "#f29545" : false;
      }, undefined, { timeout: 10_000 });

      // --- Pronto: todos os oito jogadores ficam prontos; "Jogar agora" habilita para o anfitrião ---
      const startButton = host.getByRole("button", { name: "Jogar agora" });
      await expect(startButton).toBeDisabled();
      for (let i = 0; i < 8; i++) {
        await pages[i]!.getByRole("button", { name: `Marcar como pronto: ${nicknames[i]}` }).click();
      }
      await host.waitForFunction(() => {
        const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Jogar agora"));
        return !!btn && !(btn as HTMLButtonElement).disabled;
      }, { timeout: 15_000 });

      // --- Configurações: anfitrião muda duração do turno; outro jogador vê o novo valor ---
      await host.getByRole("button", { name: "Abrir configurações da sala" }).click();
      await host.getByLabel("Duração do turno").selectOption("300");
      await host.getByRole("button", { name: "Fechar modal" }).click();
      const player3 = pages[2]!;
      await player3.getByRole("button", { name: "Abrir configurações da sala" }).click();
      await expect(player3.getByLabel("Duração do turno")).toHaveValue("300", { timeout: 10_000 });

      // --- Reconexão: Jogador Quatro recarrega a página e volta para a mesma sala real ---
      const player4 = pages[3]!;
      await player4.reload();
      await player4.getByRole("heading", { name: "Sala de operações" }).waitFor({ timeout: 10_000 });
      await player4.getByText(roomCode).waitFor();
      await host.waitForFunction((nickname) => {
        const article = Array.from(document.querySelectorAll("article.seat-card")).find((el) => el.textContent?.includes(nickname));
        return !!article?.textContent?.includes("Conectado");
      }, "Jogador Quatro", { timeout: 15_000 });
    } finally {
      for (const context of contexts) await context.close();
    }
  });
});
