import { clsx } from "clsx";
import type { ReactNode } from "react";

export type ConnectionState = "connected" | "reconnecting" | "offline";
const connectionLabels: Record<ConnectionState, string> = { connected: "Conectado", reconnecting: "Reconectando…", offline: "Sem conexão" };

/** Estado da conexão em tempo real: barras + texto (não depende só de cor). */
export function ConnectionStatus({ state, className }: { state: ConnectionState; className?: string }) {
  return <span className={clsx("cq-connection", `cq-connection--${state}`, className)} role="status" aria-live="polite"><span className="cq-connection__bars" aria-hidden="true"><i /><i /><i /></span>{connectionLabels[state]}</span>;
}

export type ToastTone = "info" | "success" | "warning" | "danger";
/** Aviso curto e não bloqueante. Nunca usa `alert()` do navegador. */
export function Toast({ tone = "info", children, onDismiss, dismissLabel = "Fechar aviso", className, role = "status" }: { tone?: ToastTone; children: ReactNode; onDismiss?: () => void; dismissLabel?: string; className?: string; role?: "status" | "alert" }) {
  return <div className={clsx("cq-toast", `cq-toast--${tone}`, className)} role={role}><span>{children}</span>{onDismiss && <button type="button" aria-label={dismissLabel} onClick={onDismiss}>×</button>}</div>;
}

export function EmptyState({ icon = "—", title, children, className }: { icon?: ReactNode; title: string; children?: ReactNode; className?: string }) {
  return <div className={clsx("cq-empty", className)}><span className="cq-empty__icon" aria-hidden="true">{icon}</span><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function LoadingState({ label, className, role = "status" }: { label: string; className?: string; role?: "status" | "alert" }) {
  return <div className={clsx("cq-loading", className)} role={role}><span>{label}</span><span className="cq-loading__bar" aria-hidden="true" /></div>;
}
