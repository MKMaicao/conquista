import { clsx } from "clsx";
import { Badge, type Status } from "./badge.js";

export type PlayerColor = "cyan" | "green" | "yellow" | "orange" | "red" | "purple" | "blue" | "pink";
export type PlayerSlotProps = { nickname?: string; avatarUrl?: string; avatarFallback?: string; colorId?: PlayerColor; status?: Status; role?: string; empty?: boolean; className?: string };
export function PlayerSlot({ nickname = "Vaga disponível", avatarUrl, avatarFallback = "—", colorId, status = "disconnected", role, empty, className }: PlayerSlotProps) {
  return <article className={clsx("cq-player", empty && "cq-player--empty", className)} style={{ "--player-color": colorId ? `var(--cq-player-${colorId})` : "var(--cq-bone-dim)" } as React.CSSProperties}>
    <div className="cq-player__avatar">{avatarUrl ? <img src={avatarUrl} alt="" /> : <span aria-hidden="true">{avatarFallback}</span>}</div>
    <div className="cq-player__identity"><div className="cq-player__name">{nickname}</div>{role && <span className="cq-player__role">{role}</span>}<Badge status={status} /></div>
  </article>;
}

export { PlayerSlot as PlayerBadge };
