import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Badge } from "./badge.js";
import { ConnectionStatus, EmptyState, LoadingState, Toast } from "./feedback.js";
import { PhaseIndicator } from "./phase-indicator.js";
import { CompactStepper } from "./stepper.js";
import { Button } from "./button.js";
import { Modal } from "./modal.js";
import { PlayerSlot } from "./player-slot.js";
import { Tooltip } from "./tooltip.js";

describe("design system", () => {
  it("aciona o botão principal pelo teclado", async () => { const onClick = vi.fn(); const user = userEvent.setup(); render(<Button onClick={onClick}>Jogar agora</Button>); await user.tab(); await user.keyboard("{Enter}"); expect(onClick).toHaveBeenCalledOnce(); });
  it("expõe status e jogador com texto acessível", () => { render(<><Badge status="ready" /><PlayerSlot nickname="Comandante Silva" status="connected" /></>); expect(screen.getByText("Pronto")).toBeVisible(); expect(screen.getByText("Comandante Silva")).toBeVisible(); });
  it("fecha o modal por Escape e devolve a intenção ao controlador", async () => { const onOpenChange = vi.fn(); const user = userEvent.setup(); render(<Modal open onOpenChange={onOpenChange} title="Briefing"><p>Ordem recebida</p></Modal>); const dialog = await screen.findByRole("dialog", { name: "Briefing" }); expect(dialog).toHaveAttribute("data-state", "open"); expect(dialog).toHaveTextContent("Ordem recebida"); await user.keyboard("{Escape}"); expect(onOpenChange).toHaveBeenCalledWith(false); });
  it("mostra tooltip após foco", async () => { render(<Tooltip content="Informação tática"><button>Ajuda</button></Tooltip>); const trigger = screen.getByRole("button", { name: "Ajuda" }); act(() => trigger.focus()); expect(trigger).toHaveFocus(); expect(await screen.findByRole("tooltip")).toHaveTextContent("Informação tática"); });
  it("estados nunca dependem só de cor", () => { render(<><Badge status="afk" /><Badge status="eliminated" /><ConnectionStatus state="reconnecting" /></>); expect(screen.getByText("Ausente")).toBeVisible(); expect(screen.getByText("Eliminado")).toBeVisible(); expect(screen.getByRole("status")).toHaveTextContent("Reconectando"); });
  it("toast fecha pelo botão acessível", async () => { const onDismiss = vi.fn(); const user = userEvent.setup(); render(<Toast onDismiss={onDismiss}>Ação recusada</Toast>); await user.click(screen.getByRole("button", { name: "Fechar aviso" })); expect(onDismiss).toHaveBeenCalledOnce(); });
  it("estados vazio e carregando têm texto", () => { render(<><EmptyState title="Nenhuma carta">Conquiste um território.</EmptyState><LoadingState label="Carregando campo de batalha" /></>); expect(screen.getByText("Nenhuma carta")).toBeVisible(); expect(screen.getByRole("status")).toHaveTextContent("Carregando campo de batalha"); });
  it("indicador de fases marca a etapa atual", () => { render(<PhaseIndicator steps={[{ id: "a", label: "Reforço" }, { id: "b", label: "Ataque" }]} currentIndex={1} />); expect(screen.getByText("Ataque").closest("[aria-current]")).toHaveAttribute("aria-current", "step"); expect(screen.getByText("✓")).toBeInTheDocument(); });
  it("stepper compacto respeita os limites recebidos pelo teclado", async () => { const onChange = vi.fn(); const user = userEvent.setup(); render(<CompactStepper value={2} min={1} max={4} onChange={onChange} onConfirm={() => undefined} confirmLabel="Confirmar" inputLabel="Tropas" />); screen.getByRole("group", { name: "Tropas" }).focus(); await user.keyboard("{End}"); expect(onChange).toHaveBeenLastCalledWith(4); await user.keyboard("{Home}"); expect(onChange).toHaveBeenLastCalledWith(1); });
});
