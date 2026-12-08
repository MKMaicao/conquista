import type { MapDefinition, Territory } from "@conquista/map-schema";
import { describe, expect, it } from "vitest";
import { areTerritoriesAdjacent, hasOwnedPath, largestOwnedConnectedComponent } from "./adjacency.js";

function territory(id: string, neighborIds: Array<[string, "terrestre" | "marítima"]>): Territory {
  return {
    id,
    number: 0,
    name: id,
    continentId: "test",
    regionId: "test",
    isAntarctic: false,
    labelPosition: [0, 0],
    neighbors: neighborIds.map(([territoryId, type]) => ({ territoryId, type, route: null })),
  };
}

function buildMap(territories: Territory[]): MapDefinition {
  return {
    mapId: "test",
    territoryCount: territories.length,
    baseTerritoryCount: territories.length,
    antarcticTerritoryCount: 0,
    territories,
    territoriesById: new Map(territories.map((t) => [t.id, t])),
    regions: [],
    regionsById: new Map(),
  };
}

// A - B (terrestre) - C (marítima) - D ; E isolado
const map = buildMap([
  territory("A", [["B", "terrestre"]]),
  territory("B", [
    ["A", "terrestre"],
    ["C", "marítima"],
  ]),
  territory("C", [
    ["B", "marítima"],
    ["D", "terrestre"],
  ]),
  territory("D", [["C", "terrestre"]]),
  territory("E", []),
]);

describe("areTerritoriesAdjacent", () => {
  it("verdadeiro para fronteira terrestre direta", () => {
    expect(areTerritoriesAdjacent(map, "A", "B")).toBe(true);
  });

  it("verdadeiro para ponte marítima direta (ataque marítimo é permitido)", () => {
    expect(areTerritoriesAdjacent(map, "B", "C")).toBe(true);
  });

  it("falso para territórios não conectados diretamente", () => {
    expect(areTerritoriesAdjacent(map, "A", "C")).toBe(false);
    expect(areTerritoriesAdjacent(map, "A", "E")).toBe(false);
  });
});

describe("hasOwnedPath", () => {
  it("verdadeiro quando existe caminho só por territórios do jogador, incluindo ponte marítima", () => {
    const owners = new Map([
      ["A", "p1"],
      ["B", "p1"],
      ["C", "p1"],
      ["D", "p1"],
    ]);
    expect(hasOwnedPath(map, owners, "p1", "A", "D")).toBe(true);
  });

  it("falso quando um território do meio do caminho pertence a outro jogador", () => {
    const owners = new Map([
      ["A", "p1"],
      ["B", "p2"],
      ["C", "p1"],
      ["D", "p1"],
    ]);
    expect(hasOwnedPath(map, owners, "p1", "A", "D")).toBe(false);
  });

  it("falso quando origem ou destino não pertencem ao jogador", () => {
    const owners = new Map([
      ["A", "p1"],
      ["B", "p1"],
    ]);
    expect(hasOwnedPath(map, owners, "p1", "A", "C")).toBe(false);
  });

  it("verdadeiro trivialmente quando origem e destino são o mesmo território", () => {
    const owners = new Map([["A", "p1"]]);
    expect(hasOwnedPath(map, owners, "p1", "A", "A")).toBe(true);
  });
});

describe("largestOwnedConnectedComponent (seção 15, M11 — bloco conectado)", () => {
  it("retorna o único bloco quando todos os territórios do jogador estão conectados", () => {
    const owners = new Map([["A", "p1"], ["B", "p1"], ["C", "p1"], ["D", "p1"], ["E", "p2"]]);
    const component = largestOwnedConnectedComponent(map, owners, "p1");
    expect([...component].sort()).toEqual(["A", "B", "C", "D"]);
  });

  it("retorna o MAIOR bloco quando o jogador tem grupos desconectados entre si", () => {
    // A-B conectado entre si (bloco de 2); D isolado dos dois (C pertence a outro jogador,
    // cortando o caminho); E isolado (sem vizinhos no mapa de teste) — bloco de 1 cada.
    const owners = new Map([["A", "p1"], ["B", "p1"], ["C", "p2"], ["D", "p1"], ["E", "p1"]]);
    const component = largestOwnedConnectedComponent(map, owners, "p1");
    expect([...component].sort()).toEqual(["A", "B"]);
  });

  it("território isolado conta como bloco de tamanho 1", () => {
    const owners = new Map([["E", "p1"]]);
    expect(largestOwnedConnectedComponent(map, owners, "p1")).toEqual(new Set(["E"]));
  });

  it("vazio quando o jogador não possui nenhum território", () => {
    const owners = new Map([["A", "p2"]]);
    expect(largestOwnedConnectedComponent(map, owners, "p1")).toEqual(new Set());
  });
});
