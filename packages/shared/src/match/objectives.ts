import { z } from "zod";

/**
 * Catálogo oficial de 16 modelos (seção 15 do prompt mestre). Mantido em sincronia manual com
 * `packages/game-engine/src/objectives.ts` (que não depende deste pacote, mesma separação já
 * usada para os símbolos de carta da Fase 6) — este arquivo só expõe o CONTRATO (IDs válidos e
 * texto de exibição), nunca a lógica de avaliação (continentes, limiares, bloco conectado),
 * que é autoridade exclusiva do servidor.
 */
export const OBJECTIVE_IDS = [
  "M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08",
  "M09", "M10", "M11", "M12", "M13", "M14", "M15", "M16",
] as const;
export const ObjectiveIdSchema = z.enum(OBJECTIVE_IDS);
export type ObjectiveId = z.infer<typeof ObjectiveIdSchema>;

/** Texto resumido de exibição — mesma redação da tabela do documento. M12-M15 nunca são
 * sorteados em V1 (dependem de módulos não implementados), mas o texto já existe aqui para
 * quando esses módulos chegarem, sem mudança de contrato. */
export const OBJECTIVE_SUMMARIES: Readonly<Record<ObjectiveId, string>> = Object.freeze({
  M01: "Controlar Ásia e América do Sul.",
  M02: "Controlar Ásia e África.",
  M03: "Controlar América do Norte e África.",
  M04: "Controlar América do Norte, Oceania e {extra} territórios fora delas.",
  M05: "Controlar Europa, América do Sul e um terceiro continente à sua escolha.",
  M06: "Controlar Europa, Oceania e um terceiro continente à sua escolha.",
  M07: "Controlar {target} territórios.",
  M08: "Controlar {target} territórios com ao menos 2 tropas em cada.",
  M09: "Eliminar pessoalmente o rival indicado.",
  M10: "Controlar {target} territórios e ao menos 3 em cada continente básico.",
  M11: "Controlar um bloco conectado de {target} territórios, incluindo 4 em cada um de 3 continentes.",
  M12: "Controlar a própria capital, 2 capitais adversárias e {target} territórios.",
  M13: "Controlar {target} territórios e 6 fortalezas em 3 continentes, cada uma com 5 tropas.",
  M14: "Bombardear e depois conquistar o mesmo alvo por terra no mesmo turno, mantendo-o, e totalizar {target} territórios.",
  M15: "Realizar 2 transportes aéreos intercontinentais de 8 tropas para destinos diferentes e manter os destinos e {target} territórios.",
  M16: "Controlar {target} territórios, incluindo 8 em cada um de 3 continentes.",
});

/** Um sub-requisito avaliado pelo servidor (ex.: "Territórios controlados: 18/26", "Ásia:
 * controlada"). Estrutura genérica — o cliente nunca precisa entender a REGRA por trás de cada
 * categoria, só renderizar uma lista de `current`/`target`/`met` (seção 16: "não confiar no
 * frontend para avaliar vitória"). */
export const ObjectiveRequirementSchema = z.object({
  label: z.string().min(1),
  current: z.number().int().nonnegative(),
  target: z.number().int().nonnegative(),
  met: z.boolean(),
});
export type ObjectiveRequirement = z.infer<typeof ObjectiveRequirementSchema>;

/**
 * Objetivo privado de um jogador (seção 15). Sempre completo na cópia autoritativa do
 * servidor; redigido para `null` para qualquer jogador que não seja o próprio dono antes de
 * qualquer envio pela rede — EXCETO o objetivo do VENCEDOR quando a vitória foi por objetivo
 * secreto cumprido, revelado a todos nesse caso específico como o próprio motivo da vitória
 * (ver `apps/server/src/match/match-view.ts` e docs/DECISIONS.md, Fase 7 Bloco 7.0).
 * `individualTarget` já nasce congelado (território iniciais + 10, nunca recalculado depois).
 */
export const MatchObjectiveSchema = z.object({
  objectiveId: ObjectiveIdSchema,
  /** Território do rival indicado, só para M09; `null` para qualquer outro modelo. */
  targetPlayerId: z.string().min(1).nullable(),
  /** Meta ajustada pela regra territóriosIniciais+10, já congelada; `null` para modelos sem
   * meta numérica própria (M01-M06, que só exigem continentes). */
  individualTarget: z.number().int().positive().nullable(),
  completed: z.boolean(),
  requirements: z.array(ObjectiveRequirementSchema),
});
export type MatchObjective = z.infer<typeof MatchObjectiveSchema>;
