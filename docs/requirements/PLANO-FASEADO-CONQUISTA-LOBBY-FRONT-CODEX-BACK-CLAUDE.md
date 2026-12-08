# CONQUISTA — PLANO FASEADO DE DESENVOLVIMENTO

Versão de reestruturação · Lobby primeiro · Frontend Codex · Backend Claude

Este documento deve ser enviado ao Claude junto com:

- `prompt-mestre-plataforma-conquista-FINAL.md`;
- `decisoes-fechadas-pre-codigo-FINAL.md`;
- pacote `conquista-classico-arquivos.zip`;
- os nove prints de referência visual enviados pelo usuário.

Quando este plano alterar apenas a ordem do desenvolvimento, ele prevalece sobre a ordem antiga do prompt mestre. As regras do jogo continuam sendo as definidas nos documentos finais.

## 1. Decisão principal

O desenvolvimento será feito em **fases e blocos pequenos**, com validação ao final de cada bloco. O próximo bloco só começa depois que o atual estiver executando, testado e visualmente aprovado.

O primeiro produto a ser construído não é o combate. É o fluxo completo de **entrada, criação da sala, convite e lobby para até oito jogadores**.

Responsabilidades principais:

- **Codex lidera o frontend:** identidade visual, componentes, responsividade, lobby, mapa, painéis, modais, animações, cartas, dados e testes de navegador.
- **Claude lidera o backend:** arquitetura do servidor, banco, salas, convites, sessões, Socket.IO, motor das regras, segurança, persistência, testes de integração e documentação técnica.
- Claude define e versiona os contratos compartilhados antes da integração.
- Codex desenvolve inicialmente contra mocks que obedecem exatamente a esses contratos.
- Nenhum agente altera silenciosamente a área pertencente ao outro.

## 2. Fluxo inicial do usuário

```text
Entrar como convidado
        ↓
Tela inicial
        ↓
Criar sala ou entrar por código/link
        ↓
Lobby da sala
        ↓
Convidar pessoas
        ↓
Escolher mapa e regras
        ↓
Até 8 jogadores escolhem assento/cor e ficam prontos
        ↓
O anfitrião inicia
        ↓
Preparação da partida
        ↓
Mapa e fases do jogo
```

## 3. Lobby obrigatório

### 3.1 Criação e entrada

Na V1, não exigir criação de conta. O jogador entra com:

- apelido;
- avatar padrão ou uma seleção de avatares próprios do projeto;
- token de sessão salvo em cookie seguro para reconexão.

Ao criar uma sala, gerar:

- ID interno não previsível;
- código curto de seis caracteres, removendo caracteres visualmente confusos;
- link de convite copiável;
- botão **COPIAR CONVITE**;
- botão **COMPARTILHAR**, utilizando a API nativa do navegador quando disponível;
- opção pública ou privada;
- anfitrião claramente identificado.

Na V1, “chamar amigos” significa compartilhar código ou link. Lista de amigos, notificações internas e convites por conta ficam para uma fase futura.

### 3.2 Sala para oito pessoas

- Exibir exatamente oito espaços de jogador.
- Layout desktop recomendado: grade 4 × 2 ou 2 × 4, escolhendo automaticamente a melhor disposição conforme a largura.
- Cada assento mostra avatar, apelido, cor, conexão, status de pronto e indicador de anfitrião.
- Cada jogador pode escolher uma cor ainda disponível.
- Cores iniciais: ciano, verde, amarelo, laranja, vermelho, roxo, azul e rosa.
- O anfitrião pode fechar/reabrir assentos antes da partida.
- Jogador pode alternar entre participante e espectador antes do início, se houver vaga.
- Espectadores aparecem em uma coluna separada e não contam no limite de oito jogadores.
- A partida exige no mínimo dois participantes.
- Botão **JOGAR AGORA** fica disponível apenas ao anfitrião quando todos os participantes estiverem prontos.
- Depois que a partida começa, o assento fica reservado ao mesmo token de sessão para reconexão.

### 3.3 Escolha do tabuleiro

Dentro do lobby, o anfitrião abre o seletor visual de mapas inspirado no primeiro print:

- cards grandes verticais;
- arte temática própria;
- nome do mapa em tipografia condensada e inclinada;
- botão amarelo na base;
- mapa selecionado com brilho/borda;
- mapas futuros aparecem como **EM BREVE**, sem ação.

Primeiro mapa disponível: **CLÁSSICO**.

Não usar fotografias, marcas, logos ou artes da referência. Reproduzir a linguagem visual, não os arquivos proprietários.

