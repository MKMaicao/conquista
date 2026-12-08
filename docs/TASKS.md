# Controle de blocos

Estrutura de fases/blocos conforme `docs/requirements/PLANO-FASEADO-CONQUISTA-LOBBY-FRONT-CODEX-BACK-CLAUDE.md`, seção 8. Marque itens apenas depois das verificações do bloco (build, lint, typecheck, testes).

## Fase 0 — Fundação e contrato

- [x] Bloco 0.1 — Repositório (Claude, 2026-09-14)
- [x] Bloco 0.2 — Contratos do lobby (Claude, 2026-09-14)
- [x] Bloco 0.3 — Design system (Codex, revisado por Claude, 2026-09-15)

## Fase 1 — Lobby visual com mocks (Codex)

- [x] Bloco 1.1 — Entrada e sala (Codex, revisado por Claude, 2026-09-15)
- [x] Bloco 1.2 — Sala de oito jogadores (Codex, revisado por Claude, 2026-09-15)
- [x] Bloco 1.3 — Seletor do mapa (Codex, revisado por Claude, 2026-09-15)

**Gate visual da Fase 1 REJEITADO pelo usuário em 2026-09-15**: aparência considerada "dashboard corporativo", direção exigida é "menu de jogo de estratégia". Não é polimento — é redirecionamento visual (Revisão Visual 1.4).

- [x] Revisão Visual 1.4 — protótipo de seletor de mapa + lobby (Codex, revisado por Claude, 2026-09-15) — build/lint/typecheck/test 100% verdes nos 10 workspaces após 2 rodadas de correção (chip de mapa selecionado; limpeza do asset de mapa para remover HUD de partida). Screenshots finais em `docs/design/reviews/fase-1-redesign/`.

**Gate visual da Fase 1 APROVADO pelo usuário em 2026-09-15** (condicionado à limpeza do asset de mapa, concluída). Fase 3 iniciada em seguida, na mesma sessão.

## Fase 2 — Backend do lobby (Claude)

- [x] Bloco 2.1 — Sessão e sala (Claude, 2026-09-14)
- [x] Bloco 2.2 — Tempo real (Socket.IO) (Claude, 2026-09-14)
- [x] Bloco 2.3 — Persistência e reconexão (Claude, 2026-09-14)

**Gate da Fase 2 alcançado** (critérios do plano faseado seção 8): testes de integração provam criação de sala, 8 jogadores, sala cheia com fallback a espectador, cor duplicada rejeitada, reconexão (inclusive após reinício completo do processo, com Postgres) e início bloqueado sem jogadores prontos.

Usuário aprovou o relatório da Fase 2 em 2026-09-15 e autorizou Claude a orquestrar o Codex pelos Blocos 0.3, 1.1, 1.2 e 1.3 (Fase 1, com mocks — sem integração real com o servidor ainda). Fase 3 (integração real) só começa depois da aprovação visual do usuário ao final do Bloco 1.3.

## Fase 3 — Integração completa do lobby

- [x] Bloco 3.1 — Integração (Codex conecta o frontend aos contratos/endpoints, revisado por Claude, 2026-09-15)
- [x] Bloco 3.2 — Teste com navegadores (Playwright, 8 contextos reais, Claude, 2026-09-15)

**Gate da Fase 3 alcançado**: frontend real conectado ao backend real (HTTP + Socket.IO), mocks removidos do fluxo de produção (mantidos só para testes/Storybook), build/lint/typecheck/test 100% verdes nos 10 workspaces (90 testes) mais `tests/e2e/lobby-real-integration.spec.ts` (8 contextos de navegador reais contra servidor+Postgres reais) passando de forma estável. Screenshots reais em `docs/design/reviews/fase-3/`. Achado registrado em `docs/DECISIONS.md` para decisão futura do usuário: reload do anfitrião atualmente transfere o cargo de host (regra já existente do Bloco 2.2, não alterada).

**Gate da Fase 3 aprovado pelo usuário em 2026-09-15**, condicionado a uma Iteração 3.3 antes da Fase 4.

## Iteração 3.3 — Tolerância de host e proteção de rate limit (Claude)

- [x] Período de tolerância de 60s antes de transferir o host, com testes de relógio falso (2026-09-15)
- [x] `DISABLE_RATE_LIMIT` recusa inicialização em produção; CORS de produção confirmado sem curinga (2026-09-15)

Build/lint/typecheck/test 100% verdes nos 10 workspaces (99 testes). Ver `docs/DECISIONS.md` para detalhes técnicos.

## Fase 4 — Partida e mapa jogável

- [x] Bloco 4.1 — Contratos da partida e validação do mapa (Claude, 2026-09-15)
- [x] Bloco 4.2 — Criação e persistência da partida (Claude, 2026-09-15)
- [x] Bloco 4.3 — Shell visual e mapa interativo (Codex, revisado por Claude, 2026-09-15)
- [x] Bloco 4.4 — Distribuição inicial (regra: Claude; interação: Codex, 2026-09-15)
- [x] Bloco 4.5 — Elementos complementares da tela de partida (Codex, revisado por Claude, 2026-09-15)

