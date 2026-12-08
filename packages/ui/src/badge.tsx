import { clsx } from "clsx";

export type Status = "ready" | "connected" | "disconnected" | "afk" | "abandoned" | "eliminated" | "host" | "neutral";
const labels: Record<Status, string> = { ready: "Pronto", connected: "Conectado", disconnected: "Desconectado", afk: "Ausente", abandoned: "Abandonou", eliminated: "Eliminado", host: "Anfitrião", neutral: "—" };

/** Selo de estado: sempre forma + texto, nunca só cor (pronto = losango, AFK = piscando, eliminado = ×). */
export function Badge({ status, children, className }: { status: Status; children?: React.ReactNode; className?: string }) {
  return <span className={clsx("cq-badge", `cq-badge--${status}`, className)}><span className="cq-badge__dot" aria-hidden="true" />{children ?? labels[status]}</span>;
}

export { Badge as GameBadge, Badge as StatusIndicator };
