import { describe, expect, it } from "vitest";
import { loadMapDefinition } from "./loader.js";
import { REGION_BONUSES } from "./region-bonuses.js";
import { validateMapDefinition, validateMapDefinitionOrThrow } from "./validate.js";

describe("loadMapDefinition('classic')", () => {
  const map = loadMapDefinition("classic");

  it("carrega 74 territórios, 71 básicos e 3 da Antártida", () => {
    expect(map.territoryCount).toBe(74);
    expect(map.baseTerritoryCount).toBe(71);
    expect(map.antarcticTerritoryCount).toBe(3);
    expect(map.territories).toHaveLength(74);
  });

  it("não tem nenhum ID de território duplicado", () => {
    expect(map.territoriesById.size).toBe(map.territories.length);
  });

  it("carrega as 10 regiões oficiais com os bônus corretos", () => {
    expect(map.regions).toHaveLength(10);
    for (const region of map.regions) {
      expect(region.bonus).toBe(REGION_BONUSES[region.id]);
      expect(region.territoryIds.length).toBeGreaterThan(0);
    }
  });

  it("toda conexão é simétrica e aponta para um território existente", () => {
    for (const territory of map.territories) {
      for (const neighbor of territory.neighbors) {
        const neighborTerritory = map.territoriesById.get(neighbor.territoryId);
        expect(neighborTerritory, `${territory.id} -> ${neighbor.territoryId}`).toBeDefined();
        expect(
          neighborTerritory!.neighbors.some((n) => n.territoryId === territory.id),
          `${neighbor.territoryId} deveria referenciar ${territory.id} de volta`,
        ).toBe(true);
      }
    }
  });

  it("tem a ponte marítima Brasil e Paraguai <-> África Ocidental", () => {
    const brazil = map.territories.find((t) => t.name === "Brasil e Paraguai");
    const westAfrica = map.territories.find((t) => t.name === "África Ocidental");
    expect(brazil).toBeDefined();
    expect(westAfrica).toBeDefined();
    const bridge = brazil!.neighbors.find((n) => n.territoryId === westAfrica!.id);
    expect(bridge?.type).toBe("marítima");
  });

  it("toda posição de marcador é uma coordenada geográfica válida", () => {
    for (const territory of map.territories) {
      const [lng, lat] = territory.labelPosition;
      expect(Number.isFinite(lng)).toBe(true);
      expect(Number.isFinite(lat)).toBe(true);
      expect(Math.abs(lng)).toBeLessThanOrEqual(180);
      expect(Math.abs(lat)).toBeLessThanOrEqual(90);
    }
  });

  it("passa em todas as validações completas do pacote do mapa, sem nenhum problema", () => {
    expect(validateMapDefinition(map)).toEqual([]);
    expect(() => validateMapDefinitionOrThrow(map)).not.toThrow();
  });

  it("permanece um mapa conectado mesmo removendo os 3 territórios da Antártida", () => {
    const baseIds = new Set(map.territories.filter((t) => !t.isAntarctic).map((t) => t.id));
    for (const id of baseIds) {
      const territory = map.territoriesById.get(id)!;
      const reachableNeighborsExist = territory.neighbors.some((n) => baseIds.has(n.territoryId));
      // Cada território básico tem ao menos um vizinho básico (ninguém fica isolado ao
      // desativar a Antártida) — checagem direta complementar à busca em largura do validate.
      if (baseIds.size > 1) {
        expect(reachableNeighborsExist, id).toBe(true);
      }
    }
  });
});