Autorizado pelo usuário a avançar automaticamente entre os blocos 4.1–4.5 enquanto build/lint/typecheck/test passarem e não houver alteração silenciosa de regras. Limites explícitos da fase: sem ataque, dados, conquista, remanejamento, troca de cartas, verificação de objetivos, bombardeio, transporte aéreo, fortalezas ou capitais.

**Gate da Fase 4 alcançado em 2026-09-15**: build/lint/typecheck/test 100% verdes nos 10 workspaces (166 testes: 86 server incluindo integração real com Postgres, 41 shared, 20 map-schema, 4 ui, 15 web) mais duas suítes Playwright reais (`tests/e2e/lobby-real-integration.spec.ts` e a nova `tests/e2e/match-real-integration.spec.ts`) contra backend+Postgres reais, sem mocks. Partida real testada com 2, 4 e 8 jogadores; mapa testado com 71 (Antártida desativada) e 74 territórios (Antártida ativada); distribuição inicial completa via UI (seleção, posicionamento, confirmação) com avanço de fase verificado; zoom/pan reais no mapa SVG; territórios pintados corretamente por dono; persistência após reinício real do processo do servidor verificada manualmente contra Postgres. Screenshots em `docs/design/reviews/fase-4/`. Corrigido um bug de ordenação não-determinística encontrado no `DrizzlePostgresMatchRepository` durante a verificação (ver `docs/DECISIONS.md`).

**Gate técnico da Fase 4 aprovado pelo usuário em 2026-09-16. Gate visual reprovado na mesma data** — revisão visual (prancha em `docs/design/reviews/fase-4/visao-geral-fase-4.png`) encontrou conexões marítimas completamente ausentes do mapa (bug real, não apenas achado visual). Motivou a Iteração 4.6.

## Iteração 4.6 — remoção da lateral, reserva individual, modal de jogadores, correção das rotas marítimas e rótulos por zoom (Codex, revisado por Claude, 2026-09-16)

- [x] Remove `<aside className="match-sidebar">` do layout (não só visualmente); mapa ocupa 100% da largura liberada.
- [x] Reserva de tropas mostra só a do próprio jogador (cabeçalho + barra inferior, singular/plural corretos); reserva de adversários não aparece em lugar nenhum.
- [x] Botão "Jogadores" no cabeçalho abre modal com cor, nome, status de conexão e distribuição pendente/confirmada — sem revelar reserva de adversários.
- [x] Mapa recalibrado (1400×680) para melhor aproveitar a área liberada; zoom, pan, seleção, marcadores e Antártida preservados.
- [x] Corrigido o bug de acentuação que zerava as 35 conexões marítimas oficiais (incluindo a ponte Brasil↔África); tratado o caso do antimeridiano (Alasca↔Extremo Oriente Russo) com dois segmentos curtos em vez de uma linha cruzando o mapa inteiro. Testes novos confirmam as 35 conexões, a classe `is-flagship` e a divisão do antimeridiano.
- [x] Rótulos de nome por território com 3 níveis de zoom (oculto/contextual/automático), histerese contra piscar, deslocamento calculado do próprio bounding box (sem alterar dados oficiais do mapa), acessível por foco de teclado independente do zoom.

Build/lint/typecheck/test 100% verdes nos 10 workspaces (166 testes) com e sem `DATABASE_URL`, mais as duas suítes Playwright reais confirmando ausência de regressão. Verificação visual manual com 15 screenshots em `docs/design/reviews/fase-4-ajuste/`.

**Resultado geral da Iteração 4.6 aprovado pelo usuário em 2026-09-16**, condicionado a polimento final antes da Fase 5. Motivou a Iteração 4.7.

## Iteração 4.7 — polimento final: marcadores compactos, nomes simplificados, sem sobreposição (Codex, revisado por Claude, 2026-09-16)

- [x] Marcador de tropa com contra-escala (`scale(1/k)`): tamanho de tela constante (raio 16px, 18px quando selecionado com destaque dourado) em vez de crescer com o zoom.
- [x] Nome e quantidade continuam em grupos separados; deslocamento do rótulo recalculado para o novo tamanho fixo do marcador.
- [x] Nomes de exibição simplificados (só na camada visual, sem tocar dados oficiais/IDs): "Brasil e Paraguai"→"Brasil", "Colômbia e Equador"→"Colômbia", "Venezuela e Guianas"→"Venezuela", "Indonésia e Timor-Leste"→"Indonésia", "Hispaniola e Antilhas"→"República Dominicana". Confirmado que Paraguai/Equador/Guianas/Timor-Leste não são territórios independentes.
- [x] Offsets de rótulo específicos e maior distância de colisão resolvem sobreposições em Cuba, Jamaica, República Dominicana, América Central, Singapura, Sumatra, Indonésia, Papua-Nova Guiné, Nova Zelândia e setores da Antártida.
- [x] Conexões marítimas (Iteração 4.6) preservadas sem alteração.

Build/lint/typecheck/test 100% verdes nos 10 workspaces (166 testes) com e sem `DATABASE_URL`, mais as 3 partidas reais (2/4/8 jogadores) da suíte Playwright confirmadas sem regressão. 5 screenshots reais em `docs/design/reviews/fase-4-ajuste-final/`.

