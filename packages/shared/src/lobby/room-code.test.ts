import { describe, expect, it } from "vitest";
import { RoomCodeSchema } from "./room-code.js";

describe("RoomCodeSchema", () => {
  it("aceita um código válido de 6 caracteres", () => {
    expect(() => RoomCodeSchema.parse("7XQ9K2")).not.toThrow();
  });

  it("rejeita caracteres visualmente confundíveis (0, O, 1, I, L)", () => {
    expect(() => RoomCodeSchema.parse("0O1IL2")).toThrow();
  });

  it("rejeita tamanho diferente de 6", () => {
    expect(() => RoomCodeSchema.parse("7XQ9K")).toThrow();
  });

  it("rejeita letras minúsculas", () => {
    expect(() => RoomCodeSchema.parse("7xq9k2")).toThrow();
  });
});
