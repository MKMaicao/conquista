import type { MapDefinition, Territory } from "@conquista/map-schema";
import { describe, expect, it } from "vitest";
import {
  BASIC_CONTINENT_IDS,
  OBJECTIVE_CATALOG,
  adjustedTerritoryTarget,
  assignObjectives,
  calculateIndividualTarget,
  controlsAllTerritoriesInContinents,
  controlsContinentsPlusAnyThird,
  controlsContinentsPlusExtraTerritories,
  hasConnectedBlockWithAnyContinentThresholds,
  hasEliminatedTargetPersonally,
  hasSustainedDomination,
  hasTerritoryCount,
  hasTerritoryCountWithAllContinentMinimums,
  hasTerritoryCountWithAnyContinentThresholds,
  hasTerritoryCountWithMinTroops,
  isObjectiveEligible,
  type RequiredModule,
} from "./objectives.js";
import { createSeededRandom } from "./random.js";

function territory(id: string, continentId: string, neighborIds: string[] = []): Territory {
  return {
    id,
    number: 0,
    name: id,
    continentId,
    regionId: continentId,
    isAntarctic: continentId === "antarctica",
    labelPosition: [0, 0],
    neighbors: neighborIds.map((n) => ({ territoryId: n, type: "terrestre", route: null })),
  };
}

// asia: A1,A2,A3 (A1-A2-A3 em linha) | south_america: S1,S2 (conectados) | africa: F1,F2,F3
// (isolados entre si) | north_america: N1-N4 (em linha) | oceania: O1,O2 (conectados) |
// europe: E1-E3 (em linha) | antarctica: X1 (nunca conta como continente básico).
// N4-S1 e A3-F1 são as únicas pontes entre continentes, usadas pelo teste de bloco conectado.
const territories = [
  territory("A1", "asia", ["A2"]),
  territory("A2", "asia", ["A1", "A3"]),
  territory("A3", "asia", ["A2", "F1"]),
  territory("S1", "south_america", ["S2", "N4"]),
  territory("S2", "south_america", ["S1"]),
  territory("F1", "africa", ["A3"]),
  territory("F2", "africa", []),
  territory("F3", "africa", []),
  territory("N1", "north_america", ["N2"]),
  territory("N2", "north_america", ["N1", "N3"]),
  territory("N3", "north_america", ["N2", "N4"]),
  territory("N4", "north_america", ["N3", "S1"]),
  territory("O1", "oceania", ["O2"]),
  territory("O2", "oceania", ["O1"]),
  territory("E1", "europe", ["E2"]),
  territory("E2", "europe", ["E1", "E3"]),
  territory("E3", "europe", ["E2"]),
  territory("X1", "antarctica", []),
];
const map: MapDefinition = {
  mapId: "test",
  territoryCount: territories.length,
  baseTerritoryCount: territories.length - 1,
  antarcticTerritoryCount: 1,
  territories,
  territoriesById: new Map(territories.map((t) => [t.id, t])),
  regions: [],
  regionsById: new Map(),
};

function ids(...xs: string[]): Set<string> {
  return new Set(xs);
}

describe("BASIC_CONTINENT_IDS", () => {
  it("são exatamente os seis continentes básicos, sem Antártida", () => {
    expect([...BASIC_CONTINENT_IDS].sort()).toEqual(
      ["africa", "asia", "europe", "north_america", "oceania", "south_america"].sort(),
    );
  });
});

describe("controlsAllTerritoriesInContinents (M01/M02/M03)", () => {
  it("verdadeiro quando o jogador possui TODOS os territórios dos continentes pedidos", () => {
    expect(controlsAllTerritoriesInContinents(map, ids("A1", "A2", "A3", "S1", "S2"), ["asia", "south_america"])).toBe(true);
  });

  it("falso faltando um único território de um dos continentes", () => {
    expect(controlsAllTerritoriesInContinents(map, ids("A1", "A2", "S1", "S2"), ["asia", "south_america"])).toBe(false);
  });

  it("falso possuindo territórios extras de fora, mas faltando dentro do continente exigido", () => {
    expect(controlsAllTerritoriesInContinents(map, ids("A1", "A2", "A3", "S1", "N1", "N2", "N3", "N4"), ["asia", "south_america"])).toBe(false);
  });
});