**Gate visual final da Fase 4 aprovado oficialmente pelo usuário em 2026-09-16**, com as 5 imagens finais nomeadas: `mapa-completo-final-fase-4.png`, `zoom-maximo-marcadores-compactos.png`, `america-central-sem-sobreposicao.png`, `oceania-sem-sobreposicao.png`, `brasil-africa-nomes-corrigidos.png`. **Fase 4 encerrada.**

## Fase 5 — Turno terrestre, ataque e conquista

Iniciada em 2026-09-16, autorizada pelo usuário a avançar autonomamente por blocos (5.1 engine, 5.2 backend, 5.3 frontend via Codex, 5.4 integração/testes). Limites explícitos: sem bombardeio aéreo, cartas especiais ou fortaleza nesta fase. Claude responsável por engine/backend/persistência/integração; Codex pela interface. Parar apenas no gate final da Fase 5 ou diante de ambiguidade real de produto.

- [x] Bloco 5.1 — Motor de regras (`packages/game-engine`) (Claude, 2026-09-16): dados, resolução de batalha (empate favorece defesa), reforço base + bônus de região, adjacência e caminho (BFS) para remanejamento. 25 testes.
- [x] Bloco 5.2 — Backend autoritativo (Claude, 2026-09-16): contratos em `packages/shared`, migração aditiva em `packages/db`, `MatchService` (reforço de turno, ataque, conquista com movimentação obrigatória, remanejamento, timeout de turno com cascata de pulo AFK/ABANDONED, eliminação e vitória imediata), wiring completo na gateway Socket.IO. 111 testes no `apps/server` (era 86).
- [x] Bloco 5.3 — Interface da partida (Codex, revisado por Claude, 2026-09-16): seleção de origem/alvo em dois passos com destaque só dos válidos, painel de ataque com seletor de dados e animação simples, modal bloqueante de conquista, fase de remanejamento com destino alcançável destacado, tela de fim de jogo. 24 testes no `apps/web` (era 19). Verificado ao vivo contra o servidor real (Postgres real) via script socket.io simulando 2 jogadores por todo o fluxo — sem navegador, pois a extensão do Chrome não estava conectada neste ambiente.
- [x] Bloco 5.4 — Integração e testes com 2/4/8 jogadores reais (Claude, 2026-09-16/17): 8 suítes Playwright novas em `tests/e2e/` contra servidor real + Postgres real (combate, resiliência/eliminação/reconexão, rota marítima, escala 4/8 jogadores, AFK em tempo real, protocolo de concorrência, reinício do processo do servidor), cobrindo os 26 itens da lista de verificação do usuário. 4 bugs reais de produto e 1 bug real de concorrência no backend (lost update entre ações concorrentes na mesma partida) encontrados e corrigidos. 10 screenshots reais em `docs/design/reviews/fase-5/`. Detalhes completos em `docs/DECISIONS.md`.

**Gate da Fase 5 alcançado em 2026-09-17**: build/lint/typecheck 100% verdes nos 8 workspaces; 218 testes de unidade/integração (25 game-engine, 44 shared, 20 map-schema, 4 ui, 24 web, 101 server + 11 pulados) + 10 testes Playwright reais + reinício do servidor verificado manualmente. Sem cartas, bombardeio aéreo ou fortaleza — fora do escopo desta fase, como instruído. **Aguardando aprovação do usuário para iniciar a próxima fase.**

## Verificação pendente da Fase 5 + Iterações 5.5/5.6 (Claude + Codex, 2026-09-17)

- [x] Verificação 1.1 — os 11 testes de Postgres real deixam de aparecer como pulados: `apps/server/vitest.config.ts` carrega `DATABASE_URL` do `.env` da raiz automaticamente. 112 testes no server, zero pulados.
- [x] Verificação 1.2 — proteção real de concorrência no Postgres (não só a fila em memória): `DrizzlePostgresMatchRepository.save()` ganhou `UPDATE ... WHERE revision = expectedRevision` com checagem de linha afetada, aplicado aos 12 pontos de mutação do `MatchService`. 2 testes de integração novos provam a proteção com duas instâncias completas de `MatchService` (dois processos de servidor simulados, sem lock em memória compartilhado). 117 testes no server.
- [x] Iteração 5.5 — dados de ataque sempre automáticos (`min(3, tropas - 1)` para o atacante, `min(3, tropas)` para o defensor, igual em qualquer status de jogador): contrato (`AttackActionSchema` perde `attackerDiceCount`), backend (`MatchService.attack()` calcula os dois lados sozinho) e frontend (Codex remove o seletor, mostra "Ataque/Defesa: X dado(s)" somente leitura) — 130 testes no server, 24 no web. Detalhes completos em `docs/DECISIONS.md`.
- [x] Iteração 5.6 — polimento visual e experiência completa do turno (Codex, revisado por Claude, 2026-09-17): barra contextual, indicador de fases, resumo de reforços (uma vez por turno, via localStorage), seleção visual refinada (Escape cancela, remanejamento em ciano), foco automático de câmera no confronto, ataque duplo-clique bloqueado, dados tingidos por jogador com vencedor destacado e `prefers-reduced-motion` respeitado, feedback de baixas (pulso + transição), transição de conquista com dados/prévia no modal, `TroopStepper` reutilizável (substituiu inputs crus em 4 telas), estado "aguarde sua vez" sem modal, objetivo secreto (só casca visual), log categorizado por tipo, placeholder de cartas. 1 bug cosmético real corrigido (espaçamento no modal de conquista). 14 screenshots em `docs/design/reviews/fase-5-polimento/` + sequência do combate completo. 252 testes de unidade/integração (era 218, zero pulados) + suíte Playwright completa da Fase 5 revalidada (14 testes reais, incluindo 2 novas suítes 5.6-polish/5.6-robustez) + reinício do servidor reverificado com a interface nova. Detalhes completos em `docs/DECISIONS.md`.

