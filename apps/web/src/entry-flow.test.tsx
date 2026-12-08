import { mockLobbyState } from "@conquista/shared";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEntryStore } from "./entry-store";
import { EntryFlow, MapSelection } from "./entry-flow";
import { LobbyRoom } from "./lobby-room";

type Listener = (...args: never[]) => void;
const fakeSocket = vi.hoisted(() => {
  const listeners = new Map<string, Set<Listener>>();
  const socket = {
    on: vi.fn((event: string, listener: Listener) => { const eventListeners = listeners.get(event) ?? new Set<Listener>(); eventListeners.add(listener); listeners.set(event, eventListeners); return socket; }),
    off: vi.fn((event?: string, listener?: Listener) => { if (!event) listeners.clear(); else if (listener) listeners.get(event)?.delete(listener); else listeners.delete(event); return socket; }),
    emit: vi.fn(),
    connect: vi.fn(() => { listeners.get("connect")?.forEach((listener) => listener()); return socket; }),
    disconnect: vi.fn(() => socket),
    trigger(event: string, payload: unknown) { listeners.get(event)?.forEach((listener) => listener(payload as never)); },
    reset() { listeners.clear(); socket.on.mockClear(); socket.off.mockClear(); socket.emit.mockClear(); socket.connect.mockClear(); socket.disconnect.mockClear(); },
  };
  return socket;
});

vi.mock("socket.io-client", () => ({ io: () => fakeSocket }));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url.endsWith("/v1/guest-session")) {
    const body = JSON.parse(String(init?.body)) as { nickname: string; avatarId: string };
    return jsonResponse({ playerId: mockLobbyState.hostPlayerId, ...body });
  }
  if (url.endsWith("/v1/rooms") && init?.method === "POST") return jsonResponse({ room: mockLobbyState });
  if (url.endsWith(`/v1/rooms/${mockLobbyState.roomCode}/join`)) return jsonResponse({ room: mockLobbyState });
  if (url.includes("/v1/rooms/8XQ9K2/join")) return jsonResponse({ error: { code: "ROOM_NOT_FOUND", message: "Sala inexistente" } }, 404);
  if (url.includes("/v1/rooms/8XQ9K3/join")) return jsonResponse({ error: { code: "ROOM_FULL", message: "Sala cheia" } }, 409);
  if (url.endsWith(`/v1/rooms/${mockLobbyState.roomId}/invite-link`)) return jsonResponse({ inviteUrl: `http://localhost:3000/convite/${mockLobbyState.roomCode}` });
  return jsonResponse({ error: { code: "ROOM_NOT_FOUND", message: "Sala inexistente" } }, 404);
});

beforeEach(() => {
  window.localStorage.clear();
  useEntryStore.getState().reset();
  fakeSocket.reset();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("crypto", { randomUUID: vi.fn(() => "00000000-0000-4000-8000-000000000001") });
});

async function identifyAs(nickname = "Aurora") {
  const user = userEvent.setup();
  render(<EntryFlow />);
  await user.type(screen.getByRole("textbox", { name: "Apelido" }), nickname);
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await screen.findByRole("heading", { name: "Prepare sua próxima campanha." });
  return user;
}

