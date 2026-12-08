import { z } from "zod";

/**
 * Schemas para os arquivos brutos em content/maps/<mapId>/. Não redefinem a topologia do
 * mapa — só descrevem o formato dos arquivos de origem para podermos ler e validar sem
 * duplicar territórios/conexões manualmente no código (exigência da Fase 4, Bloco 4.1).
 */

export const NeighborTypeSchema = z.enum(["terrestre", "marítima"]);

export const RawNeighborSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  type: NeighborTypeSchema,
  route: z.string().nullable(),
});

export const RawTerritorySchema = z.object({
  number: z.number().int().positive(),
  code: z.string().min(1),
  name: z.string().min(1),
  continent: z.string().min(1),
  region: z.string().min(1),
  neighbors: z.array(RawNeighborSchema),
});

export const RawConnectionsFileSchema = z.object({
  territory_count: z.number().int().positive(),
  land_connections: z.number().int().nonnegative(),
  sea_connections: z.number().int().nonnegative(),
  territories: z.array(RawTerritorySchema),
  sea_routes: z.array(z.unknown()).optional(),
});

export type RawConnectionsFile = z.infer<typeof RawConnectionsFileSchema>;
export type RawTerritory = z.infer<typeof RawTerritorySchema>;

export const RegionFeaturePropertiesSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

export const RegionsGeoJsonSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      properties: RegionFeaturePropertiesSchema,
    }),
  ),
});

export type RegionsGeoJson = z.infer<typeof RegionsGeoJsonSchema>;

const LngLatSchema = z.tuple([z.number(), z.number()]);

export const TerritoryFeaturePropertiesSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  continent: z.string().min(1),
  region: z.string().min(1),
  number: z.number().int().positive(),
  label: LngLatSchema,
});

export const TerritoriesGeoJsonSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      properties: TerritoryFeaturePropertiesSchema,
      geometry: z.object({
        type: z.enum(["Polygon", "MultiPolygon"]),
        coordinates: z.unknown(),
      }),
    }),
  ),
});

export type TerritoriesGeoJson = z.infer<typeof TerritoriesGeoJsonSchema>;
