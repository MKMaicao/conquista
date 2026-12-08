import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { expect, type Page, type Locator, type BrowserContext, type Browser, type BrowserContextOptions } from "@playwright/test";
import { createDbConnection, matchPlayers, matchTerritories, matches } from "@conquista/db";
import type { MatchObjective } from "@conquista/shared";
import { and, eq, ne, notInArray } from "drizzle-orm";

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://conquista:conquista@localhost:5433/conquista";

/**
 * Atalho de PREPARAÇÃO de cenário (não de verificação): transfere direto no Postgres todos os
 * territórios de `fromPlayerId` para `toPlayerId`, exceto os listados em `keepTerritoryIds`.
 * Usado só para deixar um jogador a um território de ser eliminado sem precisar simular uma
 * campanha inteira território por território via clique real (inviável dentro do tempo de um
 * teste automatizado) — a ação DECISIVA que de fato elimina o jogador continua sendo um ataque
 * real, feito pela interface, contra o servidor real. Depois de chamar isto, é preciso forçar
 * os clientes já conectados a resincronizar (ex.: `page.reload()`), já que a mudança não passa
 * pelo caminho normal de mutação do MatchService e não emite nenhum evento de socket sozinha.
 */
export async function transferAllTerritoriesExcept(
  matchId: string,
  fromPlayerId: string,
  toPlayerId: string,
  keepTerritoryIds: string[],
): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    await db
      .update(matchTerritories)
      .set({ ownerId: toPlayerId })
      .where(
        and(
          eq(matchTerritories.matchId, matchId),
          eq(matchTerritories.ownerId, fromPlayerId),
          keepTerritoryIds.length > 0 ? notInArray(matchTerritories.territoryId, keepTerritoryIds) : ne(matchTerritories.territoryId, ""),
        ),
      );
  } finally {
    await pool.end();
  }
}

/**
 * Atalho de PREPARAÇÃO de cenário (não de verificação): sobrescreve direto no Postgres a
 * contagem de tropas de territórios específicos — usado só para garantir combinações exatas de
 * dados (ex.: "3 de ataque contra 3 de defesa") para as capturas de tela do gate, sem depender
 * de uma distribuição aleatória calhar nisso por acaso. A ação de ataque em si continua sendo
 * real, pela interface, contra o servidor real. Como isto não passa pelo MatchService, não muda
 * a revisão da partida (o `expectedRevision` que o cliente já conhece continua batendo) — só o
 * conteúdo dos territórios muda por baixo, então quem chama precisa recarregar a página
 * (`page.reload()`) para o cliente buscar o estado atualizado antes de agir de novo.
 */
export async function forceTerritoryTroopCounts(matchId: string, troopCountByTerritoryId: Record<string, number>): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    for (const [territoryId, troopCount] of Object.entries(troopCountByTerritoryId)) {
      await db
        .update(matchTerritories)
        .set({ troopCount })
        .where(and(eq(matchTerritories.matchId, matchId), eq(matchTerritories.territoryId, territoryId)));
    }
  } finally {
    await pool.end();
  }
}

/**
 * Atalho de PREPARAÇÃO de cenário (Fase 6 — cartas normais): sobrescreve direto no Postgres a
 * mão de um jogador (e, opcionalmente, `hasConqueredThisTurn`) — usado só para garantir um
 * conjunto exato de cartas (ex.: "três de infantaria") para as capturas de tela e os testes de
 * troca/privacidade, sem depender de uma sequência real de conquistas para montar a mão por
 * acaso. A AÇÃO de trocar (ou a concessão de carta ao fim do turno) continua sendo real, pela
 * interface, contra o servidor real. Não muda a revisão da partida — quem chama precisa
 * `page.reload()` os clientes já conectados para buscarem o estado atualizado.
 */
export async function forcePlayerHand(
  matchId: string,
  playerId: string,
  hand: Array<{ id: string; symbol: "INFANTRY" | "CAVALRY" | "ARTILLERY" }>,
  options: { hasConqueredThisTurn?: boolean } = {},
): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    const set: { hand: typeof hand; hasConqueredThisTurn?: boolean } = { hand };
    if (options.hasConqueredThisTurn !== undefined) set.hasConqueredThisTurn = options.hasConqueredThisTurn;
    await db
      .update(matchPlayers)
      .set(set)
      .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.playerId, playerId)));
  } finally {
    await pool.end();
  }
}

/** Atalho de PREPARAÇÃO de cenário (Fase 6): zera o monte de compra e enche o descarte com as
 * cartas informadas — usado só para testar o reembaralhamento automático de forma determinística
 * (ver `drawCard` em `@conquista/game-engine`), sem depender de esgotar o monte via 20 conquistas
 * reais. */
export async function forceEmptyDeckWithDiscard(
  matchId: string,
  discardPile: Array<{ id: string; symbol: "INFANTRY" | "CAVALRY" | "ARTILLERY" }>,
): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    await db.update(matches).set({ cardDeck: [], cardDiscardPile: discardPile }).where(eq(matches.matchId, matchId));
  } finally {
    await pool.end();
  }
}

/**
 * Atalho de PREPARAÇÃO de cenário (Fase 7 — objetivos secretos): sobrescreve direto no Postgres
 * o objetivo de um jogador — usado só para garantir um modelo/progresso exatos (ex.: "M07 quase
 * cumprido", "M07 cumprido") para as capturas de tela e os testes de privacidade/vitória, sem
 * depender de um sorteio aleatório calhar nisso. A AÇÃO que de fato verifica e declara a vitória
 * (fim do turno do dono) continua sendo real, pela interface, contra o servidor real. Não muda a
 * revisão da partida — quem chama precisa `page.reload()` os clientes já conectados.
 */
