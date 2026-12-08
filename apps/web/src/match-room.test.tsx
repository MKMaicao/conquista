import { mockMatchState, type MatchState } from "@conquista/shared";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAP_WIDTH, MatchRoom, TROOP_MARKER_RADIUS_PX, TROOP_MARKER_SELECTED_RADIUS_PX } from "./match-room";

// Usa fileURLToPath (não `new URL(...)`) porque no ambiente jsdom do Vitest o
// global `URL` é o polyfill do jsdom, não a classe `url.URL` do Node — e o
// `fs.readFileSync` rejeita esse objeto com "The URL must be of scheme file"
// mesmo representando um caminho file:// válido.
const publicMapsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/maps/classic");
const officialGeometry = JSON.parse(readFileSync(path.join(publicMapsDir, "territorios.geojson"), "utf8")) as typeof geometry;
const officialRoutes = JSON.parse(readFileSync(path.join(publicMapsDir, "conexoes.json"), "utf8")) as {
  territories: Array<{ code: string; neighbors: Array<{ code: string; type: string }> }>;
};

type Listener = (...args: never[]) => void;
const fakeSocket = vi.hoisted(() => {
  const listeners = new Map<string, Set<Listener>>();
  const socket = {
    on: vi.fn((event: string, listener: Listener) => { const set = listeners.get(event) ?? new Set<Listener>(); set.add(listener); listeners.set(event, set); return socket; }),
    off: vi.fn(() => { listeners.clear(); return socket; }),
    emit: vi.fn(),
    connect: vi.fn(() => { listeners.get("connect")?.forEach((listener) => listener()); return socket; }),
    disconnect: vi.fn(() => socket),
    trigger(event: string, payload: unknown) { listeners.get(event)?.forEach((listener) => listener(payload as never)); },
    reset() { listeners.clear(); socket.on.mockClear(); socket.off.mockClear(); socket.emit.mockClear(); socket.connect.mockClear(); socket.disconnect.mockClear(); },
  };
  return socket;
});
vi.mock("socket.io-client", () => ({ io: () => fakeSocket }));

const geometry = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { code: "CAN-P", name: "Canadá Pacífico", label: [-120, 55] }, geometry: { type: "Polygon", coordinates: [[[-130, 50], [-110, 50], [-110, 65], [-130, 65], [-130, 50]]] } },
    { type: "Feature", properties: { code: "USA-W", name: "Estados Unidos Oeste", label: [-105, 38] }, geometry: { type: "Polygon", coordinates: [[[-115, 30], [-95, 30], [-95, 45], [-115, 45], [-115, 30]]] } },
  ],
};
const routes = { territories: [{ code: "CAN-P", neighbors: [{ code: "USA-W", type: "terrestre" }] }, { code: "USA-W", neighbors: [{ code: "CAN-P", type: "terrestre" }] }] };
let state: MatchState;
function response(body: unknown) { return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }); }

beforeEach(() => {
  state = structuredClone(mockMatchState);
  fakeSocket.reset();
  vi.stubGlobal("crypto", { randomUUID: vi.fn(() => "00000000-0000-4000-8000-000000000001") });
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("/v1/matches/")) return response({ match: state });
    if (url.endsWith("territorios.geojson")) return response(geometry);
    if (url.endsWith("conexoes.json")) return response(routes);
    return response({});
  }));
  localStorage.clear();
});

