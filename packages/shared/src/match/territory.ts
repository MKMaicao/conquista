import { z } from "zod";

export const TerritoryStateSchema = z.object({
  territoryId: z.string().min(1),
  ownerId: z.string().min(1).nullable(),
  troopCount: z.number().int().nonnegative(),
});
export type TerritoryState = z.infer<typeof TerritoryStateSchema>;