export async function forcePlayerObjective(matchId: string, playerId: string, objective: MatchObjective | null): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    await db
      .update(matchPlayers)
      .set({ objective: objective as Record<string, unknown> | null })
      .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.playerId, playerId)));
  } finally {
    await pool.end();
  }
}

/**
 * Atalho de PREPARAÇÃO de cenário (Fase 7): dá TODOS os territórios da partida a `playerId`,
 * exceto os listados em `keepTerritoryIds` (tipicamente alguns territórios do próprio alvo, para
 * cenários de eliminação) — a forma mais simples de satisfazer QUALQUER categoria de objetivo
 * (continente inteiro, contagem, bloco conectado, mínimo por continente) contra o avaliador real
 * do servidor, sem depender de uma campanha real território por território. A ação DECISIVA que
 * de fato verifica e declara a vitória (fim do turno do dono) continua sendo real, pela
 * interface, contra o servidor real.
 */
export async function giveAllTerritoriesTo(matchId: string, playerId: string, keepTerritoryIds: string[] = []): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    await db
      .update(matchTerritories)
      .set({ ownerId: playerId, troopCount: 3 })
      .where(
        and(
          eq(matchTerritories.matchId, matchId),
          keepTerritoryIds.length > 0 ? notInArray(matchTerritories.territoryId, keepTerritoryIds) : ne(matchTerritories.territoryId, ""),
        ),
      );
  } finally {
    await pool.end();
  }
}

/**
 * Atalho de PREPARAÇÃO de cenário (Fase 7 — eliminação): marca `playerId` como eliminado por
 * `eliminatedByPlayerId` e transfere seus territórios restantes para quem eliminou — equivalente
 * ao efeito real de `attackLocked` quando o último território de alguém é conquistado, sem
 * precisar simular uma campanha inteira território por território. Usado para os cenários de
 * M09 (eliminação pessoal/alternativa) e eliminação total onde o foco do teste é a VERIFICAÇÃO
 * de vitória (fim de turno), não a mecânica de combate em si (já coberta exaustivamente nos
 * testes de unidade/integração do `MatchService` e nos specs de combate da Fase 5).
 */
export async function forceEliminatedPlayer(matchId: string, playerId: string, eliminatedByPlayerId: string): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    await db
      .update(matchPlayers)
      .set({ isEliminated: true, eliminatedByPlayerId, hand: [] })
      .where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.playerId, playerId)));
    await db
      .update(matchTerritories)
      .set({ ownerId: eliminatedByPlayerId, troopCount: 3 })
      .where(and(eq(matchTerritories.matchId, matchId), eq(matchTerritories.ownerId, playerId)));
  } finally {
    await pool.end();
  }
}

/**
 * Atalho de PREPARAÇÃO de cenário (Fase 7 — Dominação sustentada): sobrescreve `victoryMode`
 * direto no Postgres depois da partida já criada (a UI de sala também expõe este campo em
 * "Modo de vitória", preferido quando o teste quer passar por ele de verdade — este atalho existe
 * para os cenários em que forçar depois é mais simples, ex.: reaproveitar uma partida já em
 * andamento criada no modo padrão).
 */
export async function forceVictoryMode(matchId: string, victoryMode: "SECRET_OBJECTIVES" | "DOMINATION"): Promise<void> {
  const { db, pool } = createDbConnection(DATABASE_URL);
  try {
    const [row] = await db.select({ settings: matches.settings }).from(matches).where(eq(matches.matchId, matchId)).limit(1);
    if (!row) throw new Error(`Partida ${matchId} não encontrada para forçar victoryMode.`);
    await db
      .update(matches)
      .set({ settings: { ...(row.settings as Record<string, unknown>), victoryMode } })
      .where(eq(matches.matchId, matchId));
  } finally {
    await pool.end();
  }
}

/** Define o modo de vitória da SALA (antes de iniciar a partida) pela UI real de configurações —
 * preferido a `forceVictoryMode` quando o teste ainda está no lobby, mesmo padrão de
 * `setTurnDuration`. */
export async function setVictoryMode(host: Page, mode: "SECRET_OBJECTIVES" | "DOMINATION") {
  await host.getByRole("button", { name: "Abrir configurações da sala" }).click();
  await host.getByLabel("Modo de vitória").selectOption(mode);
  await host.getByRole("button", { name: "Fechar modal" }).click();
}

/**
 * Helpers compartilhados pelos testes de ponta a ponta da Fase 5 (turno terrestre, ataque e
 * conquista). Diferente das suítes da Fase 4 (que duplicam um punhado de helpers pequenos em
 * cada arquivo), aqui a quantidade de lógica repetida entre os 4 arquivos de teste é grande o
 * bastante para justificar um módulo compartilhado — reduz o risco de um dos arquivos ficar
 * com uma cópia sutilmente desatualizada da mesma lógica de configuração de partida.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const mapDir = path.join(here, "..", "..", "apps", "web", "public", "maps", "classic");

export const TERRITORY_DISPLAY_NAME_OVERRIDES: Record<string, string> = {
  "Brasil e Paraguai": "Brasil",
  "Colômbia e Equador": "Colômbia",
  "Venezuela e Guianas": "Venezuela",
  "Indonésia e Timor-Leste": "Indonésia",
  "Hispaniola e Antilhas": "República Dominicana",
};

export interface MapAssets {
  nameByCode: Map<string, string>;
  regionByCode: Map<string, string>;
  neighborsByCode: Map<string, string[]>;
}

export function loadMapAssets(): MapAssets {
  const geo = JSON.parse(readFileSync(path.join(mapDir, "territorios.geojson"), "utf-8")) as {
    features: Array<{ properties: { code: string; name: string; region: string } }>;
  };
  const connections = JSON.parse(readFileSync(path.join(mapDir, "conexoes.json"), "utf-8")) as {
    territories: Array<{ code: string; neighbors: Array<{ code: string; type: "terrestre" | "marítima" }> }>;
  };
  const nameByCode = new Map(
    geo.features.map((f) => [f.properties.code, TERRITORY_DISPLAY_NAME_OVERRIDES[f.properties.name] ?? f.properties.name]),
  );
  const regionByCode = new Map(geo.features.map((f) => [f.properties.code, f.properties.region]));
  const neighborsByCode = new Map(connections.territories.map((t) => [t.code, t.neighbors.map((n) => n.code)]));
  return { nameByCode, regionByCode, neighborsByCode };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Localiza o botão SVG de um território pelo código, tolerando a contagem de tropas mudar
 * (o aria-label inclui `${troopCount} tropas`, que varia a cada ação — por isso o regex é
 * ancorado só no nome, não no rótulo inteiro). */
