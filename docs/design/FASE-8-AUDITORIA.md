# Fase 8 — Bloco 8.0: auditoria visual e plano do redesign

Capturas "antes" (servidor real + Postgres real + Playwright real) em
`docs/design/reviews/fase-8-redesign-global/antes/`, geradas por
`tests/e2e/fase8-redesign-evidence.spec.ts` com `FASE8_SHOT_SET=antes`. O mesmo roteiro gera o
conjunto "depois", garantindo comparação de telas idênticas.

## Inventário de telas

| Tela | Arquivo | Estado |
|---|---|---|
| Identificação | `entry-flow.tsx` (`IdentityScreen`) | Visual azul-petróleo do Bloco 0.3, cartão SaaS arredondado |
| Criar/entrar | `entry-flow.tsx` (`RoomActionScreen`) | Mesmo visual 0.3; marca sobrepõe o título em 1366×768 |
| Seletor de mapa | `entry-flow.tsx` (`MapSelection`) + `ui/map-card.tsx` | Revisão 1.4; "Confirmar mapa" cortado em 1366×768; mapas futuros com arte rudimentar |
| Lobby | `lobby-room.tsx` | Revisão 1.4; motivo do bloqueio de "Jogar agora" só em tooltip |
| Partida | `match-room.tsx` | Cabeçalho de 88px + barra contextual + duas barras no rodapé (~250px de cromo); sem cronômetro; sem estado de conexão |
| Combate compacto | `attack-panel.tsx`, `dice.tsx` | Iteração 5.8 — preservar estrutura e comportamento |
| Conquista | `conquest-move.tsx` | Iteração 5.8 — preservar |
| Cartas | `cards-panel.tsx` | Sem valor da próxima troca; modal alto e vazio |
| Objetivo | `match-room.tsx` (`ObjectiveDetails`) | Funcional, aparência genérica |
| Jogadores | `match-room.tsx` (`MatchPlayerRow`) | Sem contagem de territórios nem estado "eliminado" |
| Vitória | `match-room.tsx` (`GameOverScreen`) | Sem duração nem resumo da partida |

## Problemas encontrados

1. **Duas identidades convivendo**: entrada/sala ainda no tema azul-petróleo translúcido do Bloco 0.3; seletor, lobby e partida no tema preto da Revisão 1.4. Tokens `--cq-*` do 0.3 sobrescritos por cores literais (`rgba(8,8,9,.82)`, `#111214`, `rgba(5,6,7,.94)`…) espalhadas em ~60 regras.
2. **CSS em camadas**: `apps/web/app/styles.css` acumula blocos "Revisão 1.4", "Iteração 5.6", "5.7", "5.8" que redefinem as mesmas classes (`.match-shell` tem 4 definições de `grid-template-rows`; `.troop-stepper` 3; `.territory-command` 3).
3. **Texto minúsculo**: 18 regras com `font-size` de 7–9px (rótulos do log, barra de ação, stepper, comando de território).
4. **Partida**: o mapa perde ~1/3 da altura em 1366×768 para cromo; o comando de território no reforço vira uma coluna alta sobre o mapa; o log sobrepõe o mapa.
5. **Seletor**: botão de confirmação parcialmente fora da viewport em 1366×768.
6. **Faltam na interface** (dados já existem no contrato, sem mudança de backend): cronômetro (`turnDeadline`), territórios por jogador, eliminado, valor da próxima troca (`tradeIndex`), duração da partida (log + `victoryAt`), estado de conexão do socket.
7. **Lacuna de produto (fora do escopo visual)**: não há caminho na interface para entrar como espectador — só pela API (`asSpectator`). Registrado em `docs/DECISIONS.md`.

## Plano de design

### Conceito: "mesa de operações"
Uma sala de comando à noite: chapa de aço escura, mapa iluminado por baixo, marcações em amarelo
de sinalização militar. O amarelo só aparece onde há ação ou turno; todo o resto é grafite.

