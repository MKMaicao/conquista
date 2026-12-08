import type { MapDefinition } from "@conquista/map-schema";
import { largestOwnedConnectedComponent } from "./adjacency.js";
import type { RandomSource } from "./random.js";
import { shuffle } from "./random.js";

/**
 * Os seis "continentes básicos" usados pelos objetivos secretos (seção 15) são EXATAMENTE os
 * valores de `Territory.continentId` do mapa Clássico (`africa`, `asia`, `europe`,
 * `north_america`, `oceania`, `south_america`) — já agrupados na origem dos dados
 * (`territorios.geojson`) conforme a regra do documento ("América do Norte inclui América
 * Central e Caribe", "África inclui Norte e Subsaariana", "Ásia inclui Sudeste Asiático"), e
 * DIFERENTES das 10 `regionId` mais finas usadas só para bônus de reforço
 * (`@conquista/map-schema` `REGION_BONUSES`). `antarctica` nunca é um dos seis básicos — "não
 * substitui um dos seis continentes básicos em objetivos de distribuição ou terceiro
 * continente" — por isso fica de fora desta lista.
 */
export const BASIC_CONTINENT_IDS = [
  "africa",
  "asia",
  "europe",
  "north_america",
  "oceania",
  "south_america",
] as const;
export type BasicContinentId = (typeof BASIC_CONTINENT_IDS)[number];

export const OBJECTIVE_IDS = [
  "M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08",
  "M09", "M10", "M11", "M12", "M13", "M14", "M15", "M16",
] as const;
export type ObjectiveId = (typeof OBJECTIVE_IDS)[number];

/** Módulo ainda não implementado nesta versão — um objetivo com qualquer entrada aqui nunca
 * pode ser sorteado (seção 15: "nunca sortear missão incompatível, impossível ou já cumprida").
 * Ver docs/DECISIONS.md, Fase 7 Bloco 7.0: M12-M15 dependem de capitais/fortaleza/bombardeio/
 * transporte, nenhum implementado ainda. */
export type RequiredModule = "CAPITALS" | "FORTRESS" | "AERIAL_BOMBARDMENT" | "AERIAL_TRANSPORT";

export type ObjectiveDefinition =
  | { id: ObjectiveId; category: "CONTROL_CONTINENTS"; continentIds: BasicContinentId[]; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "CONTROL_CONTINENTS_PLUS_EXTRA_TERRITORIES"; continentIds: BasicContinentId[]; extraTerritoryCount: number; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "CONTROL_CONTINENTS_PLUS_ANY_THIRD"; fixedContinentIds: BasicContinentId[]; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "TERRITORY_COUNT"; baseTarget: number; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "TERRITORY_COUNT_WITH_MIN_TROOPS"; baseTarget: number; minTroopsPerTerritory: number; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "TERRITORY_COUNT_WITH_ALL_CONTINENT_MINIMUMS"; baseTarget: number; minPerContinent: number; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "TERRITORY_COUNT_WITH_ANY_CONTINENT_THRESHOLDS"; baseTarget: number; minPerContinent: number; continentsNeeded: number; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "CONNECTED_BLOCK_WITH_ANY_CONTINENT_THRESHOLDS"; baseTarget: number; minPerContinent: number; continentsNeeded: number; requiredModules: RequiredModule[] }
  | { id: ObjectiveId; category: "ELIMINATE_RIVAL"; alternativeBaseTarget: number; requiredModules: RequiredModule[] };

/**
 * Catálogo oficial de 16 modelos (seção 15). M12-M15 ficam registrados (para o contrato e para
 * uma versão futura com os módulos prontos) mas sempre têm `requiredModules` não-vazio — ver
 * `isObjectiveEligible`, que é o único portão usado pelo sorteio.
 */
