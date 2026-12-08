import type { MapDefinition } from "./types.js";

export interface ValidationIssue {
  code: string;
  message: string;
}

const EXPECTED_BASE_TERRITORY_COUNT = 71;
const EXPECTED_ANTARCTIC_TERRITORY_COUNT = 3;
const EXPECTED_TOTAL_TERRITORY_COUNT = 74;
const BRAZIL_NAME = "Brasil e Paraguai";
const WEST_AFRICA_NAME = "África Ocidental";

function findConnectedComponent(
  startId: string,
  territoryIds: Set<string>,
  neighborsOf: (id: string) => string[],
): Set<string> {
  const visited = new Set<string>([startId]);
  const stack = [startId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const neighborId of neighborsOf(current)) {
      if (!territoryIds.has(neighborId) || visited.has(neighborId)) continue;
      visited.add(neighborId);
      stack.push(neighborId);
    }
  }
  return visited;
}

function checkConnectivity(
  map: MapDefinition,
  territoryIds: Set<string>,
  label: string,
): ValidationIssue[] {
  if (territoryIds.size === 0) {
    return [{ code: "EMPTY_MAP", message: `${label}: nenhum território para validar conectividade` }];
  }
  const neighborsOf = (id: string): string[] =>
    (map.territoriesById.get(id)?.neighbors ?? [])
      .map((n) => n.territoryId)
      .filter((n) => territoryIds.has(n));
  const [start] = territoryIds;
  const reached = findConnectedComponent(start!, territoryIds, neighborsOf);
  if (reached.size !== territoryIds.size) {
    const unreached = [...territoryIds].filter((id) => !reached.has(id));
    return [
      {
        code: "MAP_NOT_CONNECTED",
        message: `${label}: mapa desconectado — inalcançáveis a partir de ${start}: ${unreached.join(", ")}`,
      },
    ];
  }
  return [];
}

/**
 * Valida uma MapDefinition já carregada (ver loadMapDefinition). Retorna a lista completa de
 * problemas encontrados (não para no primeiro erro), para relatórios e testes completos do
 * pacote do mapa.
 */
export function validateMapDefinition(map: MapDefinition): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // IDs únicos.
  const seenIds = new Set<string>();
  for (const territory of map.territories) {
    if (seenIds.has(territory.id)) {
      issues.push({ code: "DUPLICATE_TERRITORY_ID", message: `ID duplicado: ${territory.id}` });
    }
    seenIds.add(territory.id);
  }

  // Contagens oficiais: 71 básicos, 74 com Antártida.
  if (map.baseTerritoryCount !== EXPECTED_BASE_TERRITORY_COUNT) {
    issues.push({
      code: "UNEXPECTED_BASE_COUNT",
      message: `Esperado ${EXPECTED_BASE_TERRITORY_COUNT} territórios básicos, encontrado ${map.baseTerritoryCount}`,
    });
  }
  if (map.antarcticTerritoryCount !== EXPECTED_ANTARCTIC_TERRITORY_COUNT) {
    issues.push({
      code: "UNEXPECTED_ANTARCTIC_COUNT",
      message: `Esperado ${EXPECTED_ANTARCTIC_TERRITORY_COUNT} territórios da Antártida, encontrado ${map.antarcticTerritoryCount}`,
    });
  }
  if (map.territoryCount !== EXPECTED_TOTAL_TERRITORY_COUNT) {
    issues.push({
      code: "UNEXPECTED_TOTAL_COUNT",
      message: `Esperado ${EXPECTED_TOTAL_TERRITORY_COUNT} territórios no total, encontrado ${map.territoryCount}`,
    });
  }

  // Conexões: apontam para territórios existentes e são simétricas.
  for (const territory of map.territories) {
    for (const neighbor of territory.neighbors) {
      const neighborTerritory = map.territoriesById.get(neighbor.territoryId);
      if (!neighborTerritory) {
        issues.push({
          code: "NEIGHBOR_NOT_FOUND",
          message: `${territory.id} referencia vizinho inexistente ${neighbor.territoryId}`,
        });
        continue;
      }
      const backReference = neighborTerritory.neighbors.find(
        (n) => n.territoryId === territory.id,
      );
      if (!backReference) {
        issues.push({
          code: "ASYMMETRIC_CONNECTION",
          message: `${territory.id} -> ${neighbor.territoryId} não é simétrica (falta o caminho de volta)`,
        });
      }
    }
  }

  // Regiões e continentes válidos: toda região referenciada por um território existe em map.regions.
  for (const territory of map.territories) {
    if (!map.regionsById.has(territory.regionId)) {
      issues.push({
        code: "UNKNOWN_REGION",
        message: `${territory.id} referencia região desconhecida ${territory.regionId}`,
      });
    }
  }

  // Mapa conectado com e sem a Antártida (o modo de 71 territórios também precisa ser jogável).
  const allIds = new Set(map.territories.map((t) => t.id));
  issues.push(...checkConnectivity(map, allIds, "Mapa completo (74 territórios)"));
  const baseIds = new Set(map.territories.filter((t) => !t.isAntarctic).map((t) => t.id));
  issues.push(...checkConnectivity(map, baseIds, "Mapa básico (71 territórios, sem Antártida)"));

  // Ponte Brasil <-> África Ocidental.
  const brazil = map.territories.find((t) => t.name === BRAZIL_NAME);
  const westAfrica = map.territories.find((t) => t.name === WEST_AFRICA_NAME);
  if (!brazil || !westAfrica) {
    issues.push({
      code: "BRIDGE_TERRITORY_MISSING",
      message: `Não encontrei ${BRAZIL_NAME} e/ou ${WEST_AFRICA_NAME} para validar a ponte`,
    });
  } else {
    const bridge = brazil.neighbors.find((n) => n.territoryId === westAfrica.id);
    if (!bridge) {
      issues.push({
        code: "BRIDGE_MISSING",
        message: `Ponte obrigatória ${BRAZIL_NAME} <-> ${WEST_AFRICA_NAME} não existe`,
      });
    } else if (bridge.type !== "marítima") {
      issues.push({
        code: "BRIDGE_WRONG_TYPE",
        message: `Ponte ${BRAZIL_NAME} <-> ${WEST_AFRICA_NAME} deveria ser marítima, é ${bridge.type}`,
      });
    }
  }

  // Posições de marcadores: coordenadas finitas dentro de uma faixa geográfica plausível.
  for (const territory of map.territories) {
    const [lng, lat] = territory.labelPosition;
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
      issues.push({
        code: "INVALID_LABEL_POSITION",
        message: `${territory.id} tem posição de marcador inválida: [${lng}, ${lat}]`,
      });
    }
  }

  // Bônus territoriais: toda região tem um bônus positivo cadastrado.
  for (const region of map.regions) {
    if (!Number.isInteger(region.bonus) || region.bonus <= 0) {
      issues.push({
        code: "INVALID_REGION_BONUS",
        message: `Região ${region.id} tem bônus inválido: ${region.bonus}`,
      });
    }
    if (region.territoryIds.length === 0) {
      issues.push({
        code: "EMPTY_REGION",
        message: `Região ${region.id} não tem nenhum território associado`,
      });
    }
  }

  return issues;
}

export function validateMapDefinitionOrThrow(map: MapDefinition): void {
  const issues = validateMapDefinition(map);
  if (issues.length > 0) {
    const details = issues.map((issue) => `[${issue.code}] ${issue.message}`).join("\n");
    throw new Error(`Mapa ${map.mapId} reprovado na validação:\n${details}`);
  }
}
