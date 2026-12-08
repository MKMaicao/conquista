import type { CSSProperties, ReactNode } from "react";

export type PhaseStep = { id: string; label: string };

/**
 * Trilha de turno (Iteração 8.1): uma peça única e contínua. As fases ficam sobre um trilho; a
 * atual ganha o marco em losango cheio e a barra de progresso embaixo, concluídas ficam com ✓
 * discreto e futuras apagadas. A atual leva `aria-current="step"`. `lead` é a célula inicial
 * opcional.
 */
export function PhaseIndicator({ steps, currentIndex, lead, label = "Fases do turno" }: { steps: readonly PhaseStep[]; currentIndex: number; lead?: ReactNode; label?: string }) {
  const progress = steps.length > 0 ? Math.max(0, Math.min(1, (currentIndex + 1) / steps.length)) : 0;
  return <nav className="phase-indicator" aria-label={label} style={{ "--phase-progress": progress } as CSSProperties}>
    {lead && <div className="phase-indicator__wait">{lead}</div>}
    <ol className="phase-indicator__track">
      {steps.map((step, index) => <li key={step.id} className={index === currentIndex ? "is-current" : index < currentIndex ? "is-complete" : "is-future"} aria-current={index === currentIndex ? "step" : undefined}><i aria-hidden="true">{index < currentIndex ? "✓" : ""}</i><span>{step.label}</span></li>)}
    </ol>
  </nav>;
}
