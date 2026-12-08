import type { Server as HttpServer } from "node:http";
import {
  LOBBY_SOCKET_EVENTS,
  MATCH_SOCKET_EVENTS,
  AttackRequestSchema,
  ConfirmInitialDistributionRequestSchema,
  ConfirmReinforcementsRequestSchema,
  EndAttackPhaseRequestSchema,
  LobbyColorChangedRequestSchema,
  LobbyJoinPayloadSchema,
  LobbyMapChangedRequestSchema,
  LobbyReadyChangedRequestSchema,
  LobbySeatChangedRequestSchema,
  LobbySettingsChangedRequestSchema,
  LobbyStartRequestedRequestSchema,
  MatchJoinPayloadSchema,
  PlaceInitialTroopsRequestSchema,
  PlaceReinforcementRequestSchema,
  PostConquestMoveRequestSchema,
  RedeployRequestSchema,
  SkipRedeploymentRequestSchema,
  TradeCardsRequestSchema,
  type LobbyErrorPayload,
  type MatchErrorPayload,
  type MatchState,
} from "@conquista/shared";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { ZodError } from "zod";
import { MatchDomainError } from "../match/errors.js";
import type { MatchService } from "../match/match-service.js";
import { toViewerMatchState } from "../match/match-view.js";
import { DomainError } from "../rooms/errors.js";
import type { RoomService } from "../rooms/room-service.js";
import type { SessionStore } from "../session/session-store.js";
import { authenticateHandshake, type AuthenticatedSocketGuest } from "./socket-auth.js";

export interface LobbyGatewayDeps {
  sessionStore: SessionStore;
  roomService: RoomService;
  matchService: MatchService;
  cookieSecret: string;
  corsOrigin?: string;
}

interface SocketMembership {
  roomId: string;
  playerId: string;
}

interface MatchSocketMembership {
  matchId: string;
  playerId: string;
}

function extractActionId(rawPayload: unknown): string | undefined {
  if (typeof rawPayload === "object" && rawPayload !== null && "actionId" in rawPayload) {
    const actionId = (rawPayload as { actionId?: unknown }).actionId;
    return typeof actionId === "string" ? actionId : undefined;
  }
  return undefined;
}

const SOCKET_MAX_MESSAGE_BYTES = 16 * 1024;
/** Balde de fichas por conexão: rajadas de até 60 eventos, recarga de 20 por segundo. Folgado
 * para qualquer jogador humano (ou teste e2e), mas impede uma conexão de inundar o servidor —
 * cada evento de jogo vira uma leitura/escrita no banco. */
const SOCKET_EVENT_BURST = 60;
const SOCKET_EVENTS_PER_SECOND = 20;

