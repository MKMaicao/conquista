import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CardsPanel, isValidCardSet } from "./cards-panel";

const cards = [
  { id: "inf-1", symbol: "INFANTRY" as const },
  { id: "inf-2", symbol: "INFANTRY" as const },
  { id: "inf-3", symbol: "INFANTRY" as const },
  { id: "cav-1", symbol: "CAVALRY" as const },
  { id: "art-1", symbol: "ARTILLERY" as const },
];

describe("CardsPanel", () => {
  it("reconhece somente três símbolos iguais ou um de cada", () => {
    expect(isValidCardSet(cards.slice(0, 3))).toBe(true);
    expect(isValidCardSet([cards[0]!, cards[3]!, cards[4]!])).toBe(true);
    expect(isValidCardSet([cards[0]!, cards[1]!, cards[3]!])).toBe(false);
  });

  it("exibe a mão, limita a seleção e sinaliza um conjunto inválido", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const { rerender } = render(<CardsPanel cards={cards} selectedIds={[]} canTrade mandatory={false} pending={false} onToggle={onToggle} onTrade={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: /^Infantaria/ })).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Cavalaria" }));
    expect(onToggle).toHaveBeenCalledWith("cav-1");
    rerender(<CardsPanel cards={cards} selectedIds={["inf-1", "inf-2", "cav-1"]} canTrade mandatory={false} pending={false} onToggle={onToggle} onTrade={vi.fn()} />);
    expect(screen.getByText("Conjunto inválido. Escolha três iguais ou uma de cada símbolo.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Trocar cartas" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Artilharia" })).toBeDisabled();
  });
});
