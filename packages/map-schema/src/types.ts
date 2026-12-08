export type NeighborType = "terrestre" | "marítima";

export interface TerritoryNeighbor {
  territoryId: string;
  type: NeighborType;
  route: string | null;
}

export interface Territory {
  id: string;
  number: number;
  name: string;
  continentId: string;
  regionId: string;
  isAntarctic: boolean;
  neighbors: TerritoryNeighbor[];
  /** Posição [longitude, latitude] do marcador/rótulo, vinda do geojson oficial do mapa. */
  labelPosition: readonly [number, number];
}

export interface Region {
  id: string;
  name: string;
  bonus: number;
  territoryIds: string[];
}

export interface MapDefinition {
  mapId: string;
  territoryCount: number;
  baseTerritoryCount: number;
  antarcticTerritoryCount: number;
  territories: Territory[];
  territoriesById: ReadonlyMap<string, Territory>;
  regions: Region[];
  regionsById: ReadonlyMap<string, Region>;
}