describe("MatchRoom", () => {
  it("mostra a mão privada, envia uma troca válida e mantém símbolos dos adversários ocultos", async () => {
    state.phase = "TURN_REINFORCEMENT"; state.activePlayerId = "player-1";
    state.players[0]!.hand = [{ id: "inf-1", symbol: "INFANTRY" }, { id: "cav-1", symbol: "CAVALRY" }, { id: "art-1", symbol: "ARTILLERY" }];
    state.players[0]!.cardCount = 3;
    state.players[1]!.hand = [];
    state.players[1]!.cardCount = 4;
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await user.click(await screen.findByRole("button", { name: /Cartas 3 cartas/i }));
    await user.click(screen.getByRole("button", { name: "Infantaria" }));
    await user.click(screen.getByRole("button", { name: "Cavalaria" }));
    await user.click(screen.getByRole("button", { name: "Artilharia" }));
    expect(screen.getByText("Conjunto válido. A troca será confirmada pelo servidor.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Trocar cartas" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:trade-cards", { actionId: "00000000-0000-4000-8000-000000000001", expectedRevision: state.revision, cardIds: ["inf-1", "cav-1", "art-1"] });
    await user.click(screen.getByRole("button", { name: "Fechar modal" }));
    // O modal (Radix Dialog + AnimatePresence) só desmonta depois da transição de saída —
    // sem esperar isso, o clique seguinte ainda bate num overlay marcado aria-hidden sobre
    // o resto da página (mesmo padrão de animação assíncrona já tratado no teste de
    // "snapshots completos" abaixo, lá para a ABERTURA em vez do fechamento).
    await waitFor(() => expect(screen.queryByRole("button", { name: "Fechar modal" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /Jogadores/i }));
    // A gaveta de jogadores também entra animada (começa com opacidade 0): numa máquina lenta
    // (CI) o texto já existe antes de ficar visível, então espera a entrada terminar.
    await waitFor(() => expect(screen.getByText(/4 cartas/)).toBeVisible());
    expect(screen.queryAllByText("Infantaria")).toHaveLength(0);
  });

  it("destaca a troca obrigatória e bloqueia confirmar reforços", async () => {
    state.phase = "TURN_REINFORCEMENT"; state.activePlayerId = "player-1";
    state.players[0]!.troopsToPlace = 0;
    state.players[0]!.hand = [
      { id: "1", symbol: "INFANTRY" }, { id: "2", symbol: "INFANTRY" }, { id: "3", symbol: "INFANTRY" },
      { id: "4", symbol: "CAVALRY" }, { id: "5", symbol: "ARTILLERY" },
    ];
    state.players[0]!.cardCount = 5;
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    expect(await screen.findByRole("button", { name: /Cartas 5 cartas · Troca obrigatória/i })).toHaveClass("is-mandatory");
    expect(screen.getByText("Troque cartas antes de confirmar")).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirmar reforço" })).toBeDisabled();
  });

  it("renderiza territórios e posiciona tropas próprias com a revisão atual", async () => {
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    const territory = await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" });
    expect(screen.getByRole("img", { name: "Mapa interativo da partida" })).toBeVisible();
    await user.click(territory);
    screen.getByRole("group", { name: "Quantidade de tropas" }).focus();
    await user.keyboard("{ArrowUp}");
    await user.click(screen.getByRole("button", { name: "Posicionar" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:troops-placed", {
      actionId: "00000000-0000-4000-8000-000000000001", expectedRevision: state.revision, territoryId: "CAN-P", troopCount: 2,
    });
  });

  it("mantém confirmação desabilitada com reserva e emite quando a reserva chega a zero", async () => {
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    const confirm = await screen.findByRole("button", { name: "Confirmar distribuição" });
    expect(confirm).toBeDisabled();
    act(() => fakeSocket.trigger("match:troops-placed", { territoryId: "CAN-P", ownerId: "player-1", troopCount: 5, playerTroopsToPlace: 0, revision: 4 }));
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:player-confirmed", expect.objectContaining({ expectedRevision: 4 }));
  });

  it("aplica deltas de confirmação e snapshots completos", async () => {
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await screen.findByRole("img", { name: "Mapa interativo da partida" });
    act(() => fakeSocket.trigger("match:player-confirmed", { playerId: "player-1", revision: 4 }));
    expect(screen.getByText("Distribuição confirmada — aguardando os demais.")).toBeVisible();
    const snapshot = structuredClone(state);
    snapshot.revision = 5;
    snapshot.players[0]!.troopsToPlace = 7;
    snapshot.players[0]!.hasConfirmedInitialDistribution = false;
    act(() => fakeSocket.trigger("match:state", { state: snapshot }));
    expect(await screen.findByText("Você tem 7 tropas para distribuir.")).toBeVisible();
    await userEvent.setup().click(screen.getByRole("button", { name: /Jogadores/i }));
    // O modal (Radix Dialog) abre com uma transição de opacidade — espera o
    // fim dela em vez de checar visibilidade no mesmo tick do clique.
    await waitFor(() => expect(screen.getByText("Comandante Silva · VOCÊ")).toBeVisible());
    expect(screen.queryByText("reserva", { exact: false })).not.toBeInTheDocument();
  });

  it("renderiza todos os pares marítimos oficiais, preserva a ponte flagship e divide o antimeridiano", async () => {
    vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/v1/matches/")) return response({ match: state });
      if (url.endsWith("territorios.geojson")) return response(officialGeometry);
      if (url.endsWith("conexoes.json")) return response(officialRoutes);
      return response({});
    });
    const { container } = render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await screen.findByRole("img", { name: "Mapa interativo da partida" });
    const uniqueSeaPairs = new Set(officialRoutes.territories.flatMap((territory) => territory.neighbors
      .filter((neighbor) => neighbor.type === "marítima")
      .map((neighbor) => [territory.code, neighbor.code].sort().join("|"))));
    await waitFor(() => expect(container.querySelectorAll(".sea-routes [data-route-key]")).toHaveLength(uniqueSeaPairs.size));
    expect(uniqueSeaPairs.size).toBe(35);
    expect(container.querySelectorAll(".sea-routes line")).toHaveLength(uniqueSeaPairs.size + 1);
    expect(container.querySelector('[data-route-key="BRA|WAF"] line')).toHaveClass("is-flagship");
    const antimeridian = container.querySelector('[data-route-key="RUS-E|USA-AK"]');
    expect(antimeridian).toHaveClass("is-antimeridian");
    const segments = [...antimeridian!.querySelectorAll("line")];
    expect(segments).toHaveLength(2);
    for (const segment of segments) {
      const width = Math.abs(Number(segment.getAttribute("x2")) - Number(segment.getAttribute("x1")));
      expect(width).toBeLessThanOrEqual(MAP_WIDTH / 2);
    }
  });

  it("revela o nome visual ao focar um território mesmo no zoom inicial", async () => {
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    const territory = await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" });
    expect(document.querySelector('[data-territory-label="CAN-P"]')).not.toHaveClass("is-visible");
    territory.focus();
    await waitFor(() => expect(document.querySelector('[data-territory-label="CAN-P"]')).toHaveClass("is-visible"));
  });

  it("mantém o marcador contra-escalado e destaca somente o marcador selecionado", async () => {
    const user = userEvent.setup();
    const { container } = render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    const territory = await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" });
    const marker = container.querySelector('[data-troop-marker="CAN-P"]');
    expect(marker).toHaveAttribute("transform", expect.stringContaining("scale(1)"));
    expect(marker?.querySelector("circle")).toHaveAttribute("r", String(TROOP_MARKER_RADIUS_PX));
    expect(marker).toHaveAttribute("pointer-events", "none");
    await user.click(territory);
    expect(marker).toHaveClass("is-selected");
    expect(marker?.querySelector("circle")).toHaveAttribute("r", String(TROOP_MARKER_SELECTED_RADIUS_PX));
  });

  it("tabuleiro: número escuro em território amarelo e plaqueta de bônus com o valor do ruleset", async () => {
    state.players = state.players.map((player) => player.playerId === "player-1" ? { ...player, colorId: "yellow" } : player.colorId === "yellow" ? { ...player, colorId: "cyan" } : player);
    const regionGeometry = structuredClone(geometry);
    for (const feature of regionGeometry.features) (feature.properties as { region?: string }).region = "north_core";
    vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/v1/matches/")) return response({ match: state });
      if (url.endsWith("territorios.geojson")) return response(regionGeometry);
      if (url.endsWith("conexoes.json")) return response(routes);
      return response({});
    });
    const { container } = render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" });
    expect(container.querySelector('[data-troop-marker="CAN-P"]')).toHaveClass("is-light");
    expect(container.querySelector('[data-troop-marker="USA-W"]')).not.toHaveClass("is-light");
    expect(screen.getByRole("listitem", { name: "América do Norte: +7 tropas" })).toBeInTheDocument();
    expect(container.querySelectorAll("[data-region-plate]")).toHaveLength(1);
  });

  it("usa o nome simplificado no aria-label, no rótulo e no painel selecionado", async () => {
    const renamedGeometry = structuredClone(geometry);
    renamedGeometry.features[0]!.properties.name = "Brasil e Paraguai";
    vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/v1/matches/")) return response({ match: state });
      if (url.endsWith("territorios.geojson")) return response(renamedGeometry);
      if (url.endsWith("conexoes.json")) return response(routes);
      return response({});
    });
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    const territory = await screen.findByRole("button", { name: "Brasil: 3 tropas" });
    territory.focus();
    await waitFor(() => expect(screen.getByText("Brasil", { selector: ".territory-labels text" })).toBeVisible());
    await user.click(territory);
    expect(screen.getByText("Brasil", { selector: ".territory-command strong" })).toBeVisible();
    expect(screen.queryByText("Brasil e Paraguai")).not.toBeInTheDocument();
  });

  it("seleciona origem e apenas alvo adjacente e emite ataque com dados válidos", async () => {
    state.phase = "TURN_ATTACK"; state.activePlayerId = "player-1"; state.turnNumber = 1;
    const user = userEvent.setup();
    const { container } = render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await user.click(await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" }));
    expect(container.querySelector('[aria-label="Estados Unidos Oeste: 2 tropas"]')).toHaveClass("is-valid-target");
    await user.click(screen.getByRole("button", { name: "Estados Unidos Oeste: 2 tropas" }));
    // Iteração 5.8: a barra de confirmação compacta não mostra mais a contagem de dados nem
    // nunca mostrou seletor manual — só nomes reais, tropas atuais e o botão Atacar.
    const confirmBar = screen.getByRole("complementary", { name: "Confirmar ataque" });
    expect(confirmBar).toHaveTextContent("Canadá Pacífico");
    expect(confirmBar).toHaveTextContent("Estados Unidos Oeste");
    expect(screen.queryByRole("combobox", { name: "Dados do atacante" })).not.toBeInTheDocument();
    expect(screen.queryByText(/dados$/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Atacar" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:attack", { actionId: "00000000-0000-4000-8000-000000000001", expectedRevision: state.revision, originTerritoryId: "CAN-P", targetTerritoryId: "USA-W" });
  });

  it("atualiza a instrução contextual e o indicador de fase", async () => {
    state.phase = "TURN_ATTACK"; state.activePlayerId = "player-1"; state.turnNumber = 2;
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    expect(await screen.findByText("Selecione um território seu com pelo menos 2 tropas.")).toBeVisible();
    expect(screen.getByText("Ataque", { selector: ".phase-indicator .is-current span" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Canadá Pacífico: 3 tropas" }));
    expect(screen.getByText("Escolha um território inimigo vizinho de Canadá Pacífico.")).toBeVisible();
  });

  it("não mostra objetivo secreto em uma partida de dominação", async () => {
    state.settings.victoryMode = "DOMINATION";
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await screen.findByRole("img", { name: "Mapa interativo da partida" });
    expect(screen.queryByRole("button", { name: /Objetivo/i })).not.toBeInTheDocument();
  });

  it("stepper respeita mínimo e máximo de tropas", async () => {
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await user.click(await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" }));
    const stepper = screen.getByRole("group", { name: "Quantidade de tropas" });
    expect(screen.getByRole("button", { name: "Diminuir tropas" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /^Máximo/ }));
    expect(stepper.querySelector("output")).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: "Aumentar tropas" })).toBeDisabled();
  });

  it("exibe resultado compacto e dados sob demanda após o resultado autoritativo", async () => {
    state.phase = "TURN_ATTACK"; state.activePlayerId = "player-1";
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    // Seleciona a origem antes do resultado chegar — "Atacar novamente" só aparece quando o
    // componente sabe (via `selected.troopCount`) que a origem ainda tem mais de 1 tropa.
    await user.click(await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" }));
    act(() => fakeSocket.trigger("match:attack-resolved", { originTerritoryId: "CAN-P", targetTerritoryId: "USA-W", attackerDice: [6, 4], defenderDice: [5, 2], attackerLosses: 0, defenderLosses: 2, conquered: false, eliminatedPlayerId: null, revision: 4 }));
    // Iteração 8.2: sem espera artificial depois da resposta do servidor — o resultado aparece já.
    expect(screen.queryByRole("status", { name: "Processando resultado do ataque" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Resultado do ataque")).toBeVisible();
    expect(screen.getByLabelText("Canadá Pacífico (atacante): −0")).toBeVisible();
    expect(screen.getByLabelText("Estados Unidos Oeste (defensor): −2")).toBeVisible();
    expect(screen.getByRole("button", { name: "Atacar novamente" })).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Recuar" }).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Ver dados do ataque" }));
    expect(screen.getByRole("dialog", { name: "Detalhes dos dados" })).toBeVisible();
    expect(screen.getByText("6 × 5")).toBeVisible();
  });

  it("doca de combate: Atacar novamente fica no lugar de Atacar e repete o mesmo ataque com um clique", async () => {
    state.phase = "TURN_ATTACK"; state.activePlayerId = "player-1";
    const attackEmits = () => fakeSocket.emit.mock.calls.filter(([event]) => event === "match:attack").length;
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await user.click(await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" }));
    // Estado carregado (inclusive por reconexão) não traz evento de ataque: nenhum efeito na tela.
    expect(document.querySelector(".combat-fx__impact")).toBeNull();
    expect(screen.getByText("Escolha um território inimigo vizinho de Canadá Pacífico.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Estados Unidos Oeste: 2 tropas" }));
    // Depois de escolher o alvo, a dica de seleção some: a ordem curta fica só na doca.
    expect(screen.queryByText("Escolha um território inimigo vizinho de Canadá Pacífico.")).not.toBeInTheDocument();
    const attackButton = screen.getByRole("button", { name: "Atacar" });
    await user.click(attackButton);
    expect(attackEmits()).toBe(1);
    // Enquanto o servidor não responde: um dado pequeno no próprio botão, sem segundo envio.
    expect(screen.getByRole("status", { name: "Processando resultado do ataque" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Atacando/ }));
    expect(attackEmits()).toBe(1);
    act(() => fakeSocket.trigger("match:attack-resolved", { originTerritoryId: "CAN-P", targetTerritoryId: "USA-W", attackerDice: [3, 2], defenderDice: [5, 4], attackerLosses: 2, defenderLosses: 0, conquered: false, eliminatedPlayerId: null, revision: 4 }));
    // Iteração 8.3: impacto no alvo e baixa junto ao contador de quem perdeu tropas (só o atacante aqui).
    expect(document.querySelector(".combat-fx__impact")).not.toBeNull();
    expect(document.querySelector('[data-loss-badge="attacker"]')?.textContent).toBe("−2");
    expect(document.querySelector('[data-loss-badge="defender"]')).toBeNull();
    const again = screen.getByRole("button", { name: "Atacar novamente" });
    expect(again).toBe(attackButton);
    expect(screen.getByRole("button", { name: "Recuar" })).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Detalhes dos dados" })).not.toBeInTheDocument();
    await user.click(again);
    expect(attackEmits()).toBe(2);
    expect(fakeSocket.emit).toHaveBeenLastCalledWith("match:attack", expect.objectContaining({ originTerritoryId: "CAN-P", targetTerritoryId: "USA-W" }));
  });

  it("mantém o avanço obrigatório em barra compacta e emite a escolha", async () => {
    state.phase = "TURN_ATTACK"; state.activePlayerId = "player-1"; state.pendingConquest = { originTerritoryId: "CAN-P", conqueredTerritoryId: "USA-W", minTroops: 1, maxTroops: 2 };
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    const stepper = await screen.findByRole("group", { name: "Tropas para avançar" });
    stepper.focus();
    await user.keyboard("{ArrowUp}");
    await user.click(screen.getByRole("button", { name: "Confirmar avanço" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:post-conquest-move", expect.objectContaining({ troopCount: 2 }));
    expect(screen.queryByRole("complementary", { name: "Painel de ataque" })).not.toBeInTheDocument();
  });

  it("some com o card de resultado e o popover de dados assim que a conquista fica pendente, e volta ao HUD normal depois de confirmar o avanço", async () => {
    state.phase = "TURN_ATTACK"; state.activePlayerId = "player-1";
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await user.click(await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" }));
    // Rolagem que conquista: o resultado chega primeiro (ATTACK_RESOLVED), o pendingConquest só
    // aparece depois, num `match:state` separado — exatamente a janela real entre os dois eventos.
    act(() => fakeSocket.trigger("match:attack-resolved", { originTerritoryId: "CAN-P", targetTerritoryId: "USA-W", attackerDice: [6, 4], defenderDice: [1, 1], attackerLosses: 0, defenderLosses: 2, conquered: true, eliminatedPlayerId: null, revision: 4 }));
    // Iteração 8.3: a rolagem que conquista não reabre nenhum menu de resultado — o momento fica no
    // tabuleiro (impacto e baixa junto ao contador) e a faixa passa direto à pergunta do avanço.
    expect(document.querySelector('[data-loss-badge="defender"]')?.textContent).toBe("−2");
    expect(screen.queryByLabelText("Resultado do ataque")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Atacar novamente" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver dados do ataque" })).not.toBeInTheDocument();

    const stateWithPendingConquest: MatchState = { ...state, revision: 5, pendingConquest: { originTerritoryId: "CAN-P", conqueredTerritoryId: "USA-W", minTroops: 1, maxTroops: 2 } };
    act(() => fakeSocket.trigger("match:state", { state: stateWithPendingConquest }));
    // Único painel na tela: o card de resultado desaparece por completo, só a barra compacta de
    // conquista permanece — nunca os dois ao mesmo tempo.
    expect(screen.queryByLabelText("Resultado do ataque")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Detalhes dos dados" })).not.toBeInTheDocument();
    const conquestBar = await screen.findByRole("dialog", { name: /Estados Unidos Oeste conquistada/ });
    expect(conquestBar).toBeVisible();

    const stepper = screen.getByRole("group", { name: "Tropas para avançar" });
    stepper.focus();
    await user.click(screen.getByRole("button", { name: "Confirmar avanço" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:post-conquest-move", expect.objectContaining({ troopCount: 1 }));

    const stateAfterConfirm: MatchState = { ...stateWithPendingConquest, revision: 6, pendingConquest: null };
    act(() => fakeSocket.trigger("match:state", { state: stateAfterConfirm }));
    // De volta ao HUD normal da fase de ataque: nem card de resultado, nem popover, nem barra de
    // conquista — só o mapa, pronto para a próxima ação.
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /conquistada/ })).not.toBeInTheDocument());
    expect(screen.queryByLabelText("Resultado do ataque")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Detalhes dos dados" })).not.toBeInTheDocument();
  });

  it("destaca caminho próprio, remaneja e permite pular", async () => {
    state.phase = "TURN_REDEPLOYMENT"; state.activePlayerId = "player-1"; state.territories[2]!.ownerId = "player-1";
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await user.click(await screen.findByRole("button", { name: "Canadá Pacífico: 3 tropas" }));
    await user.click(screen.getByRole("button", { name: "Estados Unidos Oeste: 2 tropas" }));
    await user.click(screen.getByRole("button", { name: "Remanejar" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:redeploy", expect.objectContaining({ originTerritoryId: "CAN-P", destinationTerritoryId: "USA-W", troopCount: 1 }));
    await user.click(screen.getByRole("button", { name: "Pular remanejamento" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("match:skip-redeployment", expect.objectContaining({ expectedRevision: state.revision }));
  });

  it("mostra o objetivo privado e o progresso autoritativo somente depois da revelação", async () => {
    state.settings.victoryMode = "SECRET_OBJECTIVES";
    state.players[0]!.objective = { objectiveId: "M07", targetPlayerId: null, individualTarget: 26, completed: false, requirements: [{ label: "Territórios controlados", current: 18, target: 26, met: false }, { label: "Continente assegurado", current: 1, target: 1, met: true }] };
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    await user.click(await screen.findByRole("button", { name: /Objetivo Privado/i }));
    expect(screen.queryByText("Controlar 26 territórios.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Revelar objetivo" }));
    expect(screen.getByText("Controlar 26 territórios.")).toBeVisible();
    expect(screen.getByText("18/26")).toBeVisible();
    expect(screen.getByText("Continente assegurado").closest("li")).toHaveClass("is-met");
  });

  it("mostra vencedor, motivo, objetivo revelado e aciona a volta ao lobby", async () => {
    state.phase = "GAME_OVER"; state.activePlayerId = null; state.winnerId = "player-1";
    state.victoryReason = "OBJECTIVE"; state.winningObjectiveId = "M07"; state.victoryAt = "2026-10-02T12:00:00.000Z";
    state.players[0]!.objective = { objectiveId: "M07", targetPlayerId: null, individualTarget: 26, completed: true, requirements: [{ label: "Territórios controlados", current: 26, target: 26, met: true }] };
    const onReturnToLobby = vi.fn();
    const user = userEvent.setup();
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-2" onReturnToLobby={onReturnToLobby} />);
    expect(await screen.findByRole("heading", { name: "Comandante Silva" })).toBeVisible();
    expect(screen.getByText("Cumpriu o objetivo secreto")).toBeVisible();
    expect(screen.getByText("Controlar 26 territórios.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Voltar ao lobby" }));
    expect(onReturnToLobby).toHaveBeenCalledOnce();
  });

  it.each(["DOMINATION", "ELIMINATION"] as const)("não revela objetivo na vitória por %s", async (victoryReason) => {
    state.phase = "GAME_OVER"; state.activePlayerId = null; state.winnerId = "player-1";
    state.victoryReason = victoryReason; state.winningObjectiveId = null; state.victoryAt = "2026-10-02T12:00:00.000Z";
    state.players[0]!.objective = { objectiveId: "M07", targetPlayerId: null, individualTarget: 26, completed: true, requirements: [] };
    render(<MatchRoom matchId={state.matchId} viewerPlayerId="player-1" />);
    expect(await screen.findByRole("heading", { name: "Comandante Silva" })).toBeVisible();
    expect(screen.queryByText("Controlar 26 territórios.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar ao lobby" })).toBeDisabled();
  });
});
