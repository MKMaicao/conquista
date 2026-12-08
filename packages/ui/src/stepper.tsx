"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { Button } from "./button.js";

export type CompactStepperProps = {
  value: number; min: number; max: number; onChange: (value: number) => void; onConfirm: () => void;
  confirmLabel: string; inputLabel: string; disabled?: boolean;
};

/**
 * Seletor numérico compacto (antigo `TroopStepper` da Iteração 5.7). Só exibe e limita o valor ao
 * intervalo recebido — `min`/`max` vêm sempre do estado do servidor, nunca são calculados aqui.
 * Teclado: setas ±1, Home/End mínimo/máximo, Enter confirma.
 */
export function CompactStepper({ value, min, max, onChange, onConfirm, confirmLabel, inputLabel, disabled = false }: CompactStepperProps) {
  const repeatRef = useRef<number | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const stop = () => { if (repeatRef.current !== null) window.clearInterval(repeatRef.current); repeatRef.current = null; };
  useEffect(() => stop, []);
  const clamp = (next: number) => onChange(Math.min(max, Math.max(min, next)));
  const start = (delta: number) => {
    if (disabled) return;
    valueRef.current = Math.min(max, Math.max(min, value + delta)); onChange(valueRef.current); stop();
    repeatRef.current = window.setInterval(() => { valueRef.current = Math.min(max, Math.max(min, valueRef.current + delta)); onChange(valueRef.current); }, 150);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.key === "ArrowUp" || event.key === "ArrowRight") { event.preventDefault(); clamp(value + 1); }
    if (event.key === "ArrowDown" || event.key === "ArrowLeft") { event.preventDefault(); clamp(value - 1); }
    if (event.key === "Home") { event.preventDefault(); clamp(min); }
    if (event.key === "End") { event.preventDefault(); clamp(max); }
    if (event.key === "Enter") { event.preventDefault(); onConfirm(); }
  };
  return <div className="troop-stepper" role="group" aria-label={inputLabel} tabIndex={disabled ? -1 : 0} onKeyDown={onKeyDown}>
    <button type="button" aria-label="Diminuir tropas" disabled={disabled || value <= min} onPointerDown={() => start(-1)} onPointerUp={stop} onPointerLeave={stop}>−</button>
    <div className="troop-stepper__value"><span>{inputLabel}</span><output aria-live="polite" aria-label={`${value} ${value === 1 ? "tropa" : "tropas"}`}>{value}</output><small>{value === 1 ? "tropa" : "tropas"}</small></div>
    <button type="button" aria-label="Aumentar tropas" disabled={disabled || value >= max} onPointerDown={() => start(1)} onPointerUp={stop} onPointerLeave={stop}>+</button>
    <button type="button" className="troop-stepper__max" disabled={disabled || value >= max} onClick={() => clamp(max)}>Máximo: {max}</button>
    <Button onClick={onConfirm} disabled={disabled}>{confirmLabel}</Button>
  </div>;
}
