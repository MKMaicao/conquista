# Design system — Conquista (Fase 8, "mesa de operações")

Substitui a direção do Bloco 0.3 ("central de comando contemporânea", azul-petróleo translúcido) e
consolida as revisões 1.4, 5.6, 5.7 e 5.8 num único conjunto de tokens. Fonte única:
`packages/ui/src/styles.css`. As telas em `apps/web` só compõem esses tokens.

## Direção

Sala de comando à noite: chapa de aço escura, mapa iluminado por baixo, marcações em amarelo de
sinalização. O amarelo só aparece onde há ação ou turno. Referências (`references/ui/`) usadas apenas
para hierarquia, ritmo e posicionamento; nenhum logotipo, ilustração, ícone, textura ou som de
terceiros é usado em tempo de execução.

## Tokens

| Grupo | Tokens |
|---|---|
| Superfícies | `--cq-ink` `#06080b`, `--cq-ink-soft`, `--cq-plate` `#0f1317`, `--cq-plate-raised` `#171c22`, `--cq-plate-hover`, `--cq-sea` `#0a1520`, `--cq-sea-deep`, `--cq-overlay` |
| Linhas | `--cq-steel` `#2b333c`, `--cq-steel-strong`, `--cq-hairline` |
| Texto | `--cq-bone` `#e7e4dc`, `--cq-bone-muted`, `--cq-bone-dim` |
| Sinais | `--cq-signal` `#f2b630` (ação/turno), `--cq-amber` (alerta), `--cq-brass` (detalhe), `--cq-danger` (ataque/erro), `--cq-success` (pronto/sucesso), `--cq-info` (informação/seleção aliada) |
| Jogadores | `--cq-player-{cyan,green,yellow,orange,red,purple,blue,pink}` |
| Tipografia | `--cq-font-display` (Big Shoulders), `--cq-font-ui` (Barlow Condensed), `--cq-font-body` (Barlow); escala `--cq-text-2xs` 11px → `--cq-text-hero` |
| Espaço/tamanho | `--cq-space-1..12`, `--cq-control-sm/md/lg` (34/42/52px), `--cq-chamfer` 10px, `--cq-chamfer-sm` 6px |
| Movimento | `--cq-dur-hover` 130ms, `--cq-dur-panel` 220ms, `--cq-dur-camera` 320ms, `--cq-ease` |
| Camadas | `--cq-z-map-overlay`, `--cq-z-hud`, `--cq-z-float`, `--cq-z-toast`, `--cq-z-modal`, `--cq-z-tooltip` |
| Foco | contorno de 2px em `--cq-signal` com afastamento |

Os nomes antigos (`--cq-gold`, `--cq-text`, `--cq-border`…) continuam como aliases dos tokens novos.

## Regras

- **Chanfro** (canto cortado a 45°) é a assinatura geométrica: botões primários/secundários, painéis de
  comando, modais, avatares e cartões de mapa. Raio máximo de 2px no resto. Nada de pílulas.
- Texto nunca abaixo de 11px. Rótulos 12px. Números de tropa 13–14px no mapa, 24px no seletor.
- Estado nunca depende só de cor: pronto = losango, AFK = piscando, eliminado/abandonou = ×, anfitrião = estrela.
- Sem gradientes coloridos decorativos, sem vidro fosco, sem neon. Atmosfera = malha de coordenadas
  em CSS + mapa próprio dessaturado.
- `prefers-reduced-motion` zera animações e transições.

## Componentes (`@conquista/ui`)

| Componente | Alias do briefing | Uso |
|---|---|---|
| `Button` (`variant` primary/secondary/ghost/danger, `size` sm/md/lg) | `GameButton` | toda ação |
| `Panel` | `GamePanel` | blocos com título |
| `Modal` (`size` sm/md/lg, `dismissible`) | `GameModal` | cartas, objetivo, jogadores, configurações |
| `Badge` | `GameBadge`, `StatusIndicator` | pronto, conectado, AFK, abandonou, eliminado, anfitrião |
| `PlayerSlot` | `PlayerBadge` | assentos e espectadores |
| `CompactStepper` | — | quantidade de tropas (antes `TroopStepper` no web) |
| `PhaseIndicator` | — | trilha de fases do turno |
| `ConnectionStatus` | — | conectado / reconectando / sem conexão |
| `Toast` | — | avisos não bloqueantes (substitui qualquer `alert()`) |
| `EmptyState`, `LoadingState` | — | estados vazio e carregando |
| `Tooltip` | — | dicas curtas |
| `MapCard` | — | seletor de campanha |

`GameTabs` não foi criado: nenhuma tela da V1 precisa de abas.