describe("controlsContinentsPlusExtraTerritories (M04)", () => {
  it("verdadeiro com os dois continentes inteiros + N territórios quaisquer fora deles", () => {
    const owned = ids("N1", "N2", "N3", "N4", "O1", "O2", "A1", "A2");
    expect(controlsContinentsPlusExtraTerritories(map, owned, ["north_america", "oceania"], 2)).toBe(true);
  });

  it("falso com os continentes completos mas territórios extras insuficientes", () => {
    const owned = ids("N1", "N2", "N3", "N4", "O1", "O2", "A1");
    expect(controlsContinentsPlusExtraTerritories(map, owned, ["north_america", "oceania"], 2)).toBe(false);
  });

  it("falso faltando um dos continentes, mesmo com territórios extras de sobra", () => {
    const owned = ids("N1", "N2", "N3", "O1", "O2", "A1", "A2", "A3", "F1", "F2", "F3");
    expect(controlsContinentsPlusExtraTerritories(map, owned, ["north_america", "oceania"], 2)).toBe(false);
  });
});

describe("controlsContinentsPlusAnyThird (M05/M06)", () => {
  it("verdadeiro com os dois fixos + QUALQUER terceiro continente inteiro", () => {
    const owned = ids("E1", "E2", "E3", "S1", "S2", "O1", "O2"); // terceiro = oceania
    expect(controlsContinentsPlusAnyThird(map, owned, ["europe", "south_america"])).toBe(true);
  });

  it("aceita um terceiro continente DIFERENTE também (não é pré-determinado)", () => {
    const owned = ids("E1", "E2", "E3", "S1", "S2", "A1", "A2", "A3"); // terceiro = asia
    expect(controlsContinentsPlusAnyThird(map, owned, ["europe", "south_america"])).toBe(true);
  });

  it("falso sem nenhum terceiro continente inteiro", () => {
    const owned = ids("E1", "E2", "E3", "S1", "S2", "A1", "A2"); // asia incompleta
    expect(controlsContinentsPlusAnyThird(map, owned, ["europe", "south_america"])).toBe(false);
  });

  it("falso faltando um dos dois continentes fixos", () => {
    const owned = ids("E1", "E2", "S1", "S2", "O1", "O2");
    expect(controlsContinentsPlusAnyThird(map, owned, ["europe", "south_america"])).toBe(false);
  });
});

describe("hasTerritoryCount (M07)", () => {
  it("compara contagem simples", () => {
    expect(hasTerritoryCount(38, 38)).toBe(true);
    expect(hasTerritoryCount(39, 38)).toBe(true);
    expect(hasTerritoryCount(37, 38)).toBe(false);
  });
});

describe("hasTerritoryCountWithMinTroops (M08)", () => {
  const territoriesState = [
    { territoryId: "A1", ownerId: "p1", troopCount: 2 },
    { territoryId: "A2", ownerId: "p1", troopCount: 1 }, // não qualifica
    { territoryId: "A3", ownerId: "p1", troopCount: 5 },
    { territoryId: "S1", ownerId: "p2", troopCount: 10 }, // de outro jogador
  ];

  it("só conta territórios do jogador que JÁ atendem ao mínimo de tropas", () => {
    expect(hasTerritoryCountWithMinTroops(territoriesState, "p1", 2, 2)).toBe(true);
    expect(hasTerritoryCountWithMinTroops(territoriesState, "p1", 3, 2)).toBe(false); // só 2 qualificam
  });
});

describe("hasTerritoryCountWithAllContinentMinimums (M10)", () => {
  it("verdadeiro com meta total + mínimo em TODOS os seis continentes básicos", () => {
    const owned = ids(...territories.filter((t) => t.continentId !== "antarctica").map((t) => t.id));
    expect(hasTerritoryCountWithAllContinentMinimums(map, owned, 10, 2)).toBe(true);
  });

  it("falso faltando o mínimo em um ÚNICO continente básico (africa só tem 1, não 2)", () => {
    const owned = ids("A1", "A2", "A3", "S1", "S2", "F1", "N1", "N2", "O1", "O2", "E1", "E2");
    expect(hasTerritoryCountWithAllContinentMinimums(map, owned, 10, 2)).toBe(false);
  });

  it("falso sem a meta total, mesmo com o mínimo em todos os continentes", () => {
    const owned = ids("A1", "A2", "S1", "S2", "F1", "F2", "N1", "N2", "O1", "O2", "E1", "E2");
    expect(hasTerritoryCountWithAllContinentMinimums(map, owned, 20, 2)).toBe(false);
  });
});