### 3.4 Configurações visíveis no lobby

O anfitrião escolhe:

- mapa Clássico;
- Antártida ligada/desligada;
- Objetivos Secretos ou Dominação;
- capitais;
- fortalezas;
- bombardeio aéreo;
- transporte aéreo;
- duração do turno;
- sala pública/privada;
- assentos abertos/fechados.

Todos veem as regras escolhidas em tempo real, mas apenas o anfitrião pode alterá-las.

## 4. Direção visual

Os prints são referência obrigatória de composição e sensação. A interface deve parecer um jogo de estratégia militar moderno, não um painel administrativo comum.

### Elementos visuais

- fundo azul-marinho quase preto;
- texturas discretas de linhas topográficas e mapas;
- painéis grafite/preto com transparência e bordas finas;
- botão principal amarelo/dourado;
- títulos brancos em fonte condensada;
- nome do jogador na cor dele;
- molduras e brilhos com a cor do assento;
- bastante contraste;
- sombras fortes e profundidade;
- modais centrais escurecendo o mapa ao fundo;
- instrução da fase em faixa grande no topo;
- barra de ações centralizada na parte inferior;
- log recolhível no canto inferior esquerdo;
- configurações no canto superior direito;
- transições curtas, firmes e sem aparência infantil.

### Tokens iniciais

```css
--bg-deep: #020611;
--bg-map: #06102c;
--surface: #17191d;
--surface-raised: #24272d;
--border: #656a73;
--text: #f5f7fa;
--text-muted: #a5adb8;
--gold: #ffc21c;
--gold-hover: #ffd45a;
--cyan: #11bdd5;
--danger: #e31f3f;
--success: #43c447;
```

Tipografia:

- **Barlow Condensed** em títulos, números, botões e nomes de fases;
- **Inter** em textos explicativos e formulários;
- ambas devem ser hospedadas ou carregadas respeitando suas licenças.

### Regras para o frontend

- Desktop 16:9 é a prioridade inicial.
- O layout precisa funcionar a partir de 1366 × 768 sem cortar ações essenciais.
- Responsividade para tablet entra depois da aprovação do desktop.
- Celular entra na fase de qualidade, não no primeiro bloco.
- Não usar aparência padrão de biblioteca pronta.
- Primitivos acessíveis podem ser usados, mas todo acabamento visual deve ser próprio.
- Cada bloco visual precisa de screenshots comparativos antes da aprovação.

## 5. Stack técnica escolhida

### Base compartilhada

- Monorepo com **pnpm workspaces + Turborepo**.
- **TypeScript strict** em todo o projeto.
- **Zod** para contratos e validação em runtime.
- Git com alterações pequenas e commits por bloco.
- Node.js em versão LTS fixada no projeto.

### Frontend — responsabilidade do Codex

- **Next.js + React + TypeScript**;
- **Tailwind CSS** para layout, espaçamento e tokens;
- CSS próprio para mapas, texturas, brilhos, recortes e componentes especiais;
- **Motion** para entrada de painéis, mudança de fase e microinterações;
- **Radix UI Primitives** somente como base acessível de modais, menus e tooltips, totalmente reestilizados;
- **Zustand** para estado temporário da interface;
- **TanStack Query** para requisições HTTP e cache;
- **Socket.IO Client** para lobby e partida em tempo real;
- **SVG + D3** para renderização, zoom e interação do mapa;
- **React Three Fiber + Drei** para dados 3D, carregados apenas durante as batalhas;
- **Storybook** para construir e aprovar componentes isolados;
- **Playwright** para testes de fluxo no navegador;
- ícones próprios em SVG e Lucide apenas para ícones genéricos.

Evitar uma biblioteca visual fechada como tema principal. Ela deixaria o projeto com aparência genérica e dificultaria reproduzir o estilo dos prints.

### Backend — responsabilidade do Claude

- **Node.js + TypeScript**;
- **Fastify** para HTTP;
- **Socket.IO** para salas e atualizações em tempo real;
- **PostgreSQL** como banco principal;
- **Drizzle ORM** e migrações versionadas;
- **Zod** consumindo os mesmos contratos do frontend;
- **Pino** para logs estruturados;
- cookies HTTP-only assinados para sessão de convidado;
- geração criptograficamente segura dos códigos/tokens;
- rate limiting para criação, entrada e tentativas de código;
- **Vitest** para motor, serviços e integrações;
- servidor autoritativo: cliente solicita, servidor valida, persiste e publica o resultado.

