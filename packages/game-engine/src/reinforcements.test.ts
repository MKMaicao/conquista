import type { MapDefinition } from "@conquista/map-schema";
import { describe, expect, it } from "vitest";
import {
  MIN_BASE_REINFORCEMENTS,
  TERRITORIES_PER_REINFORCEMENT,
  calculateBaseReinforcements,
  calculateRegionReinforcements,
} from "./reinforcements.js";

function buildMap(regions: MapDefinition["regions"]): MapDefinition {
  return {
    mapId: "test",
    territoryCount: 0,
    baseTerritoryCount: 0,
    antarcticTerritoryCount: 0,
    territories: [],
    territoriesById: new Map(),
    regions,
    regionsById: new Map(regions.map((r) => [r.id, r])),
  };
}

describe("calculateBaseReinforcements", () => {
  it("nunca fica abaixo do mínimo base", () => {
    expect(calculateBaseReinforcements(0)).toBe(MIN_BASE_REINFORCEMENTS);
    expect(calculateBaseReinforcements(5)).toBe(MIN_BASE_REINFORCEMENTS);
  });

  it("segue max(3, floor(territórios / 3)) acima do mínimo", () => {
    expect(calculateBaseReinforcements(9)).toBe(3);
    expect(calculateBaseReinforcements(10)).toBe(3);
    expect(calculateBaseReinforcements(12)).toBe(4);
    expect(calculateBaseReinforcements(30)).toBe(10);
  });

  it("usa exatamente TERRITORIES_PER_REINFORCEMENT como divisor", () => {
    expect(calculateBaseReinforcements(TERRITORIES_PER_REINFORCEMENT * 6)).toBe(6);
  });
});

describe("calculateRegionReinforcements", () => {
  const map = buildMap([
    { id: "north_core", name: "Núcleo Norte", bonus: 7, territoryIds: ["A", "B"] },
    { id: "no_bonus", name: "Sem bônus", bonus: 0, territoryIds: ["C"] },
    { id: "antarctica", name: "Antártida", bonus: 2, territoryIds: ["ANT-A", "ANT-B", "ANT-C"] },
  ]);

  it("concede o bônus só quando o jogador controla todos os territórios da região", () => {
    const owners = new Map([
      ["A", "player-1"],
      ["B", "player-1"],
      ["C", "player-1"],
    ]);
    const result = calculateRegionReinforcements(map, "player-1", owners);
    expect(result).toEqual([{ regionId: "north_core", amount: 7 }]);
  });

  it("não concede quando falta um território da região (mesmo que o resto seja do jogador)", () => {
    const owners = new Map([
      ["A", "player-1"],
      ["B", "player-2"],
    ]);
    expect(calculateRegionReinforcements(map, "player-1", owners)).toEqual([]);
  });

  it("ignora regiões com bônus zero", () => {
    const owners = new Map([["C", "player-1"]]);
    expect(calculateRegionReinforcements(map, "player-1", owners)).toEqual([]);
  });

  it("território ausente do mapa da partida (ex.: Antártida desativada) conta como não-controlado", () => {
    // Nenhum dos setores antárticos está no mapa de owners (Antártida desativada nesta
    // partida) — a região nunca fecha, mesmo que o jogador "controle" (não exista) tudo.
    const owners = new Map<string, string>();
    expect(calculateRegionReinforcements(map, "player-1", owners)).toEqual([]);
  });
});
