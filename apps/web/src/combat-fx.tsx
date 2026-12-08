"use client";

import type { AttackResolvedBroadcast } from "@conquista/shared";

/**
 * Iteração 8.3 — o momento do ataque acontece NO TABULEIRO, não num painel.
 *
 * Coreografia (só dispara com o evento ao vivo `match:attack-resolved`; um estado restaurado por
 * reconexão nunca repete o efeito):
 *   0 ms     clarão curto no contador do alvo + onda vermelha
 *   40 ms    faíscas saem em leque e se apagam (≈ 480 ms)
 *   120 ms   fumaça sobe e se desfaz (≈ 1,2 s) — puramente decorativa, não bloqueia nada
 *   160 ms   selos de baixa ("−2") saltam junto aos contadores que perderam tropas e ficam
 *   260 ms   conquista: anel na cor do novo dono abre a partir do alvo
 * Tudo é `pointer-events: none`; o botão "Atacar novamente" vale assim que o servidor responde.
 * Medidas em pixels de tela: o grupo é escalado por 1/k, como os contadores, então o efeito tem o
 * mesmo tamanho em qualquer zoom. Movimento reduzido: sem clarão, faíscas nem fumaça; os selos
 * de baixa aparecem parados.
 */

export type CombatImpact = { key: number; result: AttackResolvedBroadcast };
type Point = [number, number];

const SPARKS = 14;

/**
 * Duas camadas: `under` (fumaça, onda e clarão) fica ABAIXO dos contadores, para o número do alvo
 * continuar legível no meio do clarão; `over` (faíscas, anel de conquista e selos de baixa) fica
 * acima deles.
 */
export function CombatFx({ layer, impact, result, resultKey, pointOf, scale, conquerorColor }: { layer: "under" | "over"; impact: CombatImpact | null; result: AttackResolvedBroadcast | null; resultKey: number; pointOf: (id: string) => Point | null; scale: number; conquerorColor: string | undefined }) {
  const target = impact ? pointOf(impact.result.targetTerritoryId) : null;
  const badges = result ? ([
    [result.originTerritoryId, result.attackerLosses, "attacker"],
    [result.targetTerritoryId, result.defenderLosses, "defender"],
  ] as const).filter(([, losses]) => losses > 0) : [];
  const style = { "--conqueror": conquerorColor ?? "var(--cq-signal)" } as React.CSSProperties;
  const at = (point: Point) => `translate(${point[0]} ${point[1]}) scale(${scale})`;
  if (layer === "under") return <g className="combat-fx combat-fx--under" aria-hidden="true" pointerEvents="none">
    {impact && target && <g key={impact.key} className="combat-fx__impact" transform={at(target)} style={style}>
      {[0, 1, 2, 3, 4, 5].map((index) => { const [x, y] = smokeOffset(impact.key, index); return <circle key={`s${index}`} className="combat-fx__smoke" cx={x} cy={y} r={13 + (index % 3) * 4} style={{ "--rise": `${-16 - index * 4}px`, "--drift": `${(jitter(impact.key, index + 71) - .5) * 14}px`, animationDelay: `${110 + index * 40}ms` } as React.CSSProperties} />; })}
      <circle className="combat-fx__wave" r="18" />
      <circle className="combat-fx__glow" r="30" />
      <circle className="combat-fx__flash" r="22" />
    </g>}
  </g>;
  return <g className="combat-fx combat-fx--over" aria-hidden="true" pointerEvents="none">
    {impact && target && <g key={impact.key} className={`combat-fx__burst${impact.result.conquered ? " is-conquest" : ""}`} transform={at(target)} style={style}>
      {Array.from({ length: SPARKS }, (_, index) => { const angle = (index / SPARKS) * Math.PI * 2 + jitter(impact.key, index) * .45; const distance = 40 + jitter(impact.key, index + 7) * 30; const length = 7 + jitter(impact.key, index + 17) * 6; return <line key={`k${index}`} className="combat-fx__spark" x1={Math.cos(angle) * 12} y1={Math.sin(angle) * 12} x2={Math.cos(angle) * (12 + length)} y2={Math.sin(angle) * (12 + length)} style={{ "--dx": `${Math.cos(angle) * distance}px`, "--dy": `${Math.sin(angle) * distance}px`, animationDelay: `${30 + (index % 5) * 16}ms` } as React.CSSProperties} />; })}
      {impact.result.conquered && <circle className="combat-fx__claim" r="20" />}
    </g>}
    {badges.map(([id, losses, side]) => { const point = pointOf(id); if (!point) return null; const text = `−${losses}`; const width = 14 + text.length * 9; return <g key={`${resultKey}-${side}`} className="combat-fx__loss" data-loss-badge={side} data-territory={id} transform={at(point)}>
      <g className="combat-fx__loss-pop"><path d={badgePath(width)} transform="translate(21 -16)" /><text x={21 + width / 2} y={-6} textAnchor="middle" dy=".36em">{text}</text></g>
    </g>; })}
  </g>;
}

/** Selo com o canto inferior esquerdo recortado apontando para o contador. */
function badgePath(width: number) { const h = 20; return `M4 0H${width}V${h}H7L0 ${h + 6}L2 ${h - 2}V4Z`; }

function jitter(seed: number, index: number) { const value = Math.sin(seed * .001 + index * 12.9898) * 43758.5453; return value - Math.floor(value); }
function smokeOffset(seed: number, index: number): Point { const angle = jitter(seed, index + 31) * Math.PI * 2; const radius = 4 + jitter(seed, index + 53) * 9; return [Math.cos(angle) * radius, Math.sin(angle) * radius]; }
