import { z } from "zod";

/**
 * `type` é uma string livre (não um enum fechado): o log público vai ganhar muitos tipos de
 * evento nas próximas fases (ataque, dados, conquista, cartas...) e travar um enum aqui hoje
 * só geraria mudanças de contrato constantes. Convenção: SCREAMING_SNAKE_CASE.
 */
export const MatchLogEntrySchema = z.object({
  id: z.string().uuid(),
  type: z.string().min(1),
  message: z.string().min(1),
  createdAt: z.string().datetime(),
});
export type MatchLogEntry = z.infer<typeof MatchLogEntrySchema>;
