import type { MapDefinition } from "@conquista/map-schema";

/**
 * Maior bloco conectado de territórios do jogador (seção 15, M11: "bloco conectado de N
 * territórios"). Território isolado conta como um bloco de tamanho 1. Mesma busca em largura
 * restrita ao dono já usada por `hasOwnedPath`, aqui explorando TODOS os territórios do jogador
 * em vez de só verificar conectividade entre dois pontos fixos — se o jogador tiver vários
 * grupos desconectados entre si, retorna o maior deles, nunca a união de todos.
 */
export function largestOwnedConnectedComponent(
  map: MapDefinition,
  ownerByTerritoryId: ReadonlyMap<string, string | null>,
  playerId: string,
): Set<string> {
  const owned = [...ownerByTerritoryId.entries()]
    .filter(([, ownerId]) => ownerId === playerId)
    .map(([territoryId]) => territoryId);
  const globalVisited = new Set<string>();
  let largest = new Set<string>();

  for (const start of owned) {
    if (globalVisited.has(start)) continue;
    const component = new Set<string>([start]);
    globalVisited.add(start);
    const queue = [start];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const territory = map.territoriesById.get(current);
      if (!territory) continue;
      for (const neighbor of territory.neighbors) {
        if (ownerByTerritoryId.get(neighbor.territoryId) !== playerId) continue;
        if (component.has(neighbor.territoryId)) continue;
        component.add(neighbor.territoryId);
        globalVisited.add(neighbor.territoryId);
        queue.push(neighbor.territoryId);
      }
    }
    if (component.size > largest.size) largest = component;
  }
  return largest;
}

/**
 * "Origem e alvo precisam estar diretamente conectados na lista oficial do mapa" (seção 10).
 * Conta tanto fronteira terrestre quanto ponte marítima — o modelo de mapa não distingue os
 * dois tipos para fins de ataque, só para o estilo visual da linha (Fase 4).
 */
export function areTerritoriesAdjacent(
  map: MapDefinition,
  fromTerritoryId: string,
  toTerritoryId: string,
): boolean {
  const from = map.territoriesById.get(fromTerritoryId);
  if (!from) return false;
  return from.neighbors.some((neighbor) => neighbor.territoryId === toTerritoryId);
}

/**
 * Remanejamento (seção 11): existe um caminho entre origem e destino composto somente por
 * territórios do próprio jogador; fronteiras terrestres e pontes marítimas contam no
 * caminho. Busca em largura restrita aos territórios de `ownerByTerritoryId === playerId`.
 */
export function hasOwnedPath(
  map: MapDefinition,
  ownerByTerritoryId: ReadonlyMap<string, string | null>,
  playerId: string,
  fromTerritoryId: string,
  toTerritoryId: string,
): boolean {
  if (fromTerritoryId === toTerritoryId) return true;
  if (ownerByTerritoryId.get(fromTerritoryId) !== playerId) return false;
  if (ownerByTerritoryId.get(toTerritoryId) !== playerId) return false;

  const visited = new Set<string>([fromTerritoryId]);
  const queue: string[] = [fromTerritoryId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === toTerritoryId) return true;
    const territory = map.territoriesById.get(current);
    if (!territory) continue;
    for (const neighbor of territory.neighbors) {
      if (visited.has(neighbor.territoryId)) continue;
      if (ownerByTerritoryId.get(neighbor.territoryId) !== playerId) continue;
      visited.add(neighbor.territoryId);
      queue.push(neighbor.territoryId);
    }
  }
  return false;
}