export function createSocketEventBudget(
  burst = SOCKET_EVENT_BURST,
  perSecond = SOCKET_EVENTS_PER_SECOND,
  now: () => number = Date.now,
): () => boolean {
  let tokens = burst;
  let last = now();
  return function take(): boolean {
    const current = now();
    tokens = Math.min(burst, tokens + ((current - last) / 1000) * perSecond);
    last = current;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

export function createLobbyGateway(httpServer: HttpServer, deps: LobbyGatewayDeps): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    // Toda mensagem do jogo cabe em poucas centenas de bytes; o padrão do Socket.IO é 1 MB.
    maxHttpBufferSize: SOCKET_MAX_MESSAGE_BYTES,
    ...(deps.corsOrigin
      ? {
          cors: { origin: deps.corsOrigin, credentials: true },
          // O CORS acima não vale para o upgrade de WebSocket: sem isto, uma página de outro site
          // poderia abrir o socket com o cookie do jogador. Clientes sem Origin (Node, testes)
          // seguem passando e continuam precisando do cookie assinado.
          allowRequest: (request, callback) => {
            const origin = request.headers.origin;
            callback(null, origin === undefined || origin === deps.corsOrigin);
          },
        }
      : {}),
  });
  const membershipBySocketId = new Map<string, SocketMembership>();
  const matchMembershipBySocketId = new Map<string, MatchSocketMembership>();
  // Fase 7, seção 16: "enviar evento de fim de partida" uma única vez por partida — sem isto,
  // toda reconexão a uma partida já encerrada (match:join chama broadcastMatchState de novo
  // para a sala inteira) reemitiria match:game-over para todo mundo presente, disparando a
  // animação de vitória repetidamente. O match:state (sempre reenviado) já basta para quem
  // entra depois do fim de jogo enxergar o resultado final.
  const announcedGameOverMatchIds = new Set<string>();

  /**
   * Substitui todo `io.to(matchId).emit(MATCH_SOCKET_EVENTS.STATE, { state: match })` (que
   * mandaria a MESMA mão de cartas para todo mundo na sala) por um envio individual por
   * socket, cada um recebendo sua própria projeção via `toViewerMatchState` (Fase 6, seção
   * 12: cartas de cada jogador são secretas; Fase 7, seção 15: objetivo secreto segue a mesma
   * regra). `fetchSockets()` funciona com o adapter em memória (único usado na V1 — sem Redis,
   * ver CLAUDE.md) mesmo sendo assíncrono.
   */
  async function broadcastMatchState(matchId: string, match: MatchState): Promise<void> {
    const sockets = await io.in(matchId).fetchSockets();
    for (const socket of sockets) {
      const viewerPlayerId = matchMembershipBySocketId.get(socket.id)?.playerId ?? null;
      socket.emit(MATCH_SOCKET_EVENTS.STATE, { state: toViewerMatchState(match, viewerPlayerId) });
    }
    if (
      match.phase === "GAME_OVER" &&
      match.winnerId &&
      match.victoryReason &&
      !announcedGameOverMatchIds.has(matchId)
    ) {
      announcedGameOverMatchIds.add(matchId);
      io.to(matchId).emit(MATCH_SOCKET_EVENTS.GAME_OVER, {
        winnerId: match.winnerId,
        victoryReason: match.victoryReason,
        revision: match.revision,
      });
    }
  }

  deps.roomService.setHostGraceTransferListener((room) => {
    io.to(room.roomId).emit(LOBBY_SOCKET_EVENTS.STATE, { state: room });
  });

  deps.matchService.setAutoResolvedListener((match) => {
    void broadcastMatchState(match.matchId, match);
  });

  function emitError(socket: Socket, error: unknown, actionId?: string): void {
    const payload: LobbyErrorPayload =
      error instanceof DomainError
        ? { actionId, code: error.code, message: error.message }
        : error instanceof ZodError
          ? {
              actionId,
              code: "INVALID_PAYLOAD",
              message: error.issues.map((issue) => issue.message).join("; "),
            }
          : { actionId, code: "INVALID_PAYLOAD", message: "Erro inesperado ao processar a ação" };

    socket.emit(LOBBY_SOCKET_EVENTS.ERROR, payload);
  }

  function emitMatchError(socket: Socket, error: unknown, actionId?: string): void {
    const payload: MatchErrorPayload =
      error instanceof MatchDomainError
        ? { actionId, code: error.code, message: error.message }
        : error instanceof ZodError
          ? {
              actionId,
              code: "INVALID_PAYLOAD",
              message: error.issues.map((issue) => issue.message).join("; "),
            }
          : { actionId, code: "INVALID_PAYLOAD", message: "Erro inesperado ao processar a ação" };

    socket.emit(MATCH_SOCKET_EVENTS.ERROR, payload);
  }

  io.on("connection", (socket: Socket) => {
    // A autenticação consulta o SessionStore (pode ser um round-trip real ao Postgres), então os
    // listeners abaixo precisam ser registrados de forma síncrona aqui — se esperássemos essa
    // Promise antes de chamar socket.on(...), um evento emitido pelo cliente logo após conectar
    // (ex.: lobby:join, disparado assim que o socket abre) chegaria antes do listener existir e
    // seria descartado silenciosamente pelo Socket.IO.
    const takeEventToken = createSocketEventBudget();
    socket.use((_packet, next) => {
      if (takeEventToken()) return next();
      next(new Error("RATE_LIMITED"));
    });
    socket.on("error", () => {
      emitError(socket, new DomainError("RATE_LIMITED", "Muitas ações seguidas; aguarde um instante"));
    });

    const guestPromise = authenticateHandshake(
      socket.handshake.headers.cookie,
      deps.cookieSecret,
      deps.sessionStore,
    );

    void guestPromise.then((guest) => {
      if (!guest) {
        emitError(
          socket,
          new DomainError("UNAUTHORIZED", "Sessão de convidado ausente ou inválida"),
        );
        socket.disconnect(true);
      }
    });

    async function requireGuest(): Promise<AuthenticatedSocketGuest> {
      const guest = await guestPromise;
      if (!guest) {
        throw new DomainError("UNAUTHORIZED", "Sessão de convidado ausente ou inválida");
      }
      return guest;
    }

    socket.on(LOBBY_SOCKET_EVENTS.JOIN, (rawPayload: unknown) => {
      void (async () => {
        try {
          const guest = await requireGuest();
          const { roomId } = LobbyJoinPayloadSchema.parse(rawPayload);
          const room = await deps.roomService.getRoom(roomId);
          deps.roomService.requireMember(room, guest.playerId);

          membershipBySocketId.set(socket.id, { roomId, playerId: guest.playerId });
          await socket.join(roomId);

          const updated =
            (await deps.roomService.setConnectionStatus(roomId, guest.playerId, "CONNECTED")) ??
            room;
          io.to(roomId).emit(LOBBY_SOCKET_EVENTS.STATE, { state: updated });
        } catch (error) {
          emitError(socket, error);
        }
      })();
    });

    socket.on(LOBBY_SOCKET_EVENTS.SEAT_CHANGED, (rawPayload: unknown) => {
      void (async () => {
        const membership = membershipBySocketId.get(socket.id);
        if (!membership) {
          emitError(socket, new DomainError("UNAUTHORIZED", "Entre na sala antes (lobby:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = LobbySeatChangedRequestSchema.parse(rawPayload);
          const room = await deps.roomService.changeSeat(
            guest.playerId,
            membership.roomId,
            action.actionId,
            action.expectedRevision,
            action.seat,
          );
          const player = deps.roomService.requireMember(room, guest.playerId);
          io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.SEAT_CHANGED, {
            playerId: guest.playerId,
            seat: player.seat,
            revision: room.revision,
          });
        } catch (error) {
          emitError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(LOBBY_SOCKET_EVENTS.COLOR_CHANGED, (rawPayload: unknown) => {
      void (async () => {
        const membership = membershipBySocketId.get(socket.id);
        if (!membership) {
          emitError(socket, new DomainError("UNAUTHORIZED", "Entre na sala antes (lobby:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = LobbyColorChangedRequestSchema.parse(rawPayload);
          const room = await deps.roomService.changeColor(
            guest.playerId,
            membership.roomId,
            action.actionId,
            action.expectedRevision,
            action.colorId,
          );
          const player = deps.roomService.requireMember(room, guest.playerId);
          io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.COLOR_CHANGED, {
            playerId: guest.playerId,
            colorId: player.colorId,
            revision: room.revision,
          });
        } catch (error) {
          emitError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(LOBBY_SOCKET_EVENTS.READY_CHANGED, (rawPayload: unknown) => {
      void (async () => {
        const membership = membershipBySocketId.get(socket.id);
        if (!membership) {
          emitError(socket, new DomainError("UNAUTHORIZED", "Entre na sala antes (lobby:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = LobbyReadyChangedRequestSchema.parse(rawPayload);
          const room = await deps.roomService.changeReady(
            guest.playerId,
            membership.roomId,
            action.actionId,
            action.expectedRevision,
            action.ready,
          );
          const player = deps.roomService.requireMember(room, guest.playerId);
          io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.READY_CHANGED, {
            playerId: guest.playerId,
            ready: player.ready,
            revision: room.revision,
          });
        } catch (error) {
          emitError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(LOBBY_SOCKET_EVENTS.SETTINGS_CHANGED, (rawPayload: unknown) => {
      void (async () => {
        const membership = membershipBySocketId.get(socket.id);
        if (!membership) {
          emitError(socket, new DomainError("UNAUTHORIZED", "Entre na sala antes (lobby:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = LobbySettingsChangedRequestSchema.parse(rawPayload);
          const room = await deps.roomService.changeSettings(
            guest.playerId,
            membership.roomId,
            action.actionId,
            action.expectedRevision,
            action.settings,
          );
          io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.SETTINGS_CHANGED, {
            settings: room.settings,
            revision: room.revision,
          });
        } catch (error) {
          emitError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(LOBBY_SOCKET_EVENTS.MAP_CHANGED, (rawPayload: unknown) => {
      void (async () => {
        const membership = membershipBySocketId.get(socket.id);
        if (!membership) {
          emitError(socket, new DomainError("UNAUTHORIZED", "Entre na sala antes (lobby:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = LobbyMapChangedRequestSchema.parse(rawPayload);
          const room = await deps.roomService.changeMap(
            guest.playerId,
            membership.roomId,
            action.actionId,
            action.expectedRevision,
            action.mapId,
          );
          io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.MAP_CHANGED, {
            selectedMapId: room.selectedMapId,
            revision: room.revision,
          });
        } catch (error) {
          emitError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(LOBBY_SOCKET_EVENTS.START_REQUESTED, (rawPayload: unknown) => {
      void (async () => {
        const membership = membershipBySocketId.get(socket.id);
        if (!membership) {
          emitError(socket, new DomainError("UNAUTHORIZED", "Entre na sala antes (lobby:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = LobbyStartRequestedRequestSchema.parse(rawPayload);
          const room = await deps.roomService.requestStart(
            guest.playerId,
            membership.roomId,
            action.actionId,
            action.expectedRevision,
          );
          const match = await deps.matchService.createMatch(room);
          io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.MATCH_STARTED, {
            roomId: membership.roomId,
            matchId: match.matchId,
            revision: room.revision,
          });
        } catch (error) {
          emitError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(LOBBY_SOCKET_EVENTS.LEAVE, () => {
      void (async () => {
        const membership = membershipBySocketId.get(socket.id);
        if (!membership) return;
        membershipBySocketId.delete(socket.id);

        const updated = await deps.roomService.leaveRoom(membership.playerId, membership.roomId);
        if (updated) {
          io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.STATE, { state: updated });
        }
        socket.disconnect(true);
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.JOIN, (rawPayload: unknown) => {
      void (async () => {
        try {
          const guest = await requireGuest();
          const { matchId } = MatchJoinPayloadSchema.parse(rawPayload);
          const match = await deps.matchService.getMatch(matchId);
          deps.matchService.requireParticipant(match, guest.playerId);

          matchMembershipBySocketId.set(socket.id, { matchId, playerId: guest.playerId });
          await socket.join(matchId);

          const updated =
            (await deps.matchService.setConnectionStatus(matchId, guest.playerId, "CONNECTED")) ??
            match;
          await broadcastMatchState(matchId, updated);
        } catch (error) {
          emitMatchError(socket, error);
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.TROOPS_PLACED, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = PlaceInitialTroopsRequestSchema.parse(rawPayload);
          const match = await deps.matchService.placeInitialTroops(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
            action.territoryId,
            action.troopCount,
          );
          const territory = match.territories.find((t) => t.territoryId === action.territoryId)!;
          const player = deps.matchService.requireParticipant(match, guest.playerId);
          io.to(membership.matchId).emit(MATCH_SOCKET_EVENTS.TROOPS_PLACED, {
            territoryId: territory.territoryId,
            ownerId: territory.ownerId!,
            troopCount: territory.troopCount,
            playerTroopsToPlace: player.troopsToPlace,
            revision: match.revision,
          });
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.PLAYER_CONFIRMED, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = ConfirmInitialDistributionRequestSchema.parse(rawPayload);
          const before = await deps.matchService.getMatch(membership.matchId);
          const match = await deps.matchService.confirmInitialDistribution(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
          );
          io.to(membership.matchId).emit(MATCH_SOCKET_EVENTS.PLAYER_CONFIRMED, {
            playerId: guest.playerId,
            revision: match.revision,
          });
          if (before.phase === "INITIAL_DISTRIBUTION" && match.phase !== "INITIAL_DISTRIBUTION") {
            io.to(membership.matchId).emit(MATCH_SOCKET_EVENTS.DISTRIBUTION_COMPLETED, {
              revision: match.revision,
            });
            await broadcastMatchState(membership.matchId, match);
          }
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = PlaceReinforcementRequestSchema.parse(rawPayload);
          const match = await deps.matchService.placeReinforcement(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
            action.territoryId,
            action.troopCount,
          );
          await broadcastMatchState(membership.matchId, match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.CONFIRM_REINFORCEMENTS, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = ConfirmReinforcementsRequestSchema.parse(rawPayload);
          const match = await deps.matchService.confirmReinforcements(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
          );
          await broadcastMatchState(membership.matchId, match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.ATTACK, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = AttackRequestSchema.parse(rawPayload);
          const result = await deps.matchService.attack(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
            action.originTerritoryId,
            action.targetTerritoryId,
          );
          io.to(membership.matchId).emit(MATCH_SOCKET_EVENTS.ATTACK_RESOLVED, {
            originTerritoryId: action.originTerritoryId,
            targetTerritoryId: action.targetTerritoryId,
            attackerDice: result.roll.attackerDice,
            defenderDice: result.roll.defenderDice,
            attackerLosses: result.roll.attackerLosses,
            defenderLosses: result.roll.defenderLosses,
            conquered: result.conquered,
            eliminatedPlayerId: result.eliminatedPlayerId,
            revision: result.match.revision,
          });
          await broadcastMatchState(membership.matchId, result.match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.POST_CONQUEST_MOVE, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = PostConquestMoveRequestSchema.parse(rawPayload);
          const match = await deps.matchService.postConquestMove(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
            action.troopCount,
          );
          await broadcastMatchState(membership.matchId, match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.END_ATTACK_PHASE, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = EndAttackPhaseRequestSchema.parse(rawPayload);
          const match = await deps.matchService.endAttackPhase(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
          );
          await broadcastMatchState(membership.matchId, match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.REDEPLOY, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = RedeployRequestSchema.parse(rawPayload);
          const { match, cardGrantedPlayerId } = await deps.matchService.redeploy(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
            action.originTerritoryId,
            action.destinationTerritoryId,
            action.troopCount,
          );
          if (cardGrantedPlayerId) {
            io.to(membership.matchId).emit(MATCH_SOCKET_EVENTS.CARD_GRANTED, {
              playerId: cardGrantedPlayerId,
              revision: match.revision,
            });
          }
          await broadcastMatchState(membership.matchId, match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.SKIP_REDEPLOYMENT, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = SkipRedeploymentRequestSchema.parse(rawPayload);
          const { match, cardGrantedPlayerId } = await deps.matchService.skipRedeployment(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
          );
          if (cardGrantedPlayerId) {
            io.to(membership.matchId).emit(MATCH_SOCKET_EVENTS.CARD_GRANTED, {
              playerId: cardGrantedPlayerId,
              revision: match.revision,
            });
          }
          await broadcastMatchState(membership.matchId, match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on(MATCH_SOCKET_EVENTS.TRADE_CARDS, (rawPayload: unknown) => {
      void (async () => {
        const membership = matchMembershipBySocketId.get(socket.id);
        if (!membership) {
          emitMatchError(socket, new MatchDomainError("UNAUTHORIZED", "Entre na partida antes (match:join)"));
          return;
        }
        try {
          const guest = await requireGuest();
          const action = TradeCardsRequestSchema.parse(rawPayload);
          const result = await deps.matchService.tradeCards(
            guest.playerId,
            membership.matchId,
            action.actionId,
            action.expectedRevision,
            action.cardIds,
          );
          // Público e seguro: nunca carrega símbolos (ver CardsTradedBroadcastSchema).
          io.to(membership.matchId).emit(MATCH_SOCKET_EVENTS.CARDS_TRADED, {
            playerId: guest.playerId,
            tradeValue: result.tradeValue,
            tradeIndex: result.match.tradeIndex,
            revision: result.match.revision,
          });
          await broadcastMatchState(membership.matchId, result.match);
        } catch (error) {
          emitMatchError(socket, error, extractActionId(rawPayload));
        }
      })();
    });

    socket.on("disconnect", () => {
      void (async () => {
        try {
          const membership = membershipBySocketId.get(socket.id);
          if (membership) {
            membershipBySocketId.delete(socket.id);
            const updated = await deps.roomService.setConnectionStatus(
              membership.roomId,
              membership.playerId,
              "DISCONNECTED",
            );
            if (updated) {
              io.to(membership.roomId).emit(LOBBY_SOCKET_EVENTS.STATE, { state: updated });
            }
          }

          const matchMembership = matchMembershipBySocketId.get(socket.id);
          if (matchMembership) {
            matchMembershipBySocketId.delete(socket.id);
            const updated = await deps.matchService.setConnectionStatus(
              matchMembership.matchId,
              matchMembership.playerId,
              "DISCONNECTED",
            );
            if (updated) {
              await broadcastMatchState(matchMembership.matchId, updated);
            }
          }
        } catch (error) {
          // Uma corrida real (outro processo/ação gravou a partida entre a leitura e a
          // tentativa de marcar DESCONECTADO) não tem ninguém do outro lado esperando resposta
          // — não há socket para receber um match:error num handler de desconexão. Loga e segue;
          // o pior caso é o status de conexão ficar levemente atrasado até a próxima mudança.
          console.error("[lobby-gateway] falha ao marcar desconexão", error);
        }
      })();
    });
  });

  return io;
}