export function territoryButton(page: Page, code: string, assets: MapAssets) {
  const name = assets.nameByCode.get(code);
  if (!name) throw new Error(`Território desconhecido: ${code}`);
  return page.getByRole("button", { name: new RegExp(`^${escapeRegExp(name)}: `) });
}

/** Territórios com forma côncava o bastante para o centro da bounding box cair fora da própria
 * forma preenchida em qualquer nível de zoom — clicar neles por coordenada ("force") captura
 * sistematicamente um vizinho em vez do território pretendido (bug real de automação encontrado
 * durante o gate da Fase 5 tentando montar o ataque marítimo Brasil↔África, ver
 * docs/DECISIONS.md). Pior: em fases onde a seleção já feita restringe quais territórios ficam
 * interativos (TURN_ATTACK, TURN_REDEPLOYMENT), um misclique desses "envenena" a seleção e
 * nenhuma nova tentativa por coordenada consegue mais corrigir sozinha, já que o território
 * pretendido pode virar não-interativo (`aria-disabled`) por não ser vizinho válido da seleção
 * errada. Por isso, para estes códigos, `clickTerritory` pula direto para o clique preciso
 * (foco + teclado) em vez de arriscar o clique por coordenada primeiro. */
const CONCAVE_TERRITORY_CODES = new Set(["WAF"]);

/** Clica um território pelo código. NOTA: para formas SVG geográficas côncavas/alongadas
 * (províncias canadenses vizinhas, por exemplo), um clique "force" mira o CENTRO da bounding
 * box do elemento — se esse centro cair visualmente sobre um território VIZINHO, o clique real
 * de mouse é capturado pelo vizinho, não pelo território pretendido (bug real de automação
 * encontrado durante o gate da Fase 5, ver docs/DECISIONS.md). Para os códigos em
 * `CONCAVE_TERRITORY_CODES`, usa `clickTerritoryPrecise` (foco + teclado) desde a primeira
 * tentativa — o cenário de combate genérico (`setUpCombatScenario`) continua preferindo outro
 * candidato quando um clique por coordenada não bate, mas para a ponte Brasil–África não há
 * candidato alternativo, então aqui evitamos arriscar o clique por coordenada. */
export async function clickTerritory(page: Page, code: string, assets: MapAssets) {
  if (CONCAVE_TERRITORY_CODES.has(code)) {
    await clickTerritoryPrecise(page, code, assets);
    return;
  }
  await territoryButton(page, code, assets).click({ force: true, timeout: 10_000 });
}

/** Alternativa a `clickTerritory` para quando o território é conhecidamente côncavo o
 * bastante para o centro da sua bounding box cair fora da própria forma preenchida em
 * QUALQUER nível de zoom (aproximar não ajuda nesse caso — é uma propriedade geométrica da
 * forma, não de escala). Em vez de depender de coordenada de tela (sempre sujeita a qual
 * elemento está visualmente por cima naquele ponto), foca o `<path role="button" tabIndex=...>`
 * diretamente pelo nó e ativa via teclado (Enter) — o handler `onKeyDown` do território escuta
 * exatamente essa tecla, então isso aciona a mesma lógica de seleção sem passar pelo hit-testing
 * de coordenada do navegador. `dispatchEvent("click")` foi tentado antes disso e não aciona o
 * handler delegado do React de forma confiável nesses elementos SVG. Usado só como recurso
 * pontual quando não há um candidato alternativo para tentar (ex.: a ponte Brasil–África exige
 * especificamente os dois lados da rota). */
export async function clickTerritoryPrecise(page: Page, code: string, assets: MapAssets) {
  const button = territoryButton(page, code, assets);
  await button.focus({ timeout: 5_000 });
  await page.keyboard.press("Enter");
}

/** Clica um território e CONFIRMA que ele (e não um vizinho) acabou marcado com `verifyClass`
 * (`is-selected` para escolher origem/território, `is-target` para escolher alvo/destino) antes
 * de seguir em frente — insiste com mais zoom se não bateu, e cai para o clique preciso (foco +
 * teclado) como último recurso. Existe porque várias rotinas de posicionamento (distribuição
 * inicial espalhada entre vários territórios, reforço de turno) fazem cliques em sequência sem
 * verificar cada um individualmente; quando um território pequeno tem um vizinho visualmente por
 * cima do centro da sua bounding box (bug real de precisão de clique do gate da Fase 5, ver
 * docs/DECISIONS.md), a colocação some silenciosamente em outro território ou não acontece (se o
 * vizinho não pertencer ao jogador), travando o teste num loop de espera que nunca fecha. */