export const OBJECTIVE_CATALOG: Readonly<Record<ObjectiveId, ObjectiveDefinition>> = Object.freeze({
  M01: { id: "M01", category: "CONTROL_CONTINENTS", continentIds: ["asia", "south_america"], requiredModules: [] },
  M02: { id: "M02", category: "CONTROL_CONTINENTS", continentIds: ["asia", "africa"], requiredModules: [] },
  M03: { id: "M03", category: "CONTROL_CONTINENTS", continentIds: ["north_america", "africa"], requiredModules: [] },
  M04: { id: "M04", category: "CONTROL_CONTINENTS_PLUS_EXTRA_TERRITORIES", continentIds: ["north_america", "oceania"], extraTerritoryCount: 10, requiredModules: [] },
  M05: { id: "M05", category: "CONTROL_CONTINENTS_PLUS_ANY_THIRD", fixedContinentIds: ["europe", "south_america"], requiredModules: [] },
  M06: { id: "M06", category: "CONTROL_CONTINENTS_PLUS_ANY_THIRD", fixedContinentIds: ["europe", "oceania"], requiredModules: [] },
  M07: { id: "M07", category: "TERRITORY_COUNT", baseTarget: 38, requiredModules: [] },
  M08: { id: "M08", category: "TERRITORY_COUNT_WITH_MIN_TROOPS", baseTarget: 26, minTroopsPerTerritory: 2, requiredModules: [] },
  M09: { id: "M09", category: "ELIMINATE_RIVAL", alternativeBaseTarget: 38, requiredModules: [] },
  M10: { id: "M10", category: "TERRITORY_COUNT_WITH_ALL_CONTINENT_MINIMUMS", baseTarget: 26, minPerContinent: 3, requiredModules: [] },
  M11: { id: "M11", category: "CONNECTED_BLOCK_WITH_ANY_CONTINENT_THRESHOLDS", baseTarget: 26, minPerContinent: 4, continentsNeeded: 3, requiredModules: [] },
  M12: { id: "M12", category: "TERRITORY_COUNT", baseTarget: 26, requiredModules: ["CAPITALS"] },
  M13: { id: "M13", category: "TERRITORY_COUNT", baseTarget: 26, requiredModules: ["FORTRESS"] },
  M14: { id: "M14", category: "TERRITORY_COUNT", baseTarget: 26, requiredModules: ["AERIAL_BOMBARDMENT"] },
  M15: { id: "M15", category: "TERRITORY_COUNT", baseTarget: 26, requiredModules: ["AERIAL_TRANSPORT"] },
  M16: { id: "M16", category: "TERRITORY_COUNT_WITH_ANY_CONTINENT_THRESHOLDS", baseTarget: 26, minPerContinent: 8, continentsNeeded: 3, requiredModules: [] },
});

/** Seção 15: "nunca sortear missão incompatível, impossível ou já cumprida". `enabledModules`
 * são os módulos de fato ligados nesta partida (vazio em V1 — capitais/fortaleza/aéreo ainda
 * não têm lógica de servidor, ver docs/DECISIONS.md Fase 7 Bloco 7.0). */
export function isObjectiveEligible(definition: ObjectiveDefinition, enabledModules: ReadonlySet<RequiredModule>): boolean {
  return definition.requiredModules.every((module) => enabledModules.has(module));
}

/** `individualTarget = territóriosIniciaisDoJogador + 10` (seção 15) — calculado uma vez na
 * distribuição do objetivo e congelado dali em diante (nunca recalculado). */
export function calculateIndividualTarget(initialTerritoryCount: number): number {
  return initialTerritoryCount + 10;
}

/**
 * Aplica a tabela exata da seção 15 ("Aplicação exata da regra `territórios iniciais + 10`"):
 * só a meta TOTAL de territórios (ou o tamanho do bloco conectado) é ajustada, para
 * `max(baseFixo, individualTarget)` — nunca os sub-requisitos (continentes exigidos, tropas por
 * território, territórios por continente, fora-de-continente). M01-M06 nunca têm nenhum número
 * ajustado (retornam `null`): seus requisitos são só continentes, sem meta numérica própria.
 */
export function adjustedTerritoryTarget(definition: ObjectiveDefinition, individualTarget: number): number | null {
  switch (definition.category) {
    case "CONTROL_CONTINENTS":
    case "CONTROL_CONTINENTS_PLUS_ANY_THIRD":
      return null; // M01, M02, M03, M05, M06 — sem meta numérica, só continentes.
    case "CONTROL_CONTINENTS_PLUS_EXTRA_TERRITORIES":
      return null; // M04 — "10 territórios fora delas" é fixo, não a meta ajustada.
    case "TERRITORY_COUNT":
    case "TERRITORY_COUNT_WITH_MIN_TROOPS":
    case "TERRITORY_COUNT_WITH_ALL_CONTINENT_MINIMUMS":
    case "TERRITORY_COUNT_WITH_ANY_CONTINENT_THRESHOLDS":
    case "CONNECTED_BLOCK_WITH_ANY_CONTINENT_THRESHOLDS":
      return Math.max(definition.baseTarget, individualTarget);
    case "ELIMINATE_RIVAL":
      return Math.max(definition.alternativeBaseTarget, individualTarget); // só usado na alternativa.
  }
}