describe("fluxo de entrada", () => {
  it("cria a sessão de convidado e apresenta as opções de sala", async () => {
    await identifyAs("  Aurora  ");
    expect(screen.getByText("BEM-VINDO, AURORA")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith("http://localhost:3001/v1/guest-session", expect.objectContaining({ credentials: "include", method: "POST", body: JSON.stringify({ nickname: "Aurora", avatarId: "avatar-01" }) }));
  });

  it("exibe falha de sessão no padrão visual do formulário", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    const user = userEvent.setup(); render(<EntryFlow />);
    await user.type(screen.getByRole("textbox", { name: "Apelido" }), "Aurora");
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível conectar ao servidor");
  });

  it("mostra erro amigável para código vazio sem chamar a rota de entrada", async () => {
    const user = await identifyAs(); fetchMock.mockClear();
    await user.click(screen.getByRole("button", { name: "Entrar com código" }));
    expect(screen.getByRole("alert")).toHaveTextContent("deve ter seis caracteres válidos");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([["8XQ9K2", "Não encontramos essa sala"], ["8XQ9K3", "Os oito assentos estão ocupados"]])("mapeia o erro HTTP de %s", async (code, message) => {
    const user = await identifyAs();
    await user.type(screen.getByRole("textbox", { name: "Código da sala" }), code);
    await user.click(screen.getByRole("button", { name: "Entrar com código" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("entra por um código válido e conecta o lobby real-time", async () => {
    const user = await identifyAs();
    await user.type(screen.getByRole("textbox", { name: "Código da sala" }), mockLobbyState.roomCode);
    await user.click(screen.getByRole("button", { name: "Entrar com código" }));
    expect(await screen.findByRole("heading", { name: "Sala de operações" })).toBeVisible();
    expect(screen.getByText("Comandante Silva")).toBeVisible();
    expect(fakeSocket.emit).toHaveBeenCalledWith("lobby:join", { roomId: mockLobbyState.roomId });
  });

  it("cria a sala, passa pelo seletor e entra no lobby", async () => {
    const user = await identifyAs();
    await user.click(screen.getByRole("button", { name: "Criar sala" }));
    expect(await screen.findByRole("heading", { name: "SELECIONE O MAPA" })).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith("http://localhost:3001/v1/rooms", expect.objectContaining({ body: JSON.stringify({ visibility: "PRIVATE", selectedMapId: "classic" }) }));
    await user.click(screen.getByRole("button", { name: /Clássico/ }));
    await user.click(screen.getByRole("button", { name: "Confirmar mapa" }));
    expect(screen.getByRole("heading", { name: "Sala de operações" })).toBeVisible();
    expect(JSON.parse(window.localStorage.getItem("conquista.active-room") ?? "{}")).toMatchObject({ roomId: mockLobbyState.roomId });
  });
});

describe("sala de oito jogadores", () => {
  it("renderiza exatamente oito assentos e separa espectadores", () => {
    render(<LobbyRoom initialRoom={mockLobbyState} />);
    const grid = screen.getByRole("list", { name: "Oito assentos da sala" });
    expect(within(grid).getAllByRole("listitem")).toHaveLength(8);
    expect(within(screen.getByRole("listitem", { name: "Assento 4: Major Andrade" })).getByText("Ausente")).toBeVisible();
    expect(screen.getByText("Coronel Nunes")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Espectadores · 1" })).toBeVisible();
  });

  it("emite a cor com revisão e aplica o delta autoritativo", async () => {
    const user = userEvent.setup(); render(<LobbyRoom initialRoom={mockLobbyState} />);
    const hostSeat = screen.getByRole("listitem", { name: "Assento 1: Comandante Silva" });
    await user.click(within(hostSeat).getByRole("button", { name: "Trocar cor de Comandante Silva" }));
    await user.click(screen.getByRole("button", { name: "Escolher cor Laranja" }));
    expect(fakeSocket.emit).toHaveBeenCalledWith("lobby:color-changed", expect.objectContaining({ actionId: expect.any(String), expectedRevision: mockLobbyState.revision, colorId: "orange" }));
    act(() => fakeSocket.trigger("lobby:color-changed", { playerId: mockLobbyState.hostPlayerId, colorId: "orange", revision: mockLobbyState.revision + 1 }));
    expect(within(hostSeat).getByText("Comandante Silva").closest(".cq-player")).toHaveStyle("--player-color: var(--cq-player-orange)");
  });

  it("habilita Jogar agora somente após o delta de pronto de todos", async () => {
    render(<LobbyRoom initialRoom={mockLobbyState} />);
    const startButton = screen.getByRole("button", { name: "Jogar agora" });
    expect(startButton).toBeDisabled();
    const player = mockLobbyState.players.find((item) => item.nickname === "Almirante Costa")!;
    act(() => fakeSocket.trigger("lobby:ready-changed", { playerId: player.id, ready: true, revision: mockLobbyState.revision + 1 }));
    await waitFor(() => expect(startButton).toBeEnabled());
  });
});

describe("seletor de mapa", () => {
  it("seleciona o mapa Clássico e confirma seu ID", async () => {
    const user = userEvent.setup(); const onConfirm = vi.fn(); render(<MapSelection onBack={() => undefined} onConfirm={onConfirm} />);
    const classic = screen.getByRole("button", { name: /Clássico/ }); expect(classic).toHaveAttribute("aria-pressed", "false");
    await user.click(classic); expect(classic).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Confirmar mapa" })); expect(onConfirm).toHaveBeenCalledWith("classic");
  });

  it("mantém mapas Em breve desabilitados e sem ação", async () => {
    const user = userEvent.setup(); const onConfirm = vi.fn(); render(<MapSelection onBack={() => undefined} onConfirm={onConfirm} />);
    const futureMap = screen.getByRole("button", { name: /Cidadela Boreal/ }); expect(futureMap).toBeDisabled();
    await user.click(futureMap); expect(screen.getByRole("button", { name: "Confirmar mapa" })).toBeDisabled(); expect(onConfirm).not.toHaveBeenCalled();
  });
});