export async function selectTerritoryReliably(page: Page, code: string, assets: MapAssets, verifyClass: "is-selected" | "is-target" = "is-selected") {
  // Tenta primeiro o clique preciso (foco + teclado): não depende de coordenada nem de zoom, e
  // evita o efeito colateral de zooms cumulativos entre chamadas sucessivas (rotinas que colocam
  // reforço em VÁRIOS territórios em sequência, uma chamada por território) — aproximar demais
  // repetidamente pode empurrar o próximo território para fora da viewport, a ponto do clique por
  // coordenada falhar mesmo com `force: true` ("Element is outside of the viewport"), bug real de
  // automação visto no gate da Fase 5 ao escalar para partidas de 4/8 jogadores.
  await clickTerritoryPrecise(page, code, assets);
  let ok = await territoryButton(page, code, assets)
    .evaluate((el, cls) => el.classList.contains(cls), verifyClass, { timeout: 3_000 })
    .catch(() => false);
  if (!ok) await resetMapZoom(page);
  for (let attempt = 0; attempt < 3 && !ok; attempt++) {
    const box = await territoryButton(page, code, assets).boundingBox({ timeout: 5_000 });
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, -400 * (attempt + 1));
      await page.waitForTimeout(150);
    }
    await clickTerritory(page, code, assets);
    ok = await territoryButton(page, code, assets)
      .evaluate((el, cls) => el.classList.contains(cls), verifyClass, { timeout: 3_000 })
      .catch(() => false);
  }
  if (!ok) throw new Error(`Não foi possível selecionar ${code} (clique capturado por um vizinho repetidamente).`);
}

/** Zoom (d3, `scaleExtent([1, 5])`) é estado só do cliente e persiste entre fases da mesma
 * página — depois de aproximar bastante sobre UM território (ex.: para empilhar a reserva nele
 * durante a distribuição inicial), o território OPOSTO pode ficar fora da área visível ou com a
 * bounding box calculada de forma que o clique por coordenada não bata mais nele. Rola a roda
 * do mouse "para fora" repetidamente sobre o centro do mapa para voltar perto da escala mínima
 * (k=1) antes de contar com cliques por coordenada de novo. */
export async function resetMapZoom(page: Page) {
  const svgBox = await page.locator(".world-map").boundingBox({ timeout: 5_000 });
  if (!svgBox) return;
  await page.mouse.move(svgBox.x + svgBox.width / 2, svgBox.y + svgBox.height / 2);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 800);
    await page.waitForTimeout(50);
  }
}

export async function setIdentity(page: Page, nickname: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Apelido" }).fill(nickname);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("heading", { name: "Prepare sua próxima campanha." }).waitFor();
}

export async function createRoom(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Criar sala" }).click();
  await page.getByRole("heading", { name: "SELECIONE O MAPA" }).waitFor();
  await page.getByRole("button", { name: /Clássico/ }).click();
  await page.getByRole("button", { name: "Confirmar mapa" }).click();
  await page.getByRole("heading", { name: "Sala de operações" }).waitFor();
  return (await page.locator(".room-code-card strong").innerText()).trim();
}

export async function joinByCode(page: Page, code: string) {
  await page.getByRole("textbox", { name: "Código da sala" }).fill(code);
  await page.getByRole("button", { name: "Entrar com código" }).click();
  await page.getByRole("heading", { name: "Sala de operações" }).waitFor();
}

/** Define a maior duração de turno disponível (5 minutos) antes de iniciar a partida. Os
 * testes de combate desta suíte fazem várias tentativas de clique/verificação por rodada
 * (contornando o problema de precisão em aglomerados de territórios pequenos — ver
 * `SAFE_ORIGIN_TERRITORY_CODES`) que, somadas, podem ultrapassar os 120s padrão do cronômetro
 * de turno; sem esta margem, o cronômetro real do jogo pode expirar NO MEIO do teste e marcar
 * o próprio jogador ativo como AFK, invalidando tudo que o teste assume sobre de quem é a vez
 * — um sintoma real encontrado durante o gate da Fase 5 (ver docs/DECISIONS.md), não um bug de
 * automação isolado. */
export async function setMaxTurnDuration(host: Page) {
  await setTurnDuration(host, 300);
}

/** Igual a `setMaxTurnDuration`, mas com a duração escolhida — usada pelo teste de AFK em
 * tempo real, que precisa do MENOR valor exposto na interface (2 minutos) para não esperar
 * mais do que o necessário por um turno realmente expirar. */
export async function setTurnDuration(host: Page, seconds: 120 | 180 | 300) {
  await host.getByRole("button", { name: "Abrir configurações da sala" }).click();
  await host.getByLabel("Duração do turno").selectOption(String(seconds));
  await host.getByRole("button", { name: "Fechar modal" }).click();
}

