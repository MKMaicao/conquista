import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RawConnectionsFileSchema,
  RegionsGeoJsonSchema,
  TerritoriesGeoJsonSchema,
} from "./raw-files.js";
import { REGION_BONUSES } from "./region-bonuses.js";
import type { MapDefinition, Region, Territory } from "./types.js";

const ANTARCTICA_ID = "antarctica";

/** Raiz de content/maps/, resolvida a partir deste pacote (packages/map-schema -> raiz do monorepo). */
function defaultContentMapsRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "../../../content/maps");
}

function readJson<T>(filePath: string, schema: { parse: (data: unknown) => T }): T {
  const raw = readFileSync(filePath, "utf-8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Não foi possível interpretar ${filePath} como JSON: ${String(error)}`);
  }
  return schema.parse(parsed);
}

export interface LoadMapOptions {
  /** Raiz onde ficam as pastas de mapas (default: content/maps/ na raiz do monorepo). */
  contentMapsRoot?: string;
}

/**
 * Carrega e normaliza a definição de um mapa a partir dos arquivos oficiais em
 * content/maps/<mapId>/. Não redefine territórios ou conexões — só lê e organiza o que já
 * existe em conquista-conexoes.json, conquista-territorios.geojson e
 * conquista-regioes.geojson.
 */
export function loadMapDefinition(mapId: string, options: LoadMapOptions = {}): MapDefinition {
  const mapDir = path.join(options.contentMapsRoot ?? defaultContentMapsRoot(), mapId);

  const connections = readJson(
    path.join(mapDir, "conquista-conexoes.json"),
    RawConnectionsFileSchema,
  );
  const territoriesGeoJson = readJson(
    path.join(mapDir, "conquista-territorios.geojson"),
    TerritoriesGeoJsonSchema,
  );
  const regionsGeoJson = readJson(
    path.join(mapDir, "conquista-regioes.geojson"),
    RegionsGeoJsonSchema,
  );

  const labelPositionByCode = new Map<string, readonly [number, number]>();
  for (const feature of territoriesGeoJson.features) {
    labelPositionByCode.set(feature.properties.code, feature.properties.label);
  }

  const territories: Territory[] = connections.territories.map((raw) => {
    const labelPosition = labelPositionByCode.get(raw.code);
    if (!labelPosition) {
      throw new Error(
        `Território ${raw.code} (${raw.name}) não tem posição de marcador em conquista-territorios.geojson`,
      );
    }
    return {
      id: raw.code,
      number: raw.number,
      name: raw.name,
      continentId: raw.continent,
      regionId: raw.region,
      isAntarctic: raw.continent === ANTARCTICA_ID || raw.region === ANTARCTICA_ID,
      neighbors: raw.neighbors.map((neighbor) => ({
        territoryId: neighbor.code,
        type: neighbor.type,
        route: neighbor.route,
      })),
      labelPosition,
    };
  });

  const territoriesById = new Map(territories.map((t) => [t.id, t]));

  const regions: Region[] = regionsGeoJson.features.map((feature) => {
    const { id, name } = feature.properties;
    const bonus = REGION_BONUSES[id];
    if (bonus === undefined) {
      throw new Error(`Região ${id} (${name}) não tem bônus oficial cadastrado`);
    }
    return {
      id,
      name,
      bonus,
      territoryIds: territories.filter((t) => t.regionId === id).map((t) => t.id),
    };
  });
  const regionsById = new Map(regions.map((r) => [r.id, r]));

  const antarcticTerritoryCount = territories.filter((t) => t.isAntarctic).length;

  return {
    mapId,
    territoryCount: territories.length,
    baseTerritoryCount: territories.length - antarcticTerritoryCount,
    antarcticTerritoryCount,
    territories,
    territoriesById,
    regions,
    regionsById,
  };
}