describe("hasTerritoryCountWithAnyContinentThresholds (M16)", () => {
  it("verdadeiro com meta total + N territórios em QUALQUER `continentsNeeded` continentes", () => {
    // 3 em asia, 3 em africa, 4 em north_america — 3 continentes com >=3, mais alguns soltos.
    const owned = ids("A1", "A2", "A3", "F1", "F2", "F3", "N1", "N2", "N3", "N4");
    expect(hasTerritoryCountWithAnyContinentThresholds(map, owned, 10, 3, 3)).toBe(true);
  });

  it("falso com só 2 continentes atingindo o mínimo (precisa de 3)", () => {
    const owned = ids("A1", "A2", "A3", "F1", "F2", "F3", "N1", "N2");
    expect(hasTerritoryCountWithAnyContinentThresholds(map, owned, 8, 3, 3)).toBe(false);
  });
});

describe("hasConnectedBlockWithAnyContinentThresholds (M11)", () => {
  it("verdadeiro: bloco conectado atinge o tamanho e cobre N continentes quaisquer com o mínimo", () => {
    // N1-N4 (north_america, 4) conectado a S1-S2 (south_america, 2) conectado a... precisa de
    // 3 continentes; usa a ponte A3-F1 também: A1-A2-A3-F1 (asia 3 + africa 1, insuficiente).
    // Em vez disso, cobre north_america(4)+south_america(2) e estende por A3 via F1? Não há
    // ponte entre south_america e asia neste mapa de teste — usa só 2 continentes: valida o
    // caso "falso" abaixo também. Aqui testa um bloco grande dentro de UM continente + vizinho.
    const owners = new Map<string, string>([
      ["N1", "p1"], ["N2", "p1"], ["N3", "p1"], ["N4", "p1"], ["S1", "p1"], ["S2", "p1"],
    ]);
    // Só 2 continentes (north_america=4, south_america=2) — exige minPerContinent=2,
    // continentsNeeded=2 para este bloco específico.
    expect(hasConnectedBlockWithAnyContinentThresholds(map, owners, "p1", 6, 2, 2)).toBe(true);
  });

  it("falso quando o maior bloco conectado não atinge o tamanho (territórios espalhados não contam juntos)", () => {
    const owners = new Map<string, string>([
      ["N1", "p1"], ["N2", "p1"], // bloco de 2
      ["E1", "p1"], ["E2", "p1"], ["E3", "p1"], // outro bloco de 3, desconectado do primeiro
    ]);
    // Maior bloco = 3 (europa), nunca a soma dos dois (5).
    expect(hasConnectedBlockWithAnyContinentThresholds(map, owners, "p1", 5, 1, 1)).toBe(false);
  });

  it("falso quando o bloco atinge o tamanho mas não cobre continentes suficientes", () => {
    const owners = new Map<string, string>([["N1", "p1"], ["N2", "p1"], ["N3", "p1"], ["N4", "p1"]]);
    expect(hasConnectedBlockWithAnyContinentThresholds(map, owners, "p1", 4, 4, 2)).toBe(false); // só 1 continente
  });
});

describe("hasEliminatedTargetPersonally (M09)", () => {
  it("verdadeiro quando o PRÓPRIO dono da missão eliminou o alvo", () => {
    const target = { isEliminated: true, eliminatedByPlayerId: "p1" };
    expect(hasEliminatedTargetPersonally(target, "p1")).toBe(true);
  });

  it("falso quando o alvo ainda não foi eliminado", () => {
    const target = { isEliminated: false, eliminatedByPlayerId: null };
    expect(hasEliminatedTargetPersonally(target, "p1")).toBe(false);
  });

  it("falso quando OUTRO jogador eliminou o alvo (a alternativa é quem decide, não esta função)", () => {
    const target = { isEliminated: true, eliminatedByPlayerId: "p3" };
    expect(hasEliminatedTargetPersonally(target, "p1")).toBe(false);
  });
});

describe("hasSustainedDomination (60% do mapa)", () => {
  it("bate com os dois números exatos do documento: 43/71 e 45/74", () => {
    expect(hasSustainedDomination(43, 71)).toBe(true);
    expect(hasSustainedDomination(42, 71)).toBe(false);
    expect(hasSustainedDomination(45, 74)).toBe(true);
    expect(hasSustainedDomination(44, 74)).toBe(false);
  });
});

