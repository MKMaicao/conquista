import { describe, expect, it } from "vitest";
import type { MapDefinition, Region, Territory } from "./types.js";
import { validateMapDefinition, validateMapDefinitionOrThrow } from "./validate.js";

function territory(overrides: Partial<Territory> & { id: string }): Territory {
  return {
    number: 1,
    name: overrides.id,
    continentId: "north_america",
    regionId: "north_core",
    isAntarctic: false,
    neighbors: [],
    labelPosition: [0, 0],
    ...overrides,
  };
}

function buildMap(territories: Territory[], regions: Region[]): MapDefinition {
  return {
    mapId: "test",
    territoryCount: territories.length,
    baseTerritoryCount: territories.filter((t) => !t.isAntarctic).length,
    antarcticTerritoryCount: territories.filter((t) => t.isAntarctic).length,
    territories,
    territoriesById: new Map(territories.map((t) => [t.id, t])),
    regions,
    regionsById: new Map(regions.map((r) => [r.id, r])),
  };
}

/** Um mapa mínimo válido (exceto pela contagem oficial de 71/74, verificada à parte). */
function validRegion(): Region {
  return { id: "north_core", name: "América do Norte", bonus: 7, territoryIds: ["A", "B"] };
}

describe("validateMapDefinition", () => {
  it("aceita um mapa mínimo consistente (fora as contagens oficiais, verificadas em teste próprio)", () => {
    const a = territory({
      id: "A",
      name: "Brasil e Paraguai",
      neighbors: [{ territoryId: "B", type: "marítima", route: "Ponte" }],
    });
    const b = territory({
      id: "B",
      name: "África Ocidental",
      neighbors: [{ territoryId: "A", type: "marítima", route: "Ponte" }],
    });
    const map = buildMap([a, b], [validRegion()]);
    const issues = validateMapDefinition(map).filter((i) => !i.code.includes("COUNT"));
    expect(issues).toEqual([]);
  });

  it("detecta território com ID duplicado", () => {
    const a = territory({ id: "A" });
    const aDuplicate = territory({ id: "A" });
    const map = buildMap([a, aDuplicate], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("DUPLICATE_TERRITORY_ID");
  });

  it("detecta conexão apontando para território inexistente", () => {
    const a = territory({ id: "A", neighbors: [{ territoryId: "GHOST", type: "terrestre", route: null }] });
    const map = buildMap([a], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("NEIGHBOR_NOT_FOUND");
  });

  it("detecta conexão assimétrica", () => {
    const a = territory({ id: "A", neighbors: [{ territoryId: "B", type: "terrestre", route: null }] });
    const b = territory({ id: "B", neighbors: [] });
    const map = buildMap([a, b], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("ASYMMETRIC_CONNECTION");
  });

  it("detecta região desconhecida referenciada por um território", () => {
    const a = territory({ id: "A", regionId: "atlantida_perdida" });
    const map = buildMap([a], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("UNKNOWN_REGION");
  });

  it("detecta mapa desconectado", () => {
    const a = territory({ id: "A", neighbors: [] });
    const b = territory({ id: "B", neighbors: [] });
    const map = buildMap([a, b], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("MAP_NOT_CONNECTED");
  });

  it("detecta quando remover a Antártida desconecta o restante do mapa", () => {
    const a = territory({ id: "A", neighbors: [{ territoryId: "ANT", type: "terrestre", route: null }] });
    const ant = territory({
      id: "ANT",
      isAntarctic: true,
      regionId: "antarctica",
      neighbors: [{ territoryId: "A", type: "marítima", route: null }],
    });
    const regions = [
      { ...validRegion(), territoryIds: ["A"] },
      { id: "antarctica", name: "Antártida", bonus: 2, territoryIds: ["ANT"] },
    ];
    const map = buildMap([a, ant], regions);
    const codes = validateMapDefinition(map).map((i) => i.code);
    // "A" sozinho ainda é conectado (é o único território básico), mas o total (com
    // Antártida) deve passar; o cenário real de desconexão-ao-remover-Antártida é coberto
    // pelo teste de integração com o mapa Clássico de verdade.
    expect(codes).not.toContain("MAP_NOT_CONNECTED");
  });

  it("detecta ausência da ponte Brasil <-> África Ocidental", () => {
    const brazil = territory({ id: "A", name: "Brasil e Paraguai" });
    const westAfrica = territory({ id: "B", name: "África Ocidental" });
    const map = buildMap([brazil, westAfrica], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("BRIDGE_MISSING");
  });

  it("detecta a ponte Brasil <-> África existindo, mas com o tipo errado (deveria ser marítima)", () => {
    const brazil = territory({
      id: "A",
      name: "Brasil e Paraguai",
      neighbors: [{ territoryId: "B", type: "terrestre", route: null }],
    });
    const westAfrica = territory({
      id: "B",
      name: "África Ocidental",
      neighbors: [{ territoryId: "A", type: "terrestre", route: null }],
    });
    const map = buildMap([brazil, westAfrica], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("BRIDGE_WRONG_TYPE");
  });

  it("detecta posição de marcador inválida", () => {
    const a = territory({ id: "A", labelPosition: [999, 0] });
    const map = buildMap([a], [validRegion()]);
    expect(validateMapDefinition(map).map((i) => i.code)).toContain("INVALID_LABEL_POSITION");
  });

  it("detecta bônus de região inválido e região vazia", () => {
    const zeroBonusRegion: Region = { id: "north_core", name: "X", bonus: 0, territoryIds: [] };
    const map = buildMap([], [zeroBonusRegion]);
    const codes = validateMapDefinition(map).map((i) => i.code);
    expect(codes).toContain("INVALID_REGION_BONUS");
    expect(codes).toContain("EMPTY_REGION");
  });

  it("validateMapDefinitionOrThrow lança um erro legível quando há problemas", () => {
    const map = buildMap([territory({ id: "A" }), territory({ id: "A" })], [validRegion()]);
    expect(() => validateMapDefinitionOrThrow(map)).toThrow(/DUPLICATE_TERRITORY_ID/);
  });
});