**Gate da Iteração 5.6 alcançado em 2026-09-17**: build/lint/typecheck 100% verdes nos 8 workspaces; 252 testes de unidade/integração (26 game-engine, 45 shared, 20 map-schema, 4 ui, 27 web, 130 server), zero pulados; suíte Playwright completa da Fase 5 (combate, resiliência, rota marítima, protocolo, escala 4/8 jogadores, AFK em tempo real, 5.6-polish, 5.6-robustez) passando; concorrência entre processos do servidor provada contra Postgres real; reinício real do processo do servidor preservando a partida reverificado. Sem cartas, bombardeio aéreo ou fortaleza — fora do escopo, como instruído. **Aguardando aprovação do usuário para a próxima fase.**

## Iteração 5.7 — redesign do combate e limite de 4 tropas no avanço pós-conquista (Claude + Codex, 2026-09-17/22)

- [x] Regra do ruleset (Claude, backend): `POST_CONQUEST_MAX_ADVANCE = 4` (`packages/game-engine/src/conquest.ts`), aplicada só ao avanço obrigatório pós-conquista — o remanejamento comum continua sem teto de 4. 14 testes novos (6 game-engine + 8 server). 141 testes no server, 28 no game-engine.
- [x] Redesign visual do combate (Codex, revisado por Claude): dados próprios em SVG com pips tradicionais (`Die`), painel de ataque virou bottom sheet compacto, comparação por par com dado vencedor destacado e texto explícito de empate, resumo de baixas em parágrafos separados por lado, modal de conquista com nomes reais e não-dispensável (sem `X`, Escape/clique-fora bloqueados via nova prop `dismissible` no `Modal` compartilhado), `TroopStepper` sem `<input>` nativo (só `−`/`+`/`Máximo: N`/teclado), remanejamento no mesmo padrão de painel inferior. Arquivos novos: `apps/web/src/{dice,attack-panel,conquest-move}.tsx`.
- [x] Revisão do Claude — 1 bug real de integração corrigido: nenhum botão "Recuar" sobrava na tela depois de confirmar um avanço pós-conquista (fase não muda, então o `useEffect` de limpeza por troca de fase nunca disparava). Corrigido limpando `attackResult`/seleção junto com `movementIds`.
- [x] Regressão real de 4 testes de componente (`match-room.test.tsx`, dependiam do `<input>` removido) e de vários pontos da suíte Playwright (bottom sheet do painel agora sobrepõe territórios "seguros" em algumas distribuições — `clickTerritory` força clique por coordenada e acerta o painel; trocado por `selectTerritoryReliably`, imune a sobreposição) — todos corrigidos. 27 testes no web, 265 no total do monorepo, zero pulados.
- [x] Evidências reais em `docs/design/reviews/fase-5-7-combate/` (14 das 15 nomeadas + sequência de 8 imagens), com cenários difíceis de garantir (empate, atacante sem tropas) obtidos repetindo a ação real com tropas forçadas via Postgres, nunca falsificando a rolagem. `remanejamento-responsivo.png` não gerada de forma confiável (limitação de automação pré-existente com territórios pequenos/côncavos, não uma regressão de regra) — pendência real documentada em `docs/DECISIONS.md`.

**Gate da Iteração 5.7 alcançado em 2026-09-22**: build/lint/typecheck 100% verdes nos 8 workspaces; 265 testes de unidade/integração (28 game-engine, 45 shared, 20 map-schema, 4 ui, 27 web, 141 server), zero pulados; suíte Playwright completa da Fase 5 revalidada arquivo por arquivo contra servidor real + Postgres real (combate, resiliência, rota marítima, protocolo, escala 4/8, AFK, 5.6-polish, 5.6-robustez, lobby 8 jogadores, mapa 2/4/8 jogadores) — todas passando; falhas intermitentes ao rodar em paralelo isoladas e confirmadas como artefatos do ambiente (limite de taxa, contenção de recursos), não regressões. Sem cartas, bombardeio aéreo, fortaleza, ataque contínuo, mudanças em reforços ou objetivos — fora do escopo, como instruído; teto de 4 não aplicado ao remanejamento comum. Detalhes completos em `docs/DECISIONS.md`. **Aguardando aprovação do usuário para a próxima fase.**

## Iteração 5.8 — combate compacto e HUD minimalista (Claude + Codex, 2026-09-22)

