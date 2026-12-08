import type { Meta, StoryObj } from "@storybook/react";
import { Badge } from "./badge.js";
import { Button } from "./button.js";
import { Modal } from "./modal.js";
import { MapCard } from "./map-card.js";
import { Panel } from "./panel.js";
import { PlayerSlot } from "./player-slot.js";
import { Tooltip } from "./tooltip.js";

const meta = { title: "Conquista/Fundação", component: Panel, tags: ["autodocs"] } satisfies Meta<typeof Panel>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Componentes: Story = { args: { children: null }, render: () => <Panel eyebrow="SALA · 7XQ9K2" title="Esquadrão Alfa"><div style={{ display: "grid", gap: 14 }}><PlayerSlot nickname="Comandante Silva" role="Anfitrião" status="ready" colorId="cyan" avatarFallback="01" /><PlayerSlot nickname="Almirante Costa" status="disconnected" colorId="green" avatarFallback="03" /><div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Badge status="ready" /><Badge status="connected" /><Badge status="disconnected" /><Badge status="afk" /></div><div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Button>Jogar agora</Button><Button variant="secondary">Configurar</Button><Tooltip content="Informação tática"><Button variant="ghost">Ajuda</Button></Tooltip></div></div></Panel> };
export const Dialogo: Story = { args: { children: null }, render: () => <Modal open onOpenChange={() => undefined} title="Briefing da missão" description="Informação restrita"><p>Coordene sua equipe e confirme a leitura da ordem.</p><Button>Entendido</Button></Modal> };
export const CartaoDeMapa: Story = { args: { children: null }, render: () => <div style={{ maxWidth: 330 }}><MapCard name="Clássico" description="Conquista territorial em escala global." meta="2–8 jogadores · 71 territórios" badge="Disponível" selected /></div> };