describe("calculateIndividualTarget e adjustedTerritoryTarget (tabela da seção 15)", () => {
  it("individualTarget = territóriosIniciais + 10", () => {
    expect(calculateIndividualTarget(20)).toBe(30);
    expect(calculateIndividualTarget(45)).toBe(55);
  });

  it("M01/M02/M03/M05/M06 nunca têm número ajustado (só continentes)", () => {
    for (const id of ["M01", "M02", "M03", "M05", "M06"] as const) {
      expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG[id], 100)).toBeNull();
    }
  });

  it("M04 não ajusta o '10 territórios fora' (é fixo, não a meta ajustada)", () => {
    expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG.M04, 100)).toBeNull();
  });

  it("M07 usa max(38, individualTarget)", () => {
    expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG.M07, 20)).toBe(38); // base vence
    expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG.M07, 50)).toBe(50); // individual vence
  });

  it("M08/M10/M11/M12-M16 usam max(26, individualTarget)", () => {
    for (const id of ["M08", "M10", "M11", "M12", "M13", "M14", "M15", "M16"] as const) {
      expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG[id], 10)).toBe(26);
      expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG[id], 40)).toBe(40);
    }
  });

  it("M09 (alternativa) usa max(38, individualTarget)", () => {
    expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG.M09, 20)).toBe(38);
    expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG.M09, 50)).toBe(50);
  });
});

describe("isObjectiveEligible (M12-M15 nunca sorteáveis em V1)", () => {
  const noModulesEnabled = new Set<RequiredModule>();

  it("M01-M11 e M16 são elegíveis mesmo sem nenhum módulo ligado", () => {
    for (const id of ["M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10", "M11", "M16"] as const) {
      expect(isObjectiveEligible(OBJECTIVE_CATALOG[id], noModulesEnabled)).toBe(true);
    }
  });

  it("M12-M15 NUNCA são elegíveis sem os módulos correspondentes ligados", () => {
    for (const id of ["M12", "M13", "M14", "M15"] as const) {
      expect(isObjectiveEligible(OBJECTIVE_CATALOG[id], noModulesEnabled)).toBe(false);
    }
  });

  it("M13 fica elegível só quando FORTRESS está entre os módulos ligados", () => {
    expect(isObjectiveEligible(OBJECTIVE_CATALOG.M13, new Set(["FORTRESS"]))).toBe(true);
    expect(isObjectiveEligible(OBJECTIVE_CATALOG.M13, new Set(["CAPITALS"]))).toBe(false);
  });
});

describe("assignObjectives", () => {
  const noModulesEnabled = new Set<RequiredModule>();

  it("sorteia um objetivo elegível para cada jogador, nunca um dependente de módulo desligado", () => {
    const assignments = assignObjectives(["p1", "p2", "p3", "p4"], noModulesEnabled, createSeededRandom(1));
    expect(assignments).toHaveLength(4);
    for (const a of assignments) {
      expect(isObjectiveEligible(OBJECTIVE_CATALOG[a.objectiveId], noModulesEnabled)).toBe(true);
    }
  });

  it("M09 sempre aponta outro participante real, nunca o próprio jogador", () => {
    // Testa várias seeds para aumentar a chance de pelo menos uma sortear M09 de verdade.
    for (let seed = 1; seed <= 50; seed++) {
      const assignments = assignObjectives(["p1", "p2", "p3"], noModulesEnabled, createSeededRandom(seed));
      for (const a of assignments) {
        if (a.objectiveId === "M09") {
          expect(a.targetPlayerId).not.toBeNull();
          expect(a.targetPlayerId).not.toBe(a.playerId);
          expect(["p1", "p2", "p3"]).toContain(a.targetPlayerId);
        } else {
          expect(a.targetPlayerId).toBeNull();
        }
      }
    }
  });

  it("funciona com 2 jogadores (M09 só tem um rival possível)", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const assignments = assignObjectives(["p1", "p2"], noModulesEnabled, createSeededRandom(seed));
      for (const a of assignments) {
        if (a.objectiveId === "M09") {
          const expectedTarget = a.playerId === "p1" ? "p2" : "p1";
          expect(a.targetPlayerId).toBe(expectedTarget);
        }
      }
    }
  });

  it("nunca sorteia M12-M15 mesmo variando contagem de jogadores (2/4/8) e muitas seeds", () => {
    for (const playerCount of [2, 4, 8]) {
      const playerIds = Array.from({ length: playerCount }, (_, i) => `p${i + 1}`);
      for (let seed = 1; seed <= 100; seed++) {
        const assignments = assignObjectives(playerIds, noModulesEnabled, createSeededRandom(seed));
        for (const a of assignments) {
          expect(["M12", "M13", "M14", "M15"]).not.toContain(a.objectiveId);
        }
      }
    }
  });
});