- [x] Confirmação de que nenhuma regra mudou (Claude): `attackDice`/`defenseDice`, `POST_CONQUEST_MAX_ADVANCE`/`MIN` e todo o `MatchService` continuam intactos desde a 5.7 — esta iteração é só apresentação.
- [x] Log do backend passou a incluir os valores dos dados na mensagem de `ATTACK_RESOLVED` (Claude) — o HUD compacto esconde os dados por padrão, então o log vira o único registro sempre visível do resultado completo.
- [x] HUD compacto (Codex, revisado por Claude): `AttackPanel` virou três estados exclusivos — barra de confirmação (`.attack-confirm-bar`, 570×72px, canto inferior direito), indicador de dado único (`.attack-roll-indicator`, 58px, ~520ms) e card de resultado (`.attack-result-card`, 260×240px, lado direito, sem overlay) com popover "Ver dados" sob demanda (fechado por padrão, disclosure customizado acessível). `ConquestMove` virou barra fixa compacta (520px, ~126px) sem o `Modal` do Radix, ainda não-dispensável via o guard já existente de `pendingConquest`. Limites continuam vindo só de `pending.minTroops`/`maxTroops`.
- [x] Revisão do Claude — 1 bug real de acessibilidade encontrado e corrigido: o toggle do registro da partida ficava atrás dos rodapés de ação/fase em 1366×768 (`.match-log` não tinha `bottom`/`z-index` suficientes), violando o requisito da própria iteração de não impedir o acesso ao log.
- [x] Regressões reais corrigidas: 4 testes de componente atualizados pelo Codex para os novos seletores; `readAttackResult` (Playwright) reescrito para ler baixas do card compacto e dados do popover "Ver dados" (ou do log, quando a rolagem conquista e o popover não existe); pontos de clique por coordenada endurecidos para clique preciso.
- [x] Evidências reais em `docs/design/reviews/fase-5-8-combate-compacto/` (16 imagens, todas as 9 nomeadas + sequência de 7).
- [x] ~~Pendência real, fora do escopo, não corrigida~~: `match-real-integration.spec.ts` (2 jogadores) falhava de forma reproduzível na confirmação de distribuição inicial do segundo jogador. **Corrigido em 2026-10-01** (saneamento pré-fase-nova): causa raiz era um frame intermediário de render inatingível ("Próxima fase"), não bug de aplicação/contrato — corrigido no teste e generalizado para 4p/8p. Detalhes completos em `docs/DECISIONS.md`.
- [x] Correção do gate visual em 2026-10-01 (Claude): durante o avanço obrigatório (`pendingConquest`), o card de resultado do combate e o popover de dados agora somem por completo da tela — só a barra compacta "Território conquistado" fica visível (antes, o card ficava "travado" por baixo da barra, violando a regra de nunca dois painéis simultâneos). Nenhuma regra ou teto de avanço mudou. Detalhes completos em `docs/DECISIONS.md`.

**Gate da Iteração 5.8 alcançado em 2026-09-22, saneado e fechado em 2026-10-01**: build/lint/typecheck 100% verdes nos 8 workspaces; 265+ testes de unidade/integração, zero pulados; suíte Playwright revalidada arquivo por arquivo (combate, resiliência, rota marítima, protocolo, escala 4/8, AFK, 5.6-polish, 5.6-robustez, lobby 8 jogadores, evidências 5.7/5.8, reinício real do servidor, `match-real-integration` 2p/4p/8p) — todas passando, sem pendências abertas. Sem cartas, bombardeio, fortaleza, ataque contínuo, mudanças em reforços/objetivos, painel lateral permanente ou 3D — fora do escopo, como instruído; teto de 4 não aplicado ao remanejamento comum. Detalhes completos em `docs/DECISIONS.md`.

**ITERAÇÃO 5.8 APROVADA E ENCERRADA pelo usuário em 2026-10-01.** Nenhum novo ajuste deve ser feito nesta iteração.

## Fase 6 — Sistema de Cartas Clássicas (Claude + Codex, autorizada em 2026-10-01)

Escopo: só cartas normais (seção 12 do prompt mestre). Cartas aéreas, fortaleza, objetivos completos, combate, teto de avanço, lobby e mapa ficam fora. Nenhuma carta especial nova nesta fase.

