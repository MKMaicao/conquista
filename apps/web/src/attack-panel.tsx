"use client";

import type { AttackResolvedBroadcast, MatchState } from "@conquista/shared";
import { Button } from "@conquista/ui";
import { useEffect, useRef, useState } from "react";
import { Die } from "./dice";

type AttackPanelProps = {
  selected: MatchState["territories"][number] | undefined; target: MatchState["territories"][number] | undefined; match: MatchState;
  getTerritoryName: (id?: string) => string; onAttack: () => void; result: AttackResolvedBroadcast | null;
  pending: boolean; onAgain: () => void; onRetreat: () => void;
};

/**
 * Doca de combate (Iteração 8.2): UMA peça fixa embaixo do mapa que troca de conteúdo no lugar —
 * ordem ("África Central → Angola · Atacar"), rolagem (dado pequeno dentro do próprio botão, só
 * enquanto a resposta do servidor não chega), baixas ("África Central −2 · Angola −1") com
 * "Atacar novamente" exatamente onde estava "Atacar" e "Recuar" ao lado. O botão principal é
 * sempre o mesmo nó do DOM (mesma posição na árvore), então foco de teclado e posição do mouse
 * continuam valendo para repetir o ataque. O avanço pós-conquista ocupa a mesma doca
 * (`ConquestMove`).
 */
export function AttackPanel({ selected, target, match, getTerritoryName, onAttack, result, pending, onAgain, onRetreat }: AttackPanelProps) {
  if ((!selected || !target) && !result) return null;
  const originId = result?.originTerritoryId ?? selected?.territoryId;
  const targetId = result?.targetTerritoryId ?? target?.territoryId;
  const ownerOf = (id?: string) => match.players.find((player) => player.playerId === match.territories.find((t) => t.territoryId === id)?.ownerId);
  const attacker = ownerOf(originId);
  const targetOwner = ownerOf(targetId);
  // Numa conquista o alvo já pertence ao atacante; aí a cor do defensor fica neutra.
  const defender = targetOwner && targetOwner.playerId !== attacker?.playerId ? targetOwner : undefined;
  const style = { "--attacker-color": attacker ? `var(--cq-player-${attacker.colorId})` : "var(--cq-signal)", "--defender-color": defender ? `var(--cq-player-${defender.colorId})` : "var(--cq-bone-dim)" } as React.CSSProperties;
  const canContinue = Boolean(selected && selected.troopCount > 1 && !result?.conquered);
  const originName = getTerritoryName(originId);
  const targetName = getTerritoryName(targetId);
  const isResult = Boolean(result && !pending);
  // Com movimento reduzido, nenhum dado girando: o botão só diz "Atacando…" até a resposta.
  const reducedMotion = typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

  const arrow = <svg className="combat-dock__arrow" viewBox="0 0 44 16" role="img" aria-label="ataca"><path d="M1 8h30" /><path d="M8 3.5 12.5 8 8 12.5M15 3.5 19.5 8 15 12.5" /><path d="M29 2.5 41 8 29 13.5z" /></svg>;
  let body: React.ReactNode;
  let secondary: React.ReactNode = null;
  let primary: React.ReactNode = null;
  if (isResult && result) {
    // Iteração 8.3: a faixa NÃO vira outro painel. Continua sendo a mesma ordem
    // "África Central → Angola"; as baixas entram ao lado de cada nome (e também saltam junto aos
    // contadores no mapa). O dado fica pequeno à direita e só abre os detalhes se pedido.
    body = <>
      <p className="combat-dock__route is-result">
        <span className="is-origin attack-result-card__loss" data-side="attacker" aria-label={`${originName} (atacante): −${result.attackerLosses}`}><i aria-hidden="true" />{originName}<small aria-hidden="true">{selected?.troopCount ?? 0}</small><strong className={result.attackerLosses ? undefined : "is-zero"} aria-hidden="true">−{result.attackerLosses}</strong></span>
        {arrow}
        <span className="is-target attack-result-card__loss" data-side="defender" aria-label={`${targetName} (defensor): −${result.defenderLosses}`}><i aria-hidden="true" />{targetName}<small aria-hidden="true">{target?.troopCount ?? 0}</small><strong className={result.defenderLosses ? undefined : "is-zero"} aria-hidden="true">−{result.defenderLosses}</strong></span>
      </p>
      {!result.conquered && <DiceDisclosure result={result} attackerName={originName} defenderName={targetName} attackerColorId={attacker?.colorId} defenderColorId={defender?.colorId} />}
    </>;
    if (!result.conquered && canContinue) {
      secondary = <Button variant="ghost" className="combat-dock__secondary" onClick={onRetreat}>Recuar</Button>;
      primary = <Button className="combat-dock__primary" onClick={onAgain}>Atacar novamente</Button>;
    } else if (!result.conquered) {
      secondary = <p className="combat-dock__note">Sem tropas suficientes para continuar.</p>;
      primary = <Button className="combat-dock__primary" onClick={onRetreat}>Recuar</Button>;
    }
  } else {
    body = <>
      <p className="combat-dock__route">
        <span className="is-origin"><i aria-hidden="true" />{originName}<small aria-label={troopLabel(selected?.troopCount ?? 0)}>{selected?.troopCount ?? 0}</small></span>
        {arrow}
        <span className="is-target"><i aria-hidden="true" />{targetName}<small aria-label={troopLabel(target?.troopCount ?? 0)}>{target?.troopCount ?? 0}</small></span>
      </p>
      {pending && <span className="attack-pending-status visually-hidden" role="status" aria-label="Processando resultado do ataque">Processando resultado do ataque</span>}
    </>;
    secondary = <Button variant="ghost" className="combat-dock__secondary" onClick={onRetreat} disabled={pending}>Recuar</Button>;
    primary = <Button className={`combat-dock__primary${pending ? " is-pending" : ""}`} aria-disabled={pending || undefined} onClick={() => { if (!pending) onAttack(); }}>
      {pending ? <>{!reducedMotion && <span className="combat-dock__die attack-roll-indicator" aria-hidden="true"><Die value={5} side="attacker" colorId={attacker?.colorId} state="rolling" /></span>}Atacando…</> : "Atacar"}
    </Button>;
  }
  return <aside className={`combat-dock ${isResult ? "attack-result-card" : "attack-confirm-bar"}`} aria-label={isResult ? "Resultado do ataque" : "Confirmar ataque"} aria-live={isResult ? "polite" : undefined} style={style}>
    <div className="combat-dock__body">{body}</div>
    <div className={`combat-dock__actions${isResult ? " attack-result-card__actions" : ""}`}>{secondary}{primary}</div>
  </aside>;
}