export async function markReadyAndStart(host: Page, players: Page[], nicknames: string[]) {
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

export async function waitForMatchScreen(page: Page) {
  await page.getByRole("img", { name: "Mapa interativo da partida" }).waitFor({ timeout: 20_000 });
}

export async function selectOwnTerritory(page: Page): Promise<void> {
  const territories = page.getByRole("button", { name: /: \d+ tropas?$/ });
  const count = await territories.count();
  for (let i = 0; i < count; i++) {
    await territories.nth(i).click({ force: true, timeout: 3_000 });
    if (await page.locator(".territory-command").isVisible()) return;
  }
  throw new Error("Nenhum território próprio encontrado para posicionar tropas.");
}

/** Territórios grandes, continentais e cercados só por outros territórios grandes — preferidos
 * como origem empilhada nos testes de combate. Evita deliberadamente qualquer território perto
 * de aglomerados de ilhas/províncias pequenas e vizinhas (norte do Canadá, Caribe, Sudeste
 * Asiático/Oceania — os mesmos aglomerados que já tinham exigido tratamento especial de rótulo
 * na Fase 4): um clique no centro da bounding box de um território pequeno nessas regiões
 * frequentemente acerta visualmente o vizinho errado, mesmo depois de aproximar o zoom (bug real
 * de precisão de clique encontrado durante o gate da Fase 5, ver docs/DECISIONS.md) — nenhuma
 * seed determinística evita esses aglomerados de forma confiável, então o mais simples e robusto
 * é não escolher origem ali. */
const SAFE_ORIGIN_TERRITORY_CODES = ["BRA", "ARG", "RUS-C", "CAS", "IRN"];

/** Empilha toda a reserva inicial num território específico (deixa todos os outros com 1
 * tropa — útil para os testes de Fase 5 que precisam tanto de uma origem forte quanto de
 * territórios fracos de 1 tropa para os cenários de rejeição). Diferente de
 * `distributeReserveAndConfirm` (que empilha em cima do primeiro território encontrado em
 * ordem do DOM), permite escolher qual território vira a origem — necessário para evitar
 * regiões com problema conhecido de precisão de clique (ver `SAFE_ORIGIN_TERRITORY_CODES`). */
export async function distributeReserveOntoTerritory(page: Page, territoryId: string, assets: MapAssets) {
  await selectTerritoryReliably(page, territoryId, assets, "is-selected");
  await expect(page.locator(".territory-command")).toBeVisible({ timeout: 5_000 });
  await setStepperToMax(page.locator(".troop-stepper"));
  await page.getByRole("button", { name: "Posicionar" }).click({ timeout: 5_000 });
  const confirmButton = page.getByRole("button", { name: "Confirmar distribuição" });
  await expect(confirmButton).toBeEnabled({ timeout: 10_000 });
  await confirmButton.click({ timeout: 5_000 });
}

/** Escolhe, dentre os territórios do jogador, um dos `SAFE_ORIGIN_TERRITORY_CODES` se possuir
 * algum (preferível — evita o cluster problemático); caso nenhum tenha calhado nesta
 * distribuição aleatória, cai para o primeiro território próprio encontrado. */
export function pickSafeOriginCandidate(ownedTerritoryIds: string[]): string {
  const safe = ownedTerritoryIds.find((id) => SAFE_ORIGIN_TERRITORY_CODES.includes(id));
  return safe ?? ownedTerritoryIds[0]!;
}

/** Empilha toda a reserva inicial num único território (deixa todos os outros com 1 tropa —
 * útil para os testes de Fase 5 que precisam tanto de uma origem forte quanto de territórios
 * fracos de 1 tropa para os cenários de rejeição). */
export async function distributeReserveAndConfirm(page: Page) {
  await selectOwnTerritory(page);
  await setStepperToMax(page.locator(".troop-stepper"));
  await page.getByRole("button", { name: "Posicionar" }).click();
  const confirmButton = page.getByRole("button", { name: "Confirmar distribuição" });
  await expect(confirmButton).toBeEnabled({ timeout: 10_000 });
  await confirmButton.click();
}

export function attachConsoleWatchers(page: Page, label: string, errors: string[]) {
  page.on("pageerror", (err) => errors.push(`[${label} pageerror] ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`[${label} console] ${msg.text()}`);
  });
}

/** Fecha o aviso ("Distribuição concluída...", etc.) se houver um visível. O `.match-notice`
 * é `position: absolute; left: 10px; top: 10px` sobre o próprio painel do mapa — se deixado
 * aberto, um clique real de mouse em qualquer território cujo centro da bounding box caia
 * naquele canto superior esquerdo (territórios do extremo norte, por exemplo) é capturado pelo
 * aviso, não pelo território (bug real de interação encontrado durante o gate da Fase 5, ver
 * docs/DECISIONS.md) — por isso é fechado explicitamente sempre que aparece, em vez de deixado
 * para desaparecer sozinho. */
export async function dismissNoticeIfPresent(page: Page) {
  const notice = page.locator(".match-notice");
  if (await notice.isVisible().catch(() => false)) {
    await notice.locator("button").click({ timeout: 5_000 });
  }
  // O resumo de novos exércitos (Iteração 5.6) é um overlay fixo perto do topo da tela, aberto
  // automaticamente uma vez por turno assim que a fase de reforço começa. Testes escritos antes
  // da 5.6 não sabem fechá-lo; se ficar aberto, pode sobrepor territórios do mapa e capturar
  // cliques `force: true` que deveriam chegar ao SVG por baixo (o "force" do Playwright ainda
  // faz um clique de mouse de verdade na coordenada — quem estiver visualmente por cima recebe
  // o evento, exatamente a mesma classe de bug de precisão de clique já documentada).
  const reinforcementSummary = page.locator(".reinforcement-summary");
  if (await reinforcementSummary.isVisible().catch(() => false)) {
    await reinforcementSummary.getByRole("button", { name: "OK" }).click({ timeout: 5_000 });
  }
}

/** `page.screenshot()` grava direto no disco; neste ambiente Windows, um antivírus/indexador
 * varrendo o arquivo no instante exato da escrita ocasionalmente derruba a chamada com
 * `UNKNOWN: unknown error, open '<path>'` — sem relação nenhuma com o estado da página ou do
 * teste (o mesmo arquivo grava normalmente segundos depois). Tenta de novo algumas vezes com um
 * intervalo curto em vez de falhar o teste inteiro por causa disso. */
export async function screenshotWithRetry(page: Page, path: string, options: Parameters<Page["screenshot"]>[0] = {}, attempts = 4) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await page.screenshot({ ...options, path });
      return;
    } catch (error) {
      if (attempt === attempts) throw error;
      await page.waitForTimeout(400 * attempt);
    }
  }
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export interface ApiTerritory { territoryId: string; ownerId: string | null; troopCount: number }
export interface ApiPlayer {
  playerId: string;
  nickname: string;
  colorId: string;
  troopsToPlace: number;
  regionReinforcements: Record<string, number>;
  hasConfirmedInitialDistribution: boolean;
  isEliminated: boolean;
  eliminatedByPlayerId: string | null;
  status: string;
  hand: Array<{ id: string; symbol: "INFANTRY" | "CAVALRY" | "ARTILLERY" }>;
  cardCount: number;
  hasConqueredThisTurn: boolean;
  objective: MatchObjective | null;
}
export interface ApiMatchState {
  matchId: string;
  phase: string;
  activePlayerId: string | null;
  turnOrder: string[];
  turnNumber: number;
  turnDeadline: string | null;
  pendingConquest: { originTerritoryId: string; conqueredTerritoryId: string; minTroops: number; maxTroops: number } | null;
  winnerId: string | null;
  victoryReason: "OBJECTIVE" | "DOMINATION" | "ELIMINATION" | null;
  winningObjectiveId: string | null;
  victoryAt: string | null;
  territories: ApiTerritory[];
  players: ApiPlayer[];
  revision: number;
  log: Array<{ type: string; message: string }>;
  tradeIndex: number;
}

export async function fetchMatchState(page: Page, matchId: string): Promise<{ status: number; body: { match: ApiMatchState } }> {
  return page.evaluate(
    async ({ base, id }) => {
      const res = await fetch(`${base}/v1/matches/${id}`, { credentials: "include" });
      return { status: res.status, body: await res.json() };
    },
    { base: API_BASE, id: matchId },
  );
}

export async function readMatchIdFromUrlOrStorage(page: Page): Promise<string> {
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

export interface Rig {
  contexts: BrowserContext[];
  pages: Page[];
  nicknames: string[];
  errors: string[];
}

export async function setUpPlayers(browser: Browser, nicknames: string[], contextOptions: BrowserContextOptions = {}): Promise<Rig> {
  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];
  const errors: string[] = [];
  for (let i = 0; i < nicknames.length; i++) {
    const context = await browser.newContext(contextOptions);
    contexts.push(context);
    const p = await context.newPage();
    attachConsoleWatchers(p, `p${i}`, errors);
    pages.push(p);
  }
  return { contexts, pages, nicknames, errors };
}

export async function closeRig(rig: Rig) {
  for (const context of rig.contexts) await context.close();
}

/** Cria uma sala com N jogadores, todos prontos, partida iniciada e todos na tela de partida. */
export async function createReadyMatch(
  browser: Browser,
  nicknames: string[],
  options: { maxTurnDuration?: boolean; turnDurationSeconds?: 120 | 180 | 300; contextOptions?: BrowserContextOptions } = {},
): Promise<Rig> {
  const rig = await setUpPlayers(browser, nicknames, options.contextOptions);
  const host = rig.pages[0]!;
  await setIdentity(host, nicknames[0]!);
  const roomCode = await createRoom(host);
  for (let i = 1; i < nicknames.length; i++) {
    await setIdentity(rig.pages[i]!, nicknames[i]!);
    await joinByCode(rig.pages[i]!, roomCode);
  }
  if (options.turnDurationSeconds) await setTurnDuration(host, options.turnDurationSeconds);
  else if (options.maxTurnDuration) await setMaxTurnDuration(host);
  await markReadyAndStart(host, rig.pages, nicknames);
  for (const p of rig.pages) await waitForMatchScreen(p);
  return rig;
}

/** Espalha 1 tropa por território (todos ficam com 2) em vez de empilhar tudo num só —
 * usado quando o teste precisa de vários candidatos fortes de origem em vez de um único
 * território empilhado (ex.: suítes de 4/8 jogadores, remanejamento). Requer o playerId do
 * próprio jogador (evita depender do localStorage, que varia por página/contexto). */
export async function spreadReserveAndConfirm(page: Page, matchId: string, playerId: string, assets: MapAssets) {
  const state = (await fetchMatchState(page, matchId)).body.match;
  const self = state.players.find((p) => p.playerId === playerId)!;
  const owned = state.territories.filter((t) => t.ownerId === playerId);
  let remaining = self.troopsToPlace;
  // Dá uma volta completa pelos territórios próprios por passagem, adicionando 1 tropa de cada
  // vez, repetindo passagens até esgotar a reserva — com poucos territórios e muita reserva
  // (partidas de mais jogadores, onde cada um começa com menos territórios), uma única volta não
  // é suficiente para zerar `troopsToPlace`. Espera a confirmação do servidor depois de CADA
  // colocação antes de seguir para a próxima: sem isso, cliques em sequência rápida disparam a
  // próxima ação ainda com `expectedRevision` desatualizado (o cliente só atualiza a revisão ao
  // receber de volta o broadcast da ação anterior), e o servidor rejeita silenciosamente a
  // colocação — a reserva nunca chega a zero e o botão de confirmar não habilita.
  while (remaining > 0) {
    for (const territory of owned) {
      if (remaining <= 0) break;
      const expectedRemaining = remaining - 1;
      await selectTerritoryReliably(page, territory.territoryId, assets, "is-selected");
      // O stepper já nasce com valor 1 ao selecionar um território novo — nada a ajustar aqui.
      await page.getByRole("button", { name: "Posicionar" }).click();
      await waitForMatchCondition(page, matchId, (m) => (m.players.find((p) => p.playerId === playerId)?.troopsToPlace ?? -1) === expectedRemaining, 10_000);
      remaining = expectedRemaining;
    }
  }
  const confirmButton = page.getByRole("button", { name: "Confirmar distribuição" });
  await expect(confirmButton).toBeEnabled({ timeout: 10_000 });
  await confirmButton.click();
}

/** Seleciona `territoryId`, preenche o campo de quantidade com `amount` e clica Posicionar, com
 * timeouts curtos e explícitos para falhar rápido em vez de travar até o limite geral do teste
 * quando algo não fica interativo como esperado. IMPORTANTE: o campo de quantidade no reforço de
 * turno aceita até `troopsToPlace (livre) + regionReinforcements[região do território selecionado]`
 * somados — preencher o `max` do campo às cegas para uma colocação regional colocaria também
 * TODA a reserva livre no mesmo território, esvaziando o que sobraria para as demais regiões ou
 * para a origem preferida. Por isso `amount` é sempre explícito aqui, nunca lido do atributo `max`. */
async function placeAmountOn(page: Page, territoryId: string, amount: number, assets: MapAssets) {
  await selectTerritoryReliably(page, territoryId, assets, "is-selected");
  await setStepperValue(page.locator(".troop-stepper"), amount);
  const placeButton = page.getByRole("button", { name: "Posicionar" });
  await expect(placeButton).toBeEnabled({ timeout: 10_000 });
  await placeButton.click({ timeout: 5_000 });
}

/** Iteração 5.7: o `TroopStepper` deixou de usar `<input type="number">` (setas nativas feias,
 * incompatível com o pedido de UI própria) — o valor agora só muda por teclado (Home/End/setas)
 * ou pelos botões −/+/Máximo. `Home` sempre leva ao mínimo (sempre 1 nos três usos do stepper:
 * distribuição/reforço, remanejamento e avanço pós-conquista), então subir com `ArrowUp` a partir
 * daí alcança qualquer valor exato de forma determinística, sem depender do valor atual na tela. */
export async function setStepperValue(group: Locator, targetValue: number) {
  await expect(group).toBeVisible({ timeout: 10_000 });
  await group.press("Home");
  for (let i = 1; i < targetValue; i++) await group.press("ArrowUp");
}

/** Atalho para quando o alvo é sempre o máximo permitido (ex.: avançar o máximo pós-conquista,
 * ou despejar toda a reserva num único território) — usa a tecla `End`, que o stepper já mapeia
 * para `max`, em vez de descobrir e contar até o valor numérico exato. */
export async function setStepperToMax(group: Locator) {
  await expect(group).toBeVisible({ timeout: 10_000 });
  await group.press("End");
}

export async function confirmReinforcementViaUi(page: Page, matchId: string, assets: MapAssets, preferredTerritoryId?: string) {
  const state = (await fetchMatchState(page, matchId)).body.match;
  const activeId = state.activePlayerId!;
  const active = state.players.find((p) => p.playerId === activeId)!;
  for (const [regionId, amount] of Object.entries(active.regionReinforcements)) {
    if (amount <= 0) continue;
    const territory = state.territories.find((t) => t.ownerId === activeId && assets.regionByCode.get(t.territoryId) === regionId);
    if (!territory) continue;
    await placeAmountOn(page, territory.territoryId, amount, assets);
    await waitForMatchCondition(page, matchId, (m) => m.players.find((pl) => pl.playerId === activeId)!.regionReinforcements[regionId] !== amount, 10_000);
  }
  const refreshed = (await fetchMatchState(page, matchId)).body.match;
  const activeNow = refreshed.players.find((p) => p.playerId === activeId)!;
  if (activeNow.troopsToPlace > 0) {
    const territory = preferredTerritoryId
      ? refreshed.territories.find((t) => t.territoryId === preferredTerritoryId && t.ownerId === activeId)
      : refreshed.territories.find((t) => t.ownerId === activeId);
    if (!territory) throw new Error("Território para reforço não encontrado.");
    await placeAmountOn(page, territory.territoryId, activeNow.troopsToPlace, assets);
  }
  await waitForMatchCondition(page, matchId, (m) => m.players.find((pl) => pl.playerId === activeId)!.troopsToPlace === 0, 10_000);
  const confirmButton = page.getByRole("button", { name: "Confirmar reforço" });
  await expect(confirmButton).toBeEnabled({ timeout: 10_000 });
  await confirmButton.click({ timeout: 5_000 });
}

/** Espera até que `fetchMatchState` satisfaça `predicate`, repolindo a cada 300ms. */
export async function waitForMatchCondition(
  page: Page,
  matchId: string,
  predicate: (state: ApiMatchState) => boolean,
  timeoutMs = 20_000,
): Promise<ApiMatchState> {
  const start = Date.now();
  for (;;) {
    const { body } = await fetchMatchState(page, matchId);
    if (predicate(body.match)) return body.match;
    if (Date.now() - start > timeoutMs) throw new Error("Tempo esgotado esperando condição da partida.");
    await page.waitForTimeout(300);
  }
}

export interface AttackResultView {
  attackerDice: number[];
  defenderDice: number[];
  attackerLosses: number;
  defenderLosses: number;
  conquered: boolean;
}

/** Lê o resultado do ataque depois que a rolagem termina — nunca calcula nada, só interpreta o
 * que a interface já mostra. Caminho comum (não conquistou): o card compacto `.attack-result-card`
 * (Iteração 5.8) fica visível, as baixas vêm dos dois parágrafos `.attack-result-card__loss` e os
 * dados (escondidos por padrão) saem do popover "Ver dados" do próprio card. Quando a rolagem
 * CONQUISTA, a correção do gate visual da 5.8 esconde o card por completo assim que
 * `match.pendingConquest` existir — no servidor real isso chega tão junto do próprio
 * ATTACK_RESOLVED que o card nunca chega a ser pintado (ver match-room.tsx/attack-panel.tsx) —
 * então cai direto para o registro da partida (`.match-log`), que o backend inclui na íntegra
 * (dados E baixas) na mensagem do evento `ATTACK_RESOLVED` (ver `match-service.ts`) exatamente
 * para continuar sendo o registro completo mesmo com a interface compacta. */
/** Iteração 8.2: "Atacar novamente" passou a repetir o MESMO ataque com um clique. Rotinas que
 * recompõem o cenário e escolhem origem/alvo de novo pela interface limpam a seleção com Escape
 * (o mesmo cancelamento disponível ao jogador) em vez de usar aquele botão. */
export async function clearAttackSelection(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.locator(".attack-result-card")).toBeHidden({ timeout: 5_000 });
}

export async function readAttackResult(page: Page): Promise<AttackResultView> {
  const card = page.locator(".attack-result-card");
  const conquestBar = page.locator(".conquest-move");
  await expect(card.or(conquestBar)).toBeVisible({ timeout: 10_000 });
  if (await conquestBar.isVisible().catch(() => false)) {
    return { ...(await readFullAttackResultFromLog(page)), conquered: true };
  }
  // Iteração 8.2: as baixas aparecem com o nome do território ("África Central −2 · Angola −1");
  // o lado vem do atributo `data-side`.
  const attackerLossText = await card.locator('.attack-result-card__loss[data-side="attacker"]').innerText();
  const defenderLossText = await card.locator('.attack-result-card__loss[data-side="defender"]').innerText();
  const lossTexts = [attackerLossText, defenderLossText];
  const attackerLosses = Number(/−(\d+)/.exec(attackerLossText)?.[1] ?? NaN);
  const defenderLosses = Number(/−(\d+)/.exec(defenderLossText)?.[1] ?? NaN);
  if (Number.isNaN(attackerLosses) || Number.isNaN(defenderLosses)) {
    throw new Error(`Não foi possível interpretar as baixas do card de resultado: ${lossTexts.join(" | ")}`);
  }
  const { attackerDice, defenderDice } = await readDiceFromDisclosure(card);
  return { attackerDice, defenderDice, attackerLosses, defenderLosses, conquered: false };
}

async function readDiceFromDisclosure(card: Locator): Promise<{ attackerDice: number[]; defenderDice: number[] }> {
  const toggle = card.getByRole("button", { name: /Ver dados/i });
  await toggle.click();
  const popover = card.locator(".dice-popover");
  await expect(popover).toBeVisible({ timeout: 5_000 });
  const sides = popover.locator(".dice-popover__sides > div");
  const attackerDice = await readDieValues(sides.nth(0));
  const defenderDice = await readDieValues(sides.nth(1));
  await card.getByRole("button", { name: /dados/i }).click();
  await expect(popover).not.toBeVisible({ timeout: 5_000 });
  return { attackerDice, defenderDice };
}

async function readFullAttackResultFromLog(page: Page): Promise<{ attackerDice: number[]; defenderDice: number[]; attackerLosses: number; defenderLosses: number }> {
  const wasOpen = (await page.locator(".match-log.is-open").count()) > 0;
  const entry = page.locator(".match-log li").filter({ has: page.locator("b", { hasText: "ATAQUE" }) }).last();
  // Numa rolagem conquistadora, o `AttackPanel` inteiro (inclusive o indicador de dado rolando)
  // some assim que `pendingConquest` chega, então `diceRolling` continua `true` no estado do React
  // por até ~520ms sem nenhum elemento visível que o teste possa esperar. O mesmo efeito que fecha
  // o log enquanto `diceRolling || pendingConquest` for verdadeiro (ver match-room.tsx) dispara de
  // novo quando esse temporizador zera, fechando o log se ele tiver sido aberto antes disso —
  // em vez de adivinhar esse atraso com um `waitForTimeout`, reabre e tenta de novo até o log
  // ficar aberto de fato (o efeito só volta a fechar por causa do próprio `diceRolling`, nunca
  // depois que ele já assentou em `false`).
  let message: string | null = null;
  for (let attempt = 0; attempt < 6 && message === null; attempt++) {
    if ((await page.locator(".match-log.is-open").count()) === 0) await page.locator(".match-log > button").click();
    try {
      await expect(entry).toBeVisible({ timeout: 2_000 });
      message = await entry.locator("span").innerText();
    } catch {
      // Fechado de novo pelo efeito — tenta reabrir na próxima iteração.
    }
  }
  if (message === null) throw new Error("O registro da partida não ficou aberto tempo suficiente para ler o resultado da rolagem.");
  if (!wasOpen) await page.locator(".match-log > button").click();
  const parsed = /dados atacante \[([^\]]*)\] × dados defensor \[([^\]]*)\] — atacante perdeu (\d+), defensor perdeu (\d+)/.exec(message);
  if (!parsed) throw new Error(`Não foi possível interpretar o resultado no log: ${message}`);
  const parseDice = (text: string) => text.split(",").map((value) => Number(value.trim())).filter((value) => !Number.isNaN(value));
  return { attackerDice: parseDice(parsed[1]!), defenderDice: parseDice(parsed[2]!), attackerLosses: Number(parsed[3]), defenderLosses: Number(parsed[4]) };
}

/** Lê os valores (via `aria-label`) dos dados `.battle-die` de dentro de um grupo do popover
 * "Ver dados" (`.dice-popover__sides > div`). */
export async function readDieValues(group: Locator): Promise<number[]> {
  const labels = await group.locator(".battle-die").evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label") ?? ""));
  return labels.map((label) => Number(/:\s*(\d+)/.exec(label)?.[1] ?? NaN));
}

/** Reimplementa a matemática de combate (comparação par a par, maior primeiro, empate
 * favorece a defesa) a partir dos dados anunciados pelo servidor, para validar em cima de
 * rolagens REAIS e aleatórias (em vez de depender de uma seed fixa) que o servidor aplicou a
 * regra corretamente. */
export function expectedLosses(attackerDice: number[], defenderDice: number[]): { attackerLosses: number; defenderLosses: number } {
  const a = [...attackerDice].sort((x, y) => y - x);
  const d = [...defenderDice].sort((x, y) => y - x);
  const pairs = Math.min(a.length, d.length);
  let attackerLosses = 0;
  let defenderLosses = 0;
  for (let i = 0; i < pairs; i++) {
    if (a[i]! > d[i]!) defenderLosses += 1;
    else attackerLosses += 1; // empate favorece a defesa
  }
  return { attackerLosses, defenderLosses };
}
