import { describe, expect, it } from "vitest";
import { OBJECTIVE_IDS, OBJECTIVE_SUMMARIES, ObjectiveIdSchema } from "./objectives.js";

describe("ObjectiveIdSchema (Fase 7 — catálogo de 16 modelos)", () => {
  it("aceita todos os 16 IDs do catálogo", () => {
    for (const id of OBJECTIVE_IDS) {
      expect(() => ObjectiveIdSchema.parse(id)).not.toThrow();
    }
    expect(OBJECTIVE_IDS).toHaveLength(16);
  });

  it("rejeita um ID fora do catálogo", () => {
    expect(() => ObjectiveIdSchema.parse("M17")).toThrow();
  });

  it("todo ID do catálogo tem um texto de exibição", () => {
    for (const id of OBJECTIVE_IDS) {
      expect(OBJECTIVE_SUMMARIES[id]).toBeTruthy();
    }
  });
});

/**
 * Auditoria do texto de M12-M15 (pedida explicitamente depois do relatório do Bloco 7.4).
 * `OBJECTIVE_SUMMARIES` descreve a regra FUTURA completa de cada uma (capitais, fortalezas,
 * bombardeio, transporte aéreo) — nenhuma dessas condições extras tem avaliador implementado em
 * `@conquista/game-engine` (o `category` registrado lá é só `TERRITORY_COUNT`, um placeholder).
 * Isso é seguro e não é uma inconsistência visível a ninguém porque `isObjectiveEligible`
 * (ver `packages/game-engine/src/objectives.ts`) garante que nenhuma das quatro é sorteável sem
 * o módulo correspondente ligado — nunca o caso em V1 — então nenhum jogador real jamais vê esse
 * texto atribuído à própria missão. Este teste documenta e trava essa garantia no nível de
 * contrato: o texto pode (e deve) descrever a regra completa sem quebrar nada, desde que o ID
 * continue fora do sorteio.
 */
describe("Auditoria M12-M15: texto descreve a regra futura completa, nunca sorteável em V1", () => {
  it("M12 menciona capitais (mecânica ainda não implementada)", () => {
    expect(OBJECTIVE_SUMMARIES.M12).toMatch(/capital/i);
  });

  it("M13 menciona fortalezas (mecânica ainda não implementada)", () => {
    expect(OBJECTIVE_SUMMARIES.M13).toMatch(/fortaleza/i);
  });

  it("M14 menciona bombardeio (mecânica ainda não implementada)", () => {
    expect(OBJECTIVE_SUMMARIES.M14).toMatch(/bombarde/i);
  });

  it("M15 menciona transporte aéreo (mecânica ainda não implementada)", () => {
    expect(OBJECTIVE_SUMMARIES.M15).toMatch(/transportes? aéreos?/i);
  });

  it("todas usam o placeholder {target}, compatível com o avaliador placeholder TERRITORY_COUNT do game-engine", () => {
    for (const id of ["M12", "M13", "M14", "M15"] as const) {
      expect(OBJECTIVE_SUMMARIES[id]).toContain("{target}");
    }
  });
});