// ── Avaliadores puros por categoria (nunca espalhados pelo MatchService) ──────────────────

/** M01, M02, M03 (e a parte fixa de M04/M05/M06): controla TODOS os territórios de cada
 * continente informado. */
export function controlsAllTerritoriesInContinents(
  map: MapDefinition,
  ownedTerritoryIds: ReadonlySet<string>,
  continentIds: readonly BasicContinentId[],
): boolean {
  return continentIds.every((continentId) =>
    map.territories.filter((t) => t.continentId === continentId).every((t) => ownedTerritoryIds.has(t.id)),
  );
}

/** M04: dois continentes inteiros + N territórios quaisquer fora deles. */
export function controlsContinentsPlusExtraTerritories(
  map: MapDefinition,
  ownedTerritoryIds: ReadonlySet<string>,
  continentIds: readonly BasicContinentId[],
  extraTerritoryCount: number,
): boolean {
  if (!controlsAllTerritoriesInContinents(map, ownedTerritoryIds, continentIds)) return false;
  const continentSet = new Set<string>(continentIds);
  const extraOwned = [...ownedTerritoryIds].filter((id) => !continentSet.has(map.territoriesById.get(id)!.continentId));
  return extraOwned.length >= extraTerritoryCount;
}

/** M05, M06: dois continentes fixos + QUALQUER outro continente básico inteiro (à escolha —
 * satisfeito por qualquer terceiro, não um pré-determinado). */
export function controlsContinentsPlusAnyThird(
  map: MapDefinition,
  ownedTerritoryIds: ReadonlySet<string>,
  fixedContinentIds: readonly BasicContinentId[],
): boolean {
  if (!controlsAllTerritoriesInContinents(map, ownedTerritoryIds, fixedContinentIds)) return false;
  const fixedSet = new Set<string>(fixedContinentIds);
  const remaining = BASIC_CONTINENT_IDS.filter((id) => !fixedSet.has(id));
  return remaining.some((continentId) => controlsAllTerritoriesInContinents(map, ownedTerritoryIds, [continentId]));
}

/** M07: contagem pura de territórios. */
export function hasTerritoryCount(ownedCount: number, target: number): boolean {
  return ownedCount >= target;
}

/** M08: conta só os territórios que JÁ atendem ao mínimo de tropas — um território com menos
 * tropas não ajuda a atingir a meta, mesmo que o jogador possua mais territórios no total. */
export function hasTerritoryCountWithMinTroops(
  territories: ReadonlyArray<{ territoryId: string; ownerId: string | null; troopCount: number }>,
  playerId: string,
  target: number,
  minTroopsPerTerritory: number,
): boolean {
  const qualifying = territories.filter((t) => t.ownerId === playerId && t.troopCount >= minTroopsPerTerritory).length;
  return qualifying >= target;
}

/** M10: meta total de territórios + pelo menos N em CADA UM dos seis continentes básicos
 * (não apenas alguns). */
export function hasTerritoryCountWithAllContinentMinimums(
  map: MapDefinition,
  ownedTerritoryIds: ReadonlySet<string>,
  target: number,
  minPerContinent: number,
): boolean {
  if (ownedTerritoryIds.size < target) return false;
  return BASIC_CONTINENT_IDS.every((continentId) => {
    const ownedInContinent = map.territories.filter((t) => t.continentId === continentId && ownedTerritoryIds.has(t.id)).length;
    return ownedInContinent >= minPerContinent;
  });
}

/** M16: meta total de territórios + pelo menos N em QUALQUER `continentsNeeded` dos seis
 * continentes básicos (não precisa ser em todos, nem um conjunto pré-determinado). */