### Cor
| Token | Valor | Papel |
|---|---|---|
| `--cq-ink` | `#06080b` | fundo |
| `--cq-plate` | `#0f1317` | painéis |
| `--cq-plate-raised` | `#171c22` | painel elevado, botões secundários |
| `--cq-steel` | `#2b333c` | bordas |
| `--cq-sea` | `#0a1520` | oceano do mapa (azul muito escuro) |
| `--cq-bone` | `#e7e4dc` | texto (branco acinzentado quente) |
| `--cq-signal` | `#f2b630` | ação principal, turno atual (amarelo militar) |
| `--cq-amber` | `#d9861c` | alerta, troca obrigatória |
| `--cq-brass` | `#a9873f` | detalhes, divisores dourados |
| vermelho/verde/ciano | `#e5484d` / `#3fbf6f` / `#38b6d9` | ataque/erro, pronto/sucesso, informação/seleção aliada |

### Tipografia
- **Big Shoulders** (títulos em caixa alta, números de destaque): condensada, de inspiração
  industrial/estêncil — dá o tom militar sem recorrer a ilustração.
- **Barlow Condensed** (botões, rótulos, números de tropa, cronômetro) e **Barlow** (texto corrido):
  mesma família, larguras diferentes — legível em 1366×768.
- Piso de 11px para qualquer texto; rótulos de 12px; números de tropa 13–14px.

### Geometria (o elemento memorável)
O **chanfro**: botões primários, painéis de comando e a barra de fases usam um canto cortado a 45°
(`clip-path`), como placas de identificação de equipamento. Todo o resto é reto, com bordas de 1px.
Nada de pílulas, nada de cantos arredondados acima de 2px, nada de vidro fosco.

### Layout da partida
```
┌ TURNO 3  ATAQUE ─ ● Jogador Um  02:41 ─────── [CARTAS 3] [JOGADORES] [OBJETIVO] [⚙] ┐ 52px
│ ▌ Selecione um território seu com pelo menos 2 tropas.                  ● Conectado │ 34px
│                                                                                     │
│                         MAPA (ocupa todo o resto)                                   │
│ [Registro ▾]                                              [painel de comando]       │
├ ✓ REFORÇO ─ ● ATAQUE ─ 3 REMANEJAMENTO ─ 4 ENCERRAR ─── 12 tropas livres ─ [CTA] ───┤ 56px
```
Cromo total: ~142px (antes ~250px). Uma única barra inferior funde a barra de ações e o indicador de fases.

### Revisão do plano contra o briefing
- *Primeira versão*: manter Barlow Condensed como único display. **Revisado**: é a escolha padrão de
  qualquer interface "gamer"; trocamos os títulos para Big Shoulders, mantendo Barlow
  Condensed só onde a legibilidade numérica importa.
- *Primeira versão*: eyebrow dourado em caixa alta acima de todo título. **Revisado**: é um tique de
  template; eyebrows ficam só onde carregam informação real (turno, código, contagem).
- *Primeira versão*: fundo com gradiente radial azul. **Revisado**: o briefing pede "não usar
  gradientes coloridos"; a atmosfera vem de uma malha de coordenadas em CSS e do mapa próprio
  (`/backgrounds/conquista-mapa-mundial.png`) dessaturado.

## Ganchos preservados
Os testes dependem de nomes acessíveis (botões, títulos, grupos) e de classes (`.attack-result-card`,
`.conquest-move`, `.turn-action-bar`, `.troop-stepper`, `.victory-card`, `.dice-popover`,
`.match-notice`, `.attack-confirm-bar`, `.territory-command`, `.room-code-card strong`,
`.attack-roll-indicator`, `.reinforcement-summary`, `.match-log`, `.phase-indicator .is-current span`,
`.objective-details li.is-met`, `.victory-objective`, `.battle-die`, `#room-error`). Todos são mantidos.
