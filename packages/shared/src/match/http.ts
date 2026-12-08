import { z } from "zod";
import { MatchStateSchema } from "./match.js";

export const GetMatchParamsSchema = z.object({
  matchId: z.string().min(1),
});
export type GetMatchParams = z.infer<typeof GetMatchParamsSchema>;

export const GetMatchResponseSchema = z.object({
  match: MatchStateSchema,
});
export type GetMatchResponse = z.infer<typeof GetMatchResponseSchema>;

export const MATCH_HTTP_ROUTES = {
  GET_MATCH: { method: "GET", path: "/v1/matches/:matchId" },
} as const;