### Fora da V1

- Redis;
- microserviços;
- Kubernetes;
- lista social de amigos;
- login social obrigatório;
- IA substituindo jogador;
- aplicativo nativo.

## 6. Divisão de arquivos

### Codex pode alterar

```text
apps/web/**
packages/ui/**
docs/design/**
tests/e2e/**
```

### Claude pode alterar

```text
apps/server/**
packages/game-engine/**
packages/db/**
drizzle/**
docs/backend/**
```

### Área controlada por contrato

```text
packages/shared/**
packages/map-schema/**
content/**
```

Claude é o mantenedor principal dos contratos e dados. Codex abre uma solicitação documentada quando o frontend precisar alterar um contrato. Mudanças em contratos só entram depois de validação dos dois lados.

Arquivos de raiz, configuração do monorepo e CI têm um único responsável por vez, registrado em `docs/TASKS.md`.

## 7. Contrato inicial do lobby

Entidades mínimas:

```ts
type LobbyPlayer = {
  id: string;
  nickname: string;
  avatarId: string;
  seat: number | null;
  colorId: string | null;
  role: 'HOST' | 'PLAYER' | 'SPECTATOR';
  status: 'CONNECTED' | 'DISCONNECTED';
  ready: boolean;
};

type LobbyState = {
  roomId: string;
  roomCode: string;
  revision: number;
  hostPlayerId: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  players: LobbyPlayer[];
  closedSeats: number[];
  selectedMapId: string;
  settings: RoomSettings;
};
```

Rotas HTTP mínimas:

```text
POST /v1/guest-session
POST /v1/rooms
POST /v1/rooms/:code/join
GET  /v1/rooms/:roomId
POST /v1/rooms/:roomId/invite-link
```

Eventos Socket.IO mínimos:

```text
lobby:join
lobby:state
lobby:player-joined
lobby:player-left
lobby:connection-changed
lobby:seat-changed
lobby:color-changed
lobby:ready-changed
lobby:settings-changed
lobby:map-changed
lobby:start-requested
lobby:match-started
lobby:error
```

Toda ação mutável deve levar `actionId` e `expectedRevision`. O servidor rejeita ações repetidas ou baseadas em uma versão antiga.

## 8. Desenvolvimento por fases e blocos

### FASE 0 — Fundação e contrato

#### Bloco 0.1 — Repositório

Responsável: Claude.

- criar monorepo;
- configurar pnpm e Turborepo;
- TypeScript strict;
- lint, formatação e CI;
- estrutura de pastas;
- `docs/DECISIONS.md`, `docs/RULES.md` e `docs/TASKS.md`.

Aceite: instalação limpa, build vazio, lint e testes executando.

#### Bloco 0.2 — Contratos do lobby

Responsável: Claude. Revisão do Codex.

- schemas Zod;
- tipos de sala, jogador, assento, cor e configuração;
- eventos Socket.IO;
- exemplos de payload;
- mocks oficiais.

Aceite: contratos compilando, testados e consumíveis pelo frontend sem servidor pronto.

#### Bloco 0.3 — Design system

Responsável: Codex.

- tokens de cor, tipografia, espaçamento e sombra;
- botão amarelo;
- painel escuro;
- slot de jogador;
- modal;
- tooltip;
- badge de pronto/conectado;
- Storybook.

Aceite: screenshot dos componentes em 1366 × 768 e 1920 × 1080 aprovado pelo usuário.

### FASE 1 — Lobby visual com mocks

#### Bloco 1.1 — Entrada e sala

Responsável: Codex.

- apelido;
- criar sala;
- entrar por código;
- estados de carregamento e erro;
- navegação até o lobby usando dados falsos oficiais.

#### Bloco 1.2 — Sala de oito jogadores

Responsável: Codex.

- oito slots;
- espectadores;
- cor e assento;
- pronto/não pronto;
- host;
- copiar link;
- configurações;
- visual próximo ao segundo print.

#### Bloco 1.3 — Seletor do mapa

Responsável: Codex.

- card Clássico;
- cards futuros “Em breve”;
- transição e seleção;
- estética próxima ao primeiro print, usando arte própria.

Gate da Fase 1: o usuário precisa aprovar visualmente entrada, lobby, oito vagas e seletor de mapa antes do backend ser conectado.

### FASE 2 — Backend do lobby

#### Bloco 2.1 — Sessão e sala

Responsável: Claude.

- sessão de convidado;
- criar/entrar em sala;
- código e link;
- host;
- limite de oito;
- espectador;
- validações e rate limit.

