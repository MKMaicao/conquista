import type { FastifyInstance } from "fastify";
import { GetMatchParamsSchema, type GetMatchResponse } from "@conquista/shared";
import { MatchDomainError } from "../match/errors.js";
import type { MatchService } from "../match/match-service.js";
import { toViewerMatchState } from "../match/match-view.js";
import { createRequireGuestSession, type AuthenticatedGuest } from "../session/auth.js";
import type { SessionStore } from "../session/session-store.js";

export interface MatchRouteDeps {
  sessionStore: SessionStore;
  matchService: MatchService;
}

function requireSession(guestSession: AuthenticatedGuest | undefined): AuthenticatedGuest {
  if (!guestSession) {
    throw new MatchDomainError("UNAUTHORIZED", "Sessão de convidado ausente");
  }
  return guestSession;
}

export function matchRoutes(app: FastifyInstance, deps: MatchRouteDeps): void {
  const requireGuestSession = createRequireGuestSession(deps.sessionStore);

  app.get("/v1/matches/:matchId", { preHandler: requireGuestSession }, async (request) => {
    const guest = requireSession(request.guestSession);
    const params = GetMatchParamsSchema.parse(request.params);
    const match = await deps.matchService.getMatch(params.matchId);
    deps.matchService.requireParticipant(match, guest.playerId);
    // Achado do Bloco 7.4 (Fase 7): esta rota devolvia o `MatchState` AUTORITATIVO sem nenhuma
    // projeção de privacidade — qualquer participante conseguia ler a mão de cartas (Fase 6) e,
    // agora, o objetivo secreto (Fase 7) de QUALQUER outro jogador por um simples GET
    // autenticado. O socket real-time já usava `toViewerMatchState` desde a Fase 6; esta rota
    // nunca tinha sido coberta pelo mesmo tratamento. Corrigido aqui — ver docs/DECISIONS.md.
    const response: GetMatchResponse = { match: toViewerMatchState(match, guest.playerId) };
    return response;
  });
}
