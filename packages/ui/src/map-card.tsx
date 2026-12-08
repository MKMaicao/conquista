import { clsx } from "clsx";

export type MapCardProps = {
  name: string;
  description?: string;
  meta: string;
  selected?: boolean;
  disabled?: boolean;
  badge?: string;
  artVariant?: "continents" | "citadel" | "archipelago";
  onSelect?: () => void;
};

export function MapCard({ name, description, meta, selected = false, disabled = false, badge, artVariant = "continents", onSelect }: MapCardProps) {
  return <button type="button" className={clsx("cq-map-card", selected && "cq-map-card--selected")} aria-pressed={selected} disabled={disabled} onClick={onSelect}>
    <span className={`cq-map-card__art cq-map-card__art--${artVariant}`} aria-hidden="true"><span /><span /><span /><i /></span>
    <span className="cq-map-card__content">{badge && <span className="cq-map-card__badge">{disabled && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3 7.5h10v7H3z" /></svg>}{badge}</span>}<strong>{name}</strong>{description && <span>{description}</span>}<span className="cq-map-card__meta"><small>{meta}</small></span></span>
    <span className="cq-map-card__action">{disabled ? "Em breve" : selected ? "Selecionado" : "Escolher este mapa"}</span>
  </button>;
}
