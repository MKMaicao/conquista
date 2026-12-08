import type { MapDefinition } from "@conquista/map-schema";

/**
 * Seção 9 do prompt mestre: `max(3, floor(territórios controlados / 3))`. Constantes
 * nomeadas do ruleset — não hardcoded dentro da função — para um ruleset futuro poder
 * substituí-las sem mexer na lógica.
 */
export const MIN_BASE_REINFORCEMENTS = 3;
export const TERRITORIES_PER_REINFORCEMENT = 3;

export function calculateBaseReinforcements(controlledTerritoryCount: number): number {
  return Math.max(
    MIN_BASE_REINFORCEMENTS,
    Math.floor(controlledTerritoryCount / TERRITORIES_PER_REINFORCEMENT),
  );
}

export interface RegionReinforcement {
  regionId: string;
  amount: number;
}

/**
 * "Somar os bônus das regiões totalmente controladas no começo do turno" (seção 9).
 * Território ausente do mapa da partida (ex.: setor antártico com Antártida desativada)
 * conta como não-controlado, então uma região com territórios ausentes nunca fecha.
 */
export function calculateRegionReinforcements(
  map: MapDefinition,
  playerId: string,
  ownerByTerritoryId: ReadonlyMap<string, string | null>,
): RegionReinforcement[] {
  const result: RegionReinforcement[] = [];
  for (const region of map.regions) {
    if (region.bonus <= 0) continue;
    const controlsAll = region.territoryIds.every(
      (territoryId) => ownerByTerritoryId.get(territoryId) === playerId,
    );
    if (controlsAll) result.push({ regionId: region.id, amount: region.bonus });
  }
  return result;
}
