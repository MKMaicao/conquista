"use client";

type DieValue = 1 | 2 | 3 | 4 | 5 | 6;
const PIP_LAYOUTS: Record<DieValue, Array<[number, number]>> = {
  1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 25], [72, 25], [28, 50], [72, 50], [28, 75], [72, 75]],
};

export function Die({ value, side, colorId, state = "idle" }: { value: number; side: "attacker" | "defender"; colorId?: string | undefined; state?: "idle" | "rolling" | "winner" | "loser" }) {
  const safeValue = Math.min(6, Math.max(1, Math.round(value))) as DieValue;
  return <span className={`battle-die is-${state}`} style={{ "--die-color": colorId ? `var(--cq-player-${colorId})` : side === "attacker" ? "var(--cq-gold)" : "var(--cq-danger)" } as React.CSSProperties} role="img" aria-label={`Dado do ${side === "attacker" ? "atacante" : "defensor"}: ${safeValue}`}>
    <svg viewBox="0 0 100 100" aria-hidden="true">{PIP_LAYOUTS[safeValue].map(([cx, cy], index) => <circle key={index} cx={cx} cy={cy} r="8" />)}</svg>
  </span>;
}
