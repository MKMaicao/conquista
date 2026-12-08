import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import fastifyRateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import type { Server as SocketIOServer } from "socket.io";
import { DEFAULT_RATE_LIMIT, type AppConfig } from "./app-config.js";
import { errorHandler } from "./http/error-handler.js";
import { InMemoryMatchRepository } from "./match/match-repository.js";
import { MatchService } from "./match/match-service.js";
import { createLobbyGateway } from "./realtime/lobby-gateway.js";
import { InMemoryRoomRepository } from "./rooms/room-repository.js";
import { RoomService } from "./rooms/room-service.js";
import { guestSessionRoutes } from "./routes/guest-session.js";
import { healthRoutes } from "./routes/health.js";
import { matchRoutes } from "./routes/matches.js";
import { roomRoutes } from "./routes/rooms.js";
import { InMemorySessionStore } from "./session/session-store.js";

export type { AppConfig, RateLimitRule } from "./app-config.js";

declare module "fastify" {
  interface FastifyInstance {
    io: SocketIOServer;
  }
}

export function buildApp(config: AppConfig): FastifyInstance {
  const app = Fastify({
    logger: { level: config.logLevel },
    bodyLimit: 16 * 1024,
  });

  app.setErrorHandler(errorHandler);

  app.register(fastifyCookie, { secret: config.cookieSecret });
  app.register(fastifyCors, { origin: config.webAppUrl, credentials: true });
  app.register(fastifyRateLimit, { global: false });

  const sessionStore = config.sessionStore ?? new InMemorySessionStore();
  const roomRepository = config.roomRepository ?? new InMemoryRoomRepository();
  const roomService = new RoomService(roomRepository, config.hostGraceMs);
  const matchRepository = config.matchRepository ?? new InMemoryMatchRepository();
  const matchService = new MatchService(matchRepository, {
    ...(config.distributionTimeoutMs !== undefined
      ? { distributionTimeoutMs: config.distributionTimeoutMs }
      : {}),
  });
  const rateLimit = config.rateLimit ?? DEFAULT_RATE_LIMIT;

  app.register(healthRoutes);

  app.register(async (instance) => {
    guestSessionRoutes(instance, {
      sessionStore,
      cookieSecure: config.cookieSecure,
      rateLimit: rateLimit.guestSession,
    });
  });

  app.register(async (instance) => {
    roomRoutes(instance, {
      sessionStore,
      roomService,
      webAppUrl: config.webAppUrl,
      rateLimit: { createRoom: rateLimit.createRoom, joinRoom: rateLimit.joinRoom },
    });
  });

  app.register(async (instance) => {
    matchRoutes(instance, { sessionStore, matchService });
  });

  const io = createLobbyGateway(app.server, {
    sessionStore,
    roomService,
    matchService,
    cookieSecret: config.cookieSecret,
    corsOrigin: config.webAppUrl,
  });
  app.decorate("io", io);
  app.addHook("onClose", async () => {
    roomService.closeAllPendingHostTransfers();
    matchService.closeAllPendingTimers();
    await io.close();
  });

  return app;
}
