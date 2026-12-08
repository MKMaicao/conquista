import { describe, expect, it } from "vitest";
import { createSocketEventBudget } from "./lobby-gateway.js";

describe("createSocketEventBudget", () => {
  it("aceita a rajada inteira e recusa o evento seguinte", () => {
    const now = 0;
    const take = createSocketEventBudget(5, 1, () => now);
    for (let i = 0; i < 5; i += 1) expect(take()).toBe(true);
    expect(take()).toBe(false);
  });

  it("recarrega com o tempo, sem passar do tamanho da rajada", () => {
    let now = 0;
    const take = createSocketEventBudget(3, 2, () => now);
    for (let i = 0; i < 3; i += 1) take();
    expect(take()).toBe(false);
    now = 500; // meio segundo a 2/s = 1 ficha
    expect(take()).toBe(true);
    expect(take()).toBe(false);
    now = 60_000; // muito tempo depois: volta só à rajada cheia
    for (let i = 0; i < 3; i += 1) expect(take()).toBe(true);
    expect(take()).toBe(false);
  });
});
