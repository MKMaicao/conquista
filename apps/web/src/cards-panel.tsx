"use client";

import type { Card, CardSymbol } from "@conquista/shared";
import { Button } from "@conquista/ui";

const labels: Record<CardSymbol, string> = { INFANTRY: "Infantaria", CAVALRY: "Cavalaria", ARTILLERY: "Artilharia" };
const marks: Record<CardSymbol, string> = { INFANTRY: "I", CAVALRY: "C", ARTILLERY: "A" };

/** Emblemas geométricos próprios do Conquista: divisa (infantaria), divisa dupla em avanço (cavalaria) e mira (artilharia). */
function CardEmblem({ symbol }: { symbol: CardSymbol }) {
  if (symbol === "INFANTRY") return <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M12 40 32 22l20 18" /><path d="M12 50 32 32l20 18" opacity=".45" /></svg>;
  if (symbol === "CAVALRY") return <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 14 32 32 14 50" /><path d="M30 14 48 32 30 50" /></svg>;
  return <svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="16" /><circle cx="32" cy="32" r="4" fill="currentColor" /><path d="M32 8v12M32 44v12M8 32h12M44 32h12" /></svg>;
}

export function isValidCardSet(cards: Card[]) {
  if (cards.length !== 3) return false;
  const symbols = new Set(cards.map((card) => card.symbol));
  return symbols.size === 1 || symbols.size === 3;
}

export function CardsPanel({ cards, selectedIds, canTrade, mandatory, pending, nextTradeValue, onToggle, onTrade }: { cards: Card[]; selectedIds: string[]; canTrade: boolean; mandatory: boolean; pending: boolean; nextTradeValue?: number; onToggle: (cardId: string) => void; onTrade: () => void }) {
  const validSet = isValidCardSet(cards.filter((card) => selectedIds.includes(card.id)));
  const message = selectedIds.length === 0 ? "Selecione três cartas: três iguais ou uma de cada símbolo." : selectedIds.length < 3 ? `${selectedIds.length} de 3 cartas selecionadas.` : validSet ? "Conjunto válido. A troca será confirmada pelo servidor." : "Conjunto inválido. Escolha três iguais ou uma de cada símbolo.";
  return <section className="cards-panel" aria-label="Sua mão de cartas">
    {mandatory && <div className="cards-panel__mandatory" role="alert"><strong>Troca obrigatória</strong><span>Você tem 5 ou mais cartas. Troque um conjunto antes de confirmar os reforços.</span></div>}
    <dl className="cards-panel__summary">
      <div><dt>Na mão</dt><dd>{cards.length} {cards.length === 1 ? "carta" : "cartas"}</dd></div>
      {nextTradeValue !== undefined && <div className="is-highlight"><dt>Próxima troca</dt><dd>+{nextTradeValue} {nextTradeValue === 1 ? "tropa" : "tropas"}</dd></div>}
      <div><dt>Conjunto válido</dt><dd>3 iguais ou 1 de cada</dd></div>
    </dl>
    {cards.length ? <div className="card-hand">{cards.map((card) => { const selected = selectedIds.includes(card.id); return <button key={card.id} type="button" className={`command-card command-card--${card.symbol.toLowerCase()}${selected ? " is-selected" : ""}`} aria-pressed={selected} aria-label={`${labels[card.symbol]}${selected ? ", selecionada" : ""}`} disabled={(!selected && selectedIds.length >= 3) || pending} onClick={() => onToggle(card.id)}><span className="command-card__mark" aria-hidden="true">{marks[card.symbol]}</span><span className="command-card__emblem"><CardEmblem symbol={card.symbol} /></span><strong>{labels[card.symbol]}</strong><small>Carta normal</small>{selected && <span className="command-card__check" aria-hidden="true">✓</span>}</button>; })}</div>
      : <div className="cards-panel__empty"><span aria-hidden="true"><svg viewBox="0 0 40 52"><path d="M3 3h26l8 8v38H3z" /></svg></span><strong>Nenhuma carta</strong><p>Conquiste ao menos um território no turno para receber uma carta ao final.</p></div>}
    <footer className="cards-panel__footer"><div><p className={selectedIds.length === 3 && !validSet ? "is-invalid" : undefined} aria-live="polite">{message}</p>{!canTrade && cards.length > 0 && <small>Trocas ficam disponíveis durante a sua fase de reforço.</small>}</div><Button disabled={!canTrade || !validSet || pending} onClick={onTrade}>{pending ? "Trocando…" : "Trocar cartas"}</Button></footer>
  </section>;
}
