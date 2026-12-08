import type {
  CreateGuestSessionRequest,
  CreateGuestSessionResponse,
  CreateRoomRequest,
  CreateRoomResponse,
  GetRoomResponse,
  InviteLinkResponse,
  JoinRoomResponse,
  LobbyError,
} from "@conquista/shared";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export class LobbyApiError extends Error {
  constructor(
    public readonly code: LobbyError["code"] | "NETWORK_ERROR",
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "LobbyApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new LobbyApiError("NETWORK_ERROR", "Não foi possível conectar ao servidor.");
  }

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const error = data && typeof data === "object" && "error" in data
      ? (data as { error?: { code?: LobbyError["code"]; message?: string } }).error
      : undefined;
    throw new LobbyApiError(
      error?.code ?? "NETWORK_ERROR",
      error?.message ?? "O servidor não conseguiu concluir a solicitação.",
      response.status,
    );
  }
  return data as T;
}

export function createGuestSession(body: CreateGuestSessionRequest) {
  return request<CreateGuestSessionResponse>("/v1/guest-session", { method: "POST", body: JSON.stringify(body) });
}

export function createLobbyRoom(body: CreateRoomRequest) {
  return request<CreateRoomResponse>("/v1/rooms", { method: "POST", body: JSON.stringify(body) });
}

export function joinLobbyRoom(code: string) {
  return request<JoinRoomResponse>(`/v1/rooms/${encodeURIComponent(code)}/join`, { method: "POST", body: JSON.stringify({ asSpectator: false }) });
}

export function getLobbyRoom(roomId: string) {
  return request<GetRoomResponse>(`/v1/rooms/${encodeURIComponent(roomId)}`);
}

export function createInviteLink(roomId: string) {
  return request<InviteLinkResponse>(`/v1/rooms/${encodeURIComponent(roomId)}/invite-link`, { method: "POST" });
}
