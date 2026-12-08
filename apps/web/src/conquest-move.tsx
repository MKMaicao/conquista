"use client";

import type { MatchState } from "@conquista/shared";
import { useEffect, useRef, useState } from "react";
import { TroopStepper } from "./troop-stepper";

/**
 * Avanço pós-conquista (Iteração 8.2): ocupa a MESMA doca de combate do ataque, com
 * "Confirmar avanço" no lugar do botão principal. Mínimo e máximo vêm do servidor
 * (`pendingConquest`, máximo 4 e sempre deixando 1 na origem). Nada do resultado anterior nem
 * "Recuar" aparece junto — é a única ação possível até ser confirmada.
 */
export function ConquestMove({ pending, origin, match, getTerritoryName, sending, onConfirm }: { pending: NonNullable<MatchState["pendingConquest"]>; origin: MatchState["territories"][number] | undefined; match: MatchState; getTerritoryName: (id?: string) => string; sending: boolean; onConfirm: (troopCount: number) => void }) {
  const [troopCount, setTroopCount] = useState(pending.minTroops);
  const rootRef = useRef<HTMLElement>(null);
  useEffect(() => setTroopCount(pending.minTroops), [pending]);
  // Etapa obrigatória: o foco vai para o seletor (setas ajustam, Enter confirma).
  useEffect(() => { rootRef.current?.querySelector<HTMLElement>(".troop-stepper")?.focus({ preventScroll: true }); }, [pending.conqueredTerritoryId]);
  const remaining = Math.max(1, (origin?.troopCount ?? pending.maxTroops + 1) - troopCount);
  const owner = match.players.find((player) => player.playerId === origin?.ownerId);
  const conqueredName = getTerritoryName(pending.conqueredTerritoryId);
  const originName = getTerritoryName(pending.originTerritoryId);
  return <aside ref={rootRef} className="combat-dock conquest-move" role="dialog" aria-modal="false" aria-labelledby="conquest-move-title conquest-move-context" aria-describedby="conquest-move-status" style={{ "--attacker-color": owner ? `var(--cq-player-${owner.colorId})` : "var(--cq-signal)" } as React.CSSProperties}>
    <div className="combat-dock__body conquest-move__summary">
      <strong id="conquest-move-title"><i aria-hidden="true" />Quantas tropas vão avançar?</strong>
      <p id="conquest-move-status" aria-live="polite"><span id="conquest-move-context">{conqueredName} conquistada.</span> Ficam em {originName}: <b>{remaining}</b></p>
    </div>
    <div className="combat-dock__actions">
      <TroopStepper value={troopCount} min={pending.minTroops} max={pending.maxTroops} onChange={setTroopCount} onConfirm={() => onConfirm(troopCount)} confirmLabel={sending ? "Confirmando…" : "Confirmar avanço"} inputLabel="Tropas para avançar" disabled={sending} />
    </div>
  </aside>;
}
