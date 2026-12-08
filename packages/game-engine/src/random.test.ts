import { describe, expect, it } from "vitest";
import { createSeededRandom, shuffle } from "./random.js";

describe("createSeededRandom", () => {
  it("é determinístico: a mesma seed produz a mesma sequência", () => {
    const a = createSeededRandom(123);
    const b = createSeededRandom(123);
    const sequenceA = Array.from({ length: 5 }, () => a());
    const sequenceB = Array.from({ length: 5 }, () => b());
    expect(sequenceA).toEqual(sequenceB);
  });

  it("produz valores no intervalo [0, 1)", () => {
    const random = createSeededRandom(999);
    for (let i = 0; i < 20; i += 1) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("seeds diferentes produzem sequências diferentes", () => {
    const a = createSeededRandom(1);
    const b = createSeededRandom(2);
    expect(a()).not.toBe(b());
  });
});

describe("shuffle", () => {
  it("não muta o array original e preserva os mesmos elementos", () => {
    const original = [1, 2, 3, 4, 5];
    const random = createSeededRandom(42);
    const shuffled = shuffle(original, random);
    expect(original).toEqual([1, 2, 3, 4, 5]);
    expect([...shuffled].sort()).toEqual([...original].sort());
  });

  it("é determinístico com a mesma seed", () => {
    const items = ["a", "b", "c", "d"];
    expect(shuffle(items, createSeededRandom(7))).toEqual(shuffle(items, createSeededRandom(7)));
  });
});
