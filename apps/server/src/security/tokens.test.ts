import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, RoomCodeSchema } from "@conquista/shared";
import { describe, expect, it } from "vitest";
import { generateRoomCode, generateSessionToken } from "./tokens.js";

describe("generateRoomCode", () => {
  it("gera um código válido pelo schema compartilhado", () => {
    for (let i = 0; i < 50; i += 1) {
      const code = generateRoomCode();
      expect(() => RoomCodeSchema.parse(code)).not.toThrow();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      for (const char of code) {
        expect(ROOM_CODE_ALPHABET.includes(char)).toBe(true);
      }
    }
  });
});

describe("generateSessionToken", () => {
  it("gera tokens únicos e longos o suficiente", () => {
    const tokens = new Set(Array.from({ length: 100 }, () => generateSessionToken()));
    expect(tokens.size).toBe(100);
    for (const token of tokens) {
      expect(token.length).toBeGreaterThan(30);
    }
  });
});
