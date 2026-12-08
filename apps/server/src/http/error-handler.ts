import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { MatchDomainError } from "../match/errors.js";
import { DomainError } from "../rooms/errors.js";

function getClientErrorStatusCode(error: Error): number | null {
  const statusCode = (error as Partial<FastifyError>).statusCode;
  return typeof statusCode === "number" && statusCode >= 400 && statusCode < 500
    ? statusCode
    : null;
}

export function errorHandler(error: Error, request: FastifyRequest, reply: FastifyReply): void {
  if (error instanceof DomainError || error instanceof MatchDomainError) {
    reply.status(error.statusCode).send({ error: { code: error.code, message: error.message } });
    return;
  }

  if (error instanceof ZodError) {
    const message = error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    reply.status(400).send({ error: { code: "INVALID_PAYLOAD", message } });
    return;
  }

  const clientErrorStatusCode = getClientErrorStatusCode(error);
  if (clientErrorStatusCode !== null) {
    const code = (error as Partial<FastifyError>).code ?? "REQUEST_ERROR";
    reply.status(clientErrorStatusCode).send({ error: { code, message: error.message } });
    return;
  }

  request.log.error(error);
  reply
    .status(500)
    .send({ error: { code: "INTERNAL_ERROR", message: "Erro interno do servidor" } });
}
