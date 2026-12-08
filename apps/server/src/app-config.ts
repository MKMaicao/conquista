import type { MatchRepository } from "./match/match-repository.js";
import type { RoomRepository } from "./rooms/room-repository.js";
import type { SessionStore } from "./session/session-store.js";

export interface RateLimitRule {
  max: number;
  timeWindowMs: number;
}

export interface AppConfig {
  logLevel: string;
  cookieSecret: string;
  cookieSecure: boolean;
  webAppUrl: string;
  rateLimit: {
    guestSession: RateLimitRule;
    createRoom: RateLimitRule;
    joinRoom: RateLimitRule;
  };
  sessionStore?: SessionStore;
  roomRepository?: RoomRepository;
  matchRepository?: MatchRepository;
  /** Prazo de tolerância do anfitrião antes de transferir o cargo (ms). Default: 60s. Só para testes. */
  hostGraceMs?: number;
  /** Prazo da preparação (distribuição inicial) antes de resolver AFK automaticamente (ms). Default: 120s. Só para testes. */
  distributionTimeoutMs?: number;
}

export const DEFAULT_RATE_LIMIT: AppConfig["rateLimit"] = {
  guestSession: { max: 10, timeWindowMs: 60_000 },
  createRoom: { max: 5, timeWindowMs: 60_000 },
  joinRoom: { max: 20, timeWindowMs: 60_000 },
};