function DiceDisclosure({ result, attackerName, defenderName, attackerColorId, defenderColorId }: { result: AttackResolvedBroadcast; attackerName: string; defenderName: string; attackerColorId?: string | undefined; defenderColorId?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const attackerDice = [...result.attackerDice].sort((a, b) => b - a);
  const defenderDice = [...result.defenderDice].sort((a, b) => b - a);
  const pairCount = Math.min(attackerDice.length, defenderDice.length);
  useEffect(() => setOpen(false), [result]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof MouseEvent && rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  return <div className="dice-disclosure" ref={rootRef}>
    <button type="button" aria-label={`${open ? "Ocultar" : "Ver"} dados do ataque`} aria-expanded={open} aria-controls="attack-dice-details" onClick={() => setOpen((current) => !current)} title="Ver dados"><Die value={attackerDice[0] ?? 1} side="attacker" colorId={attackerColorId} state="idle" /></button>
    {open && <section id="attack-dice-details" className="dice-popover" role="dialog" aria-label="Detalhes dos dados">
      <div className="dice-popover__sides"><DiceColumn name={attackerName} dice={attackerDice} other={defenderDice} side="attacker" colorId={attackerColorId} /><DiceColumn name={defenderName} dice={defenderDice} other={attackerDice} side="defender" colorId={defenderColorId} /></div>
      <div className="dice-popover__comparisons" aria-label="Comparações dos dados">{Array.from({ length: pairCount }, (_, index) => { const attackValue = attackerDice[index]!; const defenseValue = defenderDice[index]!; const tie = attackValue === defenseValue; return <p key={index}><span>{attackValue} × {defenseValue}</span>{tie ? "Empate — defensor vence" : attackValue > defenseValue ? "Atacante vence" : "Defensor vence"}</p>; })}</div>
    </section>}
  </div>;
}

function DiceColumn({ name, dice, other, side, colorId }: { name: string; dice: number[]; other: number[]; side: "attacker" | "defender"; colorId?: string | undefined }) {
  return <div><strong>{name}</strong><div>{dice.map((value, index) => { const paired = other[index] !== undefined; const won = side === "attacker" ? value > (other[index] ?? 7) : value >= (other[index] ?? 7); return <Die key={`${side}-${index}`} value={value} side={side} colorId={colorId} state={paired ? won ? "winner" : "loser" : "idle"} />; })}</div></div>;
}

function troopLabel(count: number) { return `${count} ${count === 1 ? "tropa" : "tropas"}`; }