export function hasTerritoryCountWithAnyContinentThresholds(
  map: MapDefinition,
  ownedTerritoryIds: ReadonlySet<string>,
  target: number,
  minPerContinent: number,
  continentsNeeded: number,
): boolean {
  if (ownedTerritoryIds.size < target) return false;
  const qualifyingContinents = BASIC_CONTINENT_IDS.filter((continentId) => {
    const ownedInContinent = map.territories.filter((t) => t.continentId === continentId && ownedTerritoryIds.has(t.id)).length;
    return ownedInContinent >= minPerContinent;
  });
  return qualifyingContinents.length >= continentsNeeded;
}

/** M11: um ÚNICO bloco conectado (não a união de territórios espalhados) atingindo a meta de
 * tamanho, com pelo menos N territórios DESSE MESMO BLOCO em `continentsNeeded` continentes
 * básicos quaisquer. */
export function hasConnectedBlockWithAnyContinentThresholds(
  map: MapDefinition,
  ownerByTerritoryId: ReadonlyMap<string, string | null>,
  playerId: string,
  target: number,
  minPerContinent: number,
  continentsNeeded: number,
): boolean {
  const block = largestOwnedConnectedComponent(map, ownerByTerritoryId, playerId);
  if (block.size < target) return false;
  const qualifyingContinents = BASIC_CONTINENT_IDS.filter((continentId) => {
    const inBlock = map.territories.filter((t) => t.continentId === continentId && block.has(t.id)).length;
    return inBlock >= minPerContinent;
  });
  return qualifyingContinents.length >= continentsNeeded;
}

/** M09, condição principal: o rival indicado foi eliminado PELO PRÓPRIO dono da missão (não
 * por um terceiro). A alternativa (território total, ver `adjustedTerritoryTarget`) é decidida
 * por quem chama quando `target.isEliminated` é verdadeiro mas `target.eliminatedByPlayerId`
 * aponta para outro jogador — este avaliador só cobre a condição original. */
export function hasEliminatedTargetPersonally(
  target: { isEliminated: boolean; eliminatedByPlayerId: string | null },
  ownerPlayerId: string,
): boolean {
  return target.isEliminated && target.eliminatedByPlayerId === ownerPlayerId;
}

/** Vitória por Dominação sustentada (seção 15): ≥60% do mapa. Sem estado "pendente" — como só
 * um jogador age por turno e território só muda de mãos por conquista do jogador ativo,
 * reavaliar "alguém com ≥60% agora?" a cada início de turno é operacionalmente idêntico a
 * "manter até o início do próximo turno" (ver docs/DECISIONS.md, Fase 7 Bloco 7.0). Capital
 * própria (quando capitais estiverem ligadas) fica fora desta função nesta versão — capitais
 * não têm lógica de servidor ainda. */
export function hasSustainedDomination(ownedCount: number, totalMapTerritoryCount: number): boolean {
  return ownedCount >= Math.ceil(totalMapTerritoryCount * 0.6);
}

// ── Sorteio ────────────────────────────────────────────────────────────────────────────────

/**
 * Sorteia um objetivo elegível por jogador (seção 7: "sortear um objetivo secreto elegível
 * para cada jogador"). M09 nunca aponta a si mesmo nem um alvo repetido entre jogadores
 * diferentes seria uma regra à parte não exigida pelos documentos — cada jogador recebe seu
 * próprio sorteio independente, podendo (os documentos não proíbem) coincidir o mesmo modelo
 * entre dois jogadores diferentes, desde que cada alvo de M09 seja sempre outro participante
 * real (nunca o próprio sorteado).
 */
export function assignObjectives(
  playerIds: readonly string[],
  enabledModules: ReadonlySet<RequiredModule>,
  random: RandomSource,
): Array<{ playerId: string; objectiveId: ObjectiveId; targetPlayerId: string | null }> {
  const eligible = OBJECTIVE_IDS.filter((id) => isObjectiveEligible(OBJECTIVE_CATALOG[id], enabledModules));
  return playerIds.map((playerId) => {
    const objectiveId = shuffle(eligible, random)[0]!;
    const definition = OBJECTIVE_CATALOG[objectiveId];
    let targetPlayerId: string | null = null;
    if (definition.category === "ELIMINATE_RIVAL") {
      const rivals = playerIds.filter((id) => id !== playerId);
      targetPlayerId = shuffle(rivals, random)[0] ?? null;
    }
    return { playerId, objectiveId, targetPlayerId };
  });
}
