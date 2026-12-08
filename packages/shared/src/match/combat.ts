import { z } from "zod";

/**
 * Seção 10 do prompt mestre: quando a defesa chega a zero, a posse já foi transferida, mas
 * o atacante precisa mover ao menos uma tropa (e pode mover até deixar 1 na origem) antes de
 * qualquer outra ação. Nenhuma outra mutação de ataque/remanejamento é aceita enquanto este
 * campo não for `null`.
 */
export const PendingConquestSchema = z.object({
  originTerritoryId: z.string().min(1),
  conqueredTerritoryId: z.string().min(1),
  minTroops: z.number().int().positive(),
  maxTroops: z.number().int().positive(),
});
export type PendingConquest = z.infer<typeof PendingConquestSchema>;