- [x] **6.0 — Auditoria e consolidação das regras (Claude)**: lidos `decisoes-fechadas-pre-codigo-FINAL.md`, `prompt-mestre-plataforma-conquista-FINAL.md`, `PLANO-FASEADO...md` e `RULES.md`. As dez perguntas do usuário têm resposta única nos documentos; nenhuma contradição real encontrada. Duas decisões técnicas de continuidade registradas (nomes dos símbolos, visibilidade simétrica ao objetivo secreto). Detalhes completos em `docs/DECISIONS.md`.
- [x] **6.1 — Game engine e contratos (Claude)**: baralho de 60 cartas, `isValidCardSet`, progressão global, `mustTradeCards`, `drawCard` (packages/game-engine); `Card`/`CardSymbol`, `hand`/`cardCount`/`hasConqueredThisTurn` em `MatchPlayer`, `tradeIndex`/`cardDeck`/`cardDiscardPile` em `MatchState`, `TradeCardsActionSchema` e eventos `match:trade-cards`/`match:cards-traded`/`match:card-granted` (packages/shared). 29 + testes novos no game-engine/shared. Detalhes completos em `docs/DECISIONS.md`.
- [x] **6.2 — Backend, persistência e eventos (Claude)**: migração para `trade_index`/`card_deck`/`card_discard_pile`/`hand`/`has_conquered_this_turn`; `tradeCards`, troca obrigatória em `confirmReinforcements`, `hasConqueredThisTurn`/descarte na eliminação em `attack`, concessão de carta em `advanceToNextPlayer` (funciona igual para fim de turno voluntário e AFK); gateway reescrito para enviar uma projeção de estado POR SOCKET (`toViewerMatchState`) em vez da mesma mão para a sala inteira. 13+5+3 testes novos (unitário, projeção, integração real via socket). Detalhes completos em `docs/DECISIONS.md`.
- [x] **6.3 — Interface de cartas (Codex, revisado por Claude)**: botão "Cartas" com contagem real, modal de mão privada com seleção/troca, destaque e bloqueio de troca obrigatória, contagem pública dos adversários, notificações sem revelar símbolo. Bug real de CSS encontrado e corrigido na revisão (Modal compartilhado nunca centralizava de verdade — ver `docs/DECISIONS.md`). Detalhes completos em `docs/DECISIONS.md`.
- [x] **6.4 — Testes reais, reconexão, segurança e gate (Claude)**: `match-fase6-cards.spec.ts` (conquista real, troca via UI, privacidade entre viewers, troca obrigatória, reconexão, contagem pública 4/8 jogadores, reembaralhamento do monte); `match-fase6-server-restart-setup/-verify.spec.ts` (cartas e `tradeIndex` sobrevivem a um reinício real do servidor); idempotência e concorrência real (Postgres, duas instâncias de serviço) para `tradeCards`. Evidências reais em `docs/design/reviews/fase-6-cartas/`. Detalhes completos em `docs/DECISIONS.md`.

**Gate da Fase 6 alcançado em 2026-10-02**: build/typecheck/lint 100% limpos nos 8 workspaces; suíte completa de unidade/integração (164 testes no servidor, 32 no web, 4 no ui, mais shared/game-engine), zero falhas; `match-fase6-cards.spec.ts` (6 testes) e `match-fase6-server-restart-*.spec.ts` passando contra servidor real + Postgres real, incluindo um reinício REAL do processo do servidor; build de produção do `apps/web` verificado. Sem cartas aéreas, fortaleza, objetivos completos, nem mudanças em combate, teto de avanço pós-conquista, lobby ou mapa — fora do escopo, como instruído. Detalhes completos em `docs/DECISIONS.md`.

**FASE 6 APROVADA pelo usuário em 2026-10-02.**

## Fase 7 — Objetivos Secretos, Vitória e Encerramento (Claude + Codex, autorizada em 2026-10-02)

Escopo: distribuição/progresso/verificação de objetivos secretos, Dominação sustentada, vitória por eliminação total, encerramento formal da partida. Catálogo elegível em V1: **M01-M11 e M16 (12 modelos)** — M12-M15 (capitais/fortaleza/bombardeio/transporte) ficam no catálogo mas nunca são sorteados até esses módulos existirem (ver auditoria em `docs/DECISIONS.md`). Capitais, fortalezas, cartas aéreas, bombardeio, transporte, ataque contínuo, IA, novos mapas e revanche completa ficam fora. Nenhuma mudança em combate, cartas normais, teto de avanço de 4, reforços ou remanejamento.

- [x] **7.0 — Auditoria e catálogo normalizado (Claude)**: lidos `prompt-mestre-plataforma-conquista-FINAL.md` (seções 8/15/16/19), `decisoes-fechadas-pre-codigo-FINAL.md` e `PLANO-FASEADO...md`. Catálogo completo consolidado, tabela `territóriosIniciais+10` replicada exata, momento de verificação de cada condição confirmado, distinção AFK/ABANDONED/ELIMINATED confirmada. Um achado importante (M12-M15 inelegíveis em V1) e uma lacuna de UX preenchida como decisão técnica (política de revelação pós-jogo) — nenhuma contradição real. Detalhes completos em `docs/DECISIONS.md`.
- [x] **7.1 — Motor puro de avaliação (Claude)**: avaliadores separados por categoria (continentes, contagem territorial, mínimo de tropas, bloco conectado, eliminação de rival, Dominação sustentada, eliminação total) em `packages/game-engine`, catálogo normalizado com metadados de elegibilidade/ajuste.
- [x] **7.2 — Contratos, backend, persistência e privacidade (Claude)**: schema/migração, distribuição/avaliação de objetivos no `MatchService`, encerramento formal idempotente (vencedor único, bloqueio de novas ações, cancelamento de timeout), projeção de privacidade por viewer (reaproveitando `toViewerMatchState`), evento `match:game-over`. Detalhes completos em `docs/DECISIONS.md`.
- [x] **7.3 — Interface de objetivo, progresso e vitória (Codex, revisado por Claude)**: painel privado de objetivo com dados reais (`OBJECTIVE_SUMMARIES` + progresso), tela final de vitória dedicada (vencedor, motivo, objetivo revelado só por política, voltar ao lobby, espaço reservado para revanche). Detalhes completos em `docs/DECISIONS.md`.
- [x] **7.4 — Testes reais e gate final (Claude)**: catálogo completo (todas as 16 missões auditadas individualmente), 2/3/4/8 jogadores, 7 categorias de vitória (territorial, composta, continente, eliminação total, M09 pessoal/alternativa, Dominação sustentada), privacidade (socket/HTTP — bug real corrigido/espectador), reconexão antes/depois da vitória, reinício real do servidor, concorrência real contra Postgres, idempotência do encerramento, `ABANDONED` tratado como adversário vivo. 11 evidências visuais reais em `docs/design/reviews/fase-7-objetivos-vitoria/`. Detalhes completos em `docs/DECISIONS.md`.

