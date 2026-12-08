import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

export type PanelProps = HTMLAttributes<HTMLElement> & { title?: string; eyebrow?: string; elevated?: boolean; children: ReactNode };
export function Panel({ title, eyebrow, elevated, className, children, ...props }: PanelProps) {
  return <section className={clsx("cq-panel", elevated && "cq-panel--elevated", className)} {...props}>{(title || eyebrow) && <header className="cq-panel__header">{eyebrow && <span>{eyebrow}</span>}{title && <h2>{title}</h2>}</header>}<div className="cq-panel__content">{children}</div></section>;
}

export { Panel as GamePanel };
