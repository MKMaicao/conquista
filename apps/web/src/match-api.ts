import type { GetMatchResponse, MatchErrorCode } from "@conquista/shared";
import { API_URL } from "./lobby-api";

export class MatchApiError extends Error {
  constructor(
    public readonly code: MatchErrorCode | "NETWORK_ERROR",
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "MatchApiError";
  }
}

async function request<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      credentials: "include",
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    throw new MatchApiError("NETWORK_ERROR", "Não foi possível conectar ao servidor.");
  }

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const error = data && typeof data === "object" && "error" in data
      ? (data as { error?: { code?: MatchErrorCode; message?: string } }).error
      : undefined;
    throw new MatchApiError(
      error?.code ?? "NETWORK_ERROR",
      error?.message ?? "O servidor não conseguiu carregar a partida.",
      response.status,
    );
  }
  return data as T;
}

export function getMatch(matchId: string) {
  return request<GetMatchResponse>(`/v1/matches/${encodeURIComponent(matchId)}`);
}
