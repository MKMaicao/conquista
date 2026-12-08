import { z } from "zod";
import { RoomColorIdSchema } from "./color.js";
import { SeatNumberSchema } from "./player.js";
import { RoomSettingsPatchSchema } from "./settings.js";

export const MutableActionEnvelopeSchema = z.object({
  actionId: z.string().uuid(),
  expectedRevision: z.number().int().nonnegative(),
});
export type MutableActionEnvelope = z.infer<typeof MutableActionEnvelopeSchema>;

export const ChangeSeatActionSchema = MutableActionEnvelopeSchema.extend({
  seat: SeatNumberSchema.nullable(),
});
export type ChangeSeatAction = z.infer<typeof ChangeSeatActionSchema>;

export const ChangeColorActionSchema = MutableActionEnvelopeSchema.extend({
  colorId: RoomColorIdSchema.nullable(),
});
export type ChangeColorAction = z.infer<typeof ChangeColorActionSchema>;

export const ChangeReadyActionSchema = MutableActionEnvelopeSchema.extend({
  ready: z.boolean(),
});
export type ChangeReadyAction = z.infer<typeof ChangeReadyActionSchema>;

export const ChangeSettingsActionSchema = MutableActionEnvelopeSchema.extend({
  settings: RoomSettingsPatchSchema,
});
export type ChangeSettingsAction = z.infer<typeof ChangeSettingsActionSchema>;

export const ChangeMapActionSchema = MutableActionEnvelopeSchema.extend({
  mapId: z.string().min(1),
});
export type ChangeMapAction = z.infer<typeof ChangeMapActionSchema>;

export const StartMatchActionSchema = MutableActionEnvelopeSchema;
export type StartMatchAction = z.infer<typeof StartMatchActionSchema>;
