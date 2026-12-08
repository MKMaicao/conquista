import { describe, expect, it } from "vitest";
import { DEFAULT_ROOM_SETTINGS, mergeRoomSettings } from "./settings.js";

describe("mergeRoomSettings", () => {
  it("mantém os padrões quando o patch está vazio", () => {
    expect(mergeRoomSettings(DEFAULT_ROOM_SETTINGS, {})).toEqual(DEFAULT_ROOM_SETTINGS);
  });

  it("sobrescreve apenas os campos informados no patch", () => {
    const merged = mergeRoomSettings(DEFAULT_ROOM_SETTINGS, {
      antarcticaEnabled: true,
      turnDurationSeconds: 240,
    });

    expect(merged.antarcticaEnabled).toBe(true);
    expect(merged.turnDurationSeconds).toBe(240);
    expect(merged.victoryMode).toBe(DEFAULT_ROOM_SETTINGS.victoryMode);
    expect(merged.capitalsEnabled).toBe(DEFAULT_ROOM_SETTINGS.capitalsEnabled);
  });
});
