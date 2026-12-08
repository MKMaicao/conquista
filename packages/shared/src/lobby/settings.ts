import { z } from "zod";

export const VictoryModeSchema = z.enum(["SECRET_OBJECTIVES", "DOMINATION"]);
export type VictoryMode = z.infer<typeof VictoryModeSchema>;

export const MIN_TURN_DURATION_SECONDS = 60;
export const MAX_TURN_DURATION_SECONDS = 600;
export const DEFAULT_TURN_DURATION_SECONDS = 180;

export const TurnDurationSecondsSchema = z
  .number()
  .int()
  .min(MIN_TURN_DURATION_SECONDS)
  .max(MAX_TURN_DURATION_SECONDS);

export const RoomSettingsSchema = z.object({
  antarcticaEnabled: z.boolean(),
  victoryMode: VictoryModeSchema,
  capitalsEnabled: z.boolean(),
  fortressesEnabled: z.boolean(),
  aerialBombardmentEnabled: z.boolean(),
  aerialTransportEnabled: z.boolean(),
  turnDurationSeconds: TurnDurationSecondsSchema,
  requireHostConfirmationToStart: z.boolean(),
});

export type RoomSettings = z.infer<typeof RoomSettingsSchema>;

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  antarcticaEnabled: false,
  victoryMode: "SECRET_OBJECTIVES",
  capitalsEnabled: false,
  fortressesEnabled: false,
  aerialBombardmentEnabled: false,
  aerialTransportEnabled: false,
  turnDurationSeconds: DEFAULT_TURN_DURATION_SECONDS,
  requireHostConfirmationToStart: true,
};

export const RoomSettingsPatchSchema = RoomSettingsSchema.partial();
export type RoomSettingsPatch = z.infer<typeof RoomSettingsPatchSchema>;

export function mergeRoomSettings(base: RoomSettings, patch: RoomSettingsPatch): RoomSettings {
  return {
    antarcticaEnabled: patch.antarcticaEnabled ?? base.antarcticaEnabled,
    victoryMode: patch.victoryMode ?? base.victoryMode,
    capitalsEnabled: patch.capitalsEnabled ?? base.capitalsEnabled,
    fortressesEnabled: patch.fortressesEnabled ?? base.fortressesEnabled,
    aerialBombardmentEnabled: patch.aerialBombardmentEnabled ?? base.aerialBombardmentEnabled,
    aerialTransportEnabled: patch.aerialTransportEnabled ?? base.aerialTransportEnabled,
    turnDurationSeconds: patch.turnDurationSeconds ?? base.turnDurationSeconds,
    requireHostConfirmationToStart:
      patch.requireHostConfirmationToStart ?? base.requireHostConfirmationToStart,
  };
}