**Gate da Fase 7 alcançado em 2026-10-02**: build/typecheck/lint 100% limpos nos 9 workspaces; suíte completa de unidade/integração (210 testes no servidor, 110 no game-engine, 65 no shared, 35 no web), zero falhas; 15 specs de Playwright da Fase 7 passando contra servidor real + Postgres real, incluindo um reinício REAL do processo do servidor. Sem bombardeio aéreo, fortaleza, capitais, transporte aéreo, ataque contínuo, IA, novos mapas ou revanche funcional — fora do escopo, como instruído. Detalhes completos em `docs/DECISIONS.md`.

**FASE 7 — gate técnico alcançado; aguardando aprovação do usuário.**

## Fase 8 — Redesign visual global (Claude, autorizada em 2026-11-28)

Escopo: `apps/web`, `packages/ui`, `docs/design` e testes de front/Playwright. Sem mudança de regra, contrato, servidor, motor ou banco.

- [x] **8.0 — Auditoria e capturas "antes"**: `docs/design/FASE-8-AUDITORIA.md` e `tests/e2e/fase8-redesign-evidence.spec.ts` (gera `antes/` e `depois/`).
- [x] **8.1 — Design system "mesa de operações"**: tokens, fontes, chanfro e os 14 componentes em `packages/ui`.
- [x] **8.2 — Entrada, criar/entrar e seletor de campanha**.
- [x] **8.3 — Lobby da sala de operações**: 8 assentos, espectadores, regras, conexão e motivo de bloqueio visível.
- [x] **8.4 — Tela da partida**: cabeçalho compacto, faixa de contexto, mapa dominante, barra inferior única, jogadores, registro recolhível.
- [x] **8.5 — Combate, cartas, objetivo e vitória**.
- [x] **8.6 — QA e gate visual**: suíte Playwright completa contra servidor e Postgres reais (38 specs + 3 pares de reinício com reinício real do processo), composições antes/depois e montagem.

**Gate visual da Fase 8 alcançado em 2026-11-28**: build/lint/typecheck limpos em todos os workspaces; 449 testes de unidade/integração (server 210, game-engine 110, shared 65, web 35, map-schema 20, ui 9), zero falhas; Playwright 38/38 + 6/6 dos pares de reinício.

**FASE 8 — gate visual alcançado; aguardando aprovação do usuário.**

### Adendo — estética de tabuleiro, sem cara de "vibecoder" (2026-11-28)

O adendo prevalece sobre o visual anterior. O redesign global fica suspenso até o mapa ser aprovado.

- [x] **Primeiro gate (fatia vertical do tabuleiro)**: oceano azul-marinho com profundidade discreta, territórios chapados com fronteira escura de 2px, número de tropas direto no país (sem disco), rotas marítimas pontilhadas, plaquetas de bônus regional vindas do ruleset, contornos de seleção/alvo por cima de tudo, ligação origem→alvo, moldura (cabeçalho/faixa/barra/HUD) sólida e sem gradiente. Evidências em `docs/design/reviews/fase-8-redesign-global/primeiro-gate/` (`tests/e2e/fase8-primeiro-gate-evidence.spec.ts`).
- [ ] Aplicar a estética às demais telas (lobby, seletor, entrada, cartas, objetivo, vitória) — **só depois da aprovação do primeiro gate**.

Primeiro gate aprovado como base pelo usuário (Iteração 8.1).

### Iteração 8.1 — segunda passada de direção de arte (sala da partida) (2026-11-28)

- [x] Tokens compartilhados de placa/aba/divisor/tipografia (`--cq-board-plate-*`, `--cq-cut-shape`, `--cq-type-*`) em `packages/ui`.
- [x] Cabeçalho como barra única de comando (turno + fase, jogador com losango de cor, cronômetro numérico, Cartas/Jogadores/Objetivo/Configurações com ícones próprios e divisores, conexão).
- [x] Instrução contextual como placa curta no canto do mapa (a faixa de largura total saiu).
- [x] Oceano cartográfico: esfera, grade de 15°, equador e paralelos notáveis; hachura diagonal removida.
- [x] Fronteiras internas 1.5px + costa mais forte; cores de jogador harmonizadas só na sala da partida.
- [x] Estados: origem com contorno duplo na cor do jogador, destino válido com realce interno pulsante, alvo vermelho controlado; sem contorno branco.
- [x] Marcadores unificados: número direto; ficha recortada só na origem e no alvo.
- [x] Bônus de continente como legenda impressa (traço de cor + nome + valor, sem caixa).
- [x] Trilha de turno contínua (substitui o stepper).
- [x] Peça de ataque recortada com seta própria e ATACAR encaixado; resultado com veredito, baixas com acento de cor, Recuar secundário e "Ver dados" como link.
- [x] Registro como aba presa à base do mapa.
- [x] Evidências em `docs/design/reviews/fase-8-redesign-global/iteracao-8-1/` (`tests/e2e/fase8-iteracao-8-1-evidence.spec.ts`).
- [ ] Levar o sistema às demais telas (lobby, seletor, entrada, cartas, objetivo, vitória): **só depois da aprovação do gate 8.1**.