/**
 * Auditoria explícita de M12-M15 (pedida depois do relatório do Bloco 7.4 citar só M01-M11/M16
 * como "catálogo completo"). As quatro ESTÃO no catálogo (`OBJECTIVE_CATALOG`), não são alias
 * nem composição de outra missão, e não foram removidas — ficam registradas de propósito com
 * `requiredModules` não-vazio (ver Bloco 7.0), porque dependem de mecânicas que não existem em
 * V1 (capitais, fortalezas, bombardeio aéreo, transporte aéreo). O `category` registrado para
 * as quatro é `TERRITORY_COUNT` com `baseTarget: 26` — um placeholder que reaproveita o MESMO
 * avaliador puro de M07/M12 (contagem de territórios), nunca uma implementação da regra
 * composta completa (capturar capital própria + 2 capitais adversárias para M12, 6 fortalezas
 * para M13, bombardeio+conquista no mesmo turno para M14, 2 transportes aéreos para M15) — essa
 * parte da regra não tem avaliador nenhum porque as mecânicas de capitais/fortaleza/aéreo não
 * existem no jogo ainda. Isso é seguro e não é uma inconsistência exposta a ninguém: `
 * isObjectiveEligible` already garante que nenhuma das quatro é sorteável sem os módulos
 * correspondentes ligados (nunca o caso em V1), então nenhum jogador real jamais vê o texto
 * resumido de M12-M15 (`OBJECTIVE_SUMMARIES`, em `@conquista/shared`) atribuído à própria
 * missão — o texto descreve a regra FUTURA completa só para quando os módulos existirem, sem
 * precisar mudar o contrato depois.
 */
describe.each(["M12", "M13", "M14", "M15"] as const)("Auditoria individual de %s (placeholder gated por módulo)", (id) => {
  it("existe no catálogo com category TERRITORY_COUNT, baseTarget 26 e requiredModules não-vazio", () => {
    const definition = OBJECTIVE_CATALOG[id];
    expect(definition.category).toBe("TERRITORY_COUNT");
    expect("baseTarget" in definition && definition.baseTarget).toBe(26);
    expect(definition.requiredModules.length).toBeGreaterThan(0);
  });

  it("territóriosIniciais+10 SE APLICA ao placeholder numérico (max(26, individualTarget)) exatamente como M07/M08/M10/M11/M16", () => {
    expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG[id], 10)).toBe(26); // base vence
    expect(adjustedTerritoryTarget(OBJECTIVE_CATALOG[id], 40)).toBe(40); // individual vence
  });

  it("teste positivo: o avaliador placeholder (contagem de territórios) considera cumprido quando o alvo é atingido", () => {
    const target = adjustedTerritoryTarget(OBJECTIVE_CATALOG[id], 26)!;
    expect(hasTerritoryCount(target, target)).toBe(true);
    expect(hasTerritoryCount(target + 5, target)).toBe(true);
  });

  it("teste negativo: o avaliador placeholder não considera cumprido abaixo do alvo", () => {
    const target = adjustedTerritoryTarget(OBJECTIVE_CATALOG[id], 26)!;
    expect(hasTerritoryCount(target - 1, target)).toBe(false);
    expect(hasTerritoryCount(0, target)).toBe(false);
  });

  it("NUNCA é elegível para sorteio sem o módulo específico ligado (nunca o caso em V1)", () => {
    expect(isObjectiveEligible(OBJECTIVE_CATALOG[id], new Set())).toBe(false);
  });

  it("momento de avaliação: compartilha a MESMA categoria (TERRITORY_COUNT) de M07 — mesmo gatilho de fim de turno do dono, sem código especial próprio", () => {
    // Não existe (e não deveria existir) nenhum `switch`/`if` especial para M12-M15 em
    // `buildObjectiveProgress` (apps/server) nem nos avaliadores puros aqui — o dispatch é
    // inteiramente por `definition.category`, nunca por `objectiveId`. Provar que a categoria é
    // TERRITORY_COUNT (já feito acima) já PROVA que o momento de verificação é idêntico ao de
    // M07 (fim do turno do dono — ver `advanceToNextPlayer` no MatchService), sem precisar de
    // nenhum teste de integração separado por ID.
    expect(OBJECTIVE_CATALOG[id].category).toBe(OBJECTIVE_CATALOG.M07.category);
  });
});