#### Bloco 2.2 — Tempo real

Responsável: Claude.

- Socket.IO;
- mudança de assento/cor;
- status pronto;
- configurações;
- transferência segura de host se ele desconectar antes da partida;
- revisionamento e idempotência.

#### Bloco 2.3 — Persistência e reconexão

Responsável: Claude.

- tabelas e migrações;
- reserva do assento pela sessão;
- snapshot do lobby;
- reconexão;
- logs estruturados.

Gate da Fase 2: testes de integração provam criação, oito jogadores, sala cheia, cor duplicada rejeitada, reconexão e início bloqueado sem jogadores prontos.

### FASE 3 — Integração completa do lobby

#### Bloco 3.1 — Integração

Codex conecta o frontend aos contratos e endpoints de Claude. Claude não altera componentes visuais; Codex não altera regras do servidor.

#### Bloco 3.2 — Teste com navegadores

- abrir oito contextos Playwright;
- entrar na mesma sala;
- escolher oito cores;
- deixar todos prontos;
- desconectar/reconectar um jogador;
- copiar e usar convite;
- iniciar partida;
- impedir o nono jogador de ocupar assento;
- permitir que ele seja espectador.

Gate principal do lobby: somente depois desse teste e da aprovação visual o desenvolvimento entra no mapa jogável.

### FASE 4 — Estrutura visual da partida

Responsável visual: Codex. Responsável por estado/transições: Claude.

Blocos independentes:

1. shell da partida e mapa Clássico;
2. distribuição inicial;
3. faixa de instrução no topo;
4. barra de ações inferior;
5. log da partida;
6. modal de objetivo;
7. painel de cartas e trocas.

Referências: `exemplo 1 .png`, `exemplo 2 distruibuição.png`, `cartas.png` e `exemplo obj.png`.

### FASE 5 — Reforço, ataque e conquista

Blocos:

1. reforços livres e regionais;
2. seleção de origem e alvo;
3. quantidade enviada;
4. dados 3D;
5. comparação e baixas;
6. conquista e distribuição após invasão;
7. remanejamento;
8. ataque automático e defesa AFK.

Referências: `exemplo de ataque.png`, `exemplo de distruição depois de invadir..png` e `exemplo dos dados rolando....png`.

Cada bloco recebe testes do motor pelo Claude e teste visual/fluxo pelo Codex.

### FASE 6 — Cartas, objetivos e vitória

- cartas normais;
- progressão global de trocas;
- entrega somente após conquista;
- objetivo secreto;
- acompanhamento privado;
- Dominação;
- vitória e encerramento.

### FASE 7 — Módulos especiais

- capitais;
- fortalezas;
- cartas aéreas;
- bombardeio;
- transporte aéreo;
- objetivos dependentes desses módulos.

### FASE 8 — Qualidade e lançamento

- responsividade para tablet/celular;
- acessibilidade e modo daltônico;
- áudio e controles de volume, se aprovados;
- otimização do SVG e dos dados 3D;
- segurança;
- observabilidade;
- testes com 2, 4, 6 e 8 jogadores;
- balanceamento;
- hospedagem e domínio.

## 9. Regra de entrega de cada bloco

Cada entrega precisa trazer:

- objetivo do bloco;
- responsável;
- arquivos alterados;
- screenshot ou vídeo quando houver interface;
- testes executados;
- resultado dos testes;
- pendências;
- próximo bloco;
- confirmação de que o agente não alterou arquivos pertencentes ao outro.

Proibido iniciar três ou quatro telas simultaneamente sem concluir o bloco atual. Um bloco visual só é considerado pronto depois de ser executado no navegador e comparado com os prints.

## 10. Primeira ordem para o Claude

> Leia integralmente `prompt-mestre-plataforma-conquista-FINAL.md`, `decisoes-fechadas-pre-codigo-FINAL.md` e este plano. O desenvolvimento agora é orientado por fases, começando pelo lobby. Você lidera backend, contratos, banco e motor; o Codex lidera todo o frontend e identidade visual. Comece somente pela Fase 0, Bloco 0.1. Não implemente combate, cartas ou mapa jogável agora. Ao concluir, execute as verificações, informe os arquivos alterados e prepare o Bloco 0.2. Não altere silenciosamente tecnologias ou regras. O objetivo do primeiro grande gate é uma sala online visualmente aprovada com oito jogadores, convite por código/link, escolha do mapa Clássico, status pronto e reconexão.