**GATE VISUAL DA ITERAÇÃO 8.1 aprovado pelo usuário.**

### Iteração 8.2 — interação de combate (doca de combate) (2026-11-28)

Mapa congelado (oceano, cores, fronteiras, marcadores, rótulos, rotas, zoom e geometria intocados). Só frontend; sem mudança de regra ou contrato.

- [x] Seleção: dica com nome real ("Escolha um território inimigo vizinho de África Central."); ao escolher o alvo, a dica some e só a doca mostra a ordem curta (origem → alvo · Atacar).
- [x] Barra inferior não repete origem/destino/fase nem um segundo "Recuar" enquanto a doca está na tela.
- [x] Ataque: um clique = uma rodada; único indicador é um dado pequeno dentro do próprio botão enquanto o servidor não responde; a espera artificial de 520 ms após a resposta foi removida.
- [x] Baixas com nomes do mapa ("África Central −2 · Angola −1"); dados individuais em "Ver dados", fechado por padrão.
- [x] "Atacar novamente" é o mesmo botão, no mesmo lugar e tamanho de "Atacar", e repete o mesmo ataque com um clique; "Recuar" ao lado. Sem tropas para continuar, não há novo ataque.
- [x] Avanço obrigatório na mesma doca: "Angola conquistada. Quantas tropas avançam?", seletor com mínimo/máximo do servidor, "Ficam em …", "Confirmar avanço" na ponta do botão principal; sem resultado anterior nem Recuar.
- [x] Testes: unitário novo da repetição com um clique; `readAttackResult` lê `data-side`; loops e2e que recompunham o cenário passaram a limpar a seleção com Escape (`clearAttackSelection`).
- [x] Evidências em `docs/design/reviews/fase-8-redesign-global/iteracao-8-2-combate/` (`tests/e2e/fase8-iteracao-8-2-combate-evidence.spec.ts`), 1366×768 e 1920×1080.
- [ ] Reforço, remanejamento, cartas e demais menus: **só depois da aprovação da sequência de combate**.

**GATE DA ITERAÇÃO 8.2 (combate) alcançado.**

### Iteração 8.3 — o momento do ataque no tabuleiro (2026-12-07)

Mapa congelado (territórios, oceano, cores, fronteiras e marcadores). Só frontend; sem mudança de regra, contrato ou backend.

- [x] Referência vista de verdade (quadros extraídos dos vídeos indicados, sem áudio) e separada do que é proposta (`docs/DECISIONS.md`).
- [x] Hallmark em modo `audit` no painel de ataque e controles ao redor; achados aplicados só onde cabiam (largura `100vw`, rótulo em maiúsculas espaçadas nos dados, cores dos efeitos como tokens). Nenhum tema da Hallmark aplicado.
- [x] Impacto no alvo quando o servidor confirma a rodada: clarão localizado, onda, faíscas e fumaça que se desfaz (`combat-fx.tsx`), em duas camadas para o número continuar legível.
- [x] Baixas como selos junto aos contadores que perderam tropas; na faixa, as baixas ficam ao lado dos nomes da mesma ordem "origem → alvo".
- [x] Dado pequeno à direita da faixa; detalhes só sob pedido.
- [x] "Atacar novamente" no lugar de "Atacar", aceito durante a fumaça (verificado em e2e); "Recuar" ao lado.
- [x] Conquista: alvo muda de cor, anel na cor do novo dono, a mesma faixa pergunta "Quantas tropas vão avançar?"; o resultado anterior nunca reaparece (nem por um quadro, nem depois do avanço).
- [x] Efeitos só do evento ao vivo: recarregar/reconectar não repete nada. Movimento reduzido: sem clarão, faíscas nem fumaça; selos parados.
- [x] Gravação 1366×768 (`confronto-1366x768.mp4`) e conferência 1920×1080 em `docs/design/reviews/fase-8-redesign-global/iteracao-8-3-ataque/` (`tests/e2e/fase8-iteracao-8-3-ataque-evidence.spec.ts`).
- [ ] Reforço, remanejamento e cartas: **só depois da aprovação desta sequência**.
- [ ] Mapa expandido e cartas especiais: planejados, fora desta entrega.

**GATE DA ITERAÇÃO 8.3 (momento do ataque) alcançado; aguardando aprovação do usuário.**

## Backlog (fora do escopo das fases atuais)

- **Entrar como espectador pela interface**: hoje só existe pela API (`asSpectator`); o 9º jogador vê "sala cheia". Precisa de decisão de produto (Fase 8).
- **Desistência de partida (`ABANDONED`)**: o status existe no contrato (`MatchPlayerConnectionStatus`) e o avaliador de vitória já trata corretamente um jogador `ABANDONED` como adversário vivo enquanto possuir território (testado na Fase 7, Bloco 7.4 — ver `docs/DECISIONS.md`), mas não existe nenhuma ação de produto ("Desistir da partida") que efetivamente leve um jogador a esse status. Fica para uma fase futura de estabilidade/UX.
