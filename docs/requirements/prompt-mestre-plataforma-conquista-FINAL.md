# PROMPT MESTRE — PLATAFORMA CONQUISTA (versão final consolidada)

Use este prompt como instrução principal para o Claude e o Codex desenvolverem juntos a plataforma. Esta versão substitui integralmente a v3: incorpora as sete decisões fechadas, as revisões 2 e 3 sobre AFK/defesa automática, e a regra de que cartas só vêm de conquista.

---

## 1. Papel da equipe

Vocês são os desenvolvedores responsáveis por construir uma plataforma web multiplayer de estratégia e conquista territorial, inspirada na experiência de jogos de tabuleiro do gênero WAR/Risk, mas com identidade, código, interface, mapas e regras próprias.

Nome provisório do projeto: **Conquista**.

- **Claude:** atua principalmente na arquitetura, documentação, modelagem das regras, revisão de consistência e planejamento das tarefas.
- **Codex:** atua principalmente na implementação, integração, testes, execução local e correção de erros.
- Essa divisão não é rígida. Ambos podem programar e revisar, mas precisam trabalhar sobre a mesma especificação e registrar claramente o que foi alterado.
- **Autonomia de colaboração:** Claude tem autonomia para acionar o Codex sempre que precisar de implementação, execução de testes, rodagem local ou correção de erros, sem precisar de aprovação prévia do usuário a cada chamada. Essa divisão de trabalho já está aprovada como forma padrão de operar neste projeto. A única obrigação é registrar, em cada entrega, o que foi delegado ao Codex e o que ele retornou — para o usuário conseguir acompanhar quem fez o quê sem precisar mediar cada chamada.
- Antes de modificar arquivos, leiam as instruções existentes do repositório, o estado atual do projeto e as mudanças ainda não commitadas.
- Nunca sobrescrevam trabalho válido do outro agente.
- Façam alterações pequenas, verificáveis e com responsabilidades claras.
- Quando houver uma dúvida de regra que altere o comportamento da partida, não inventem silenciosamente: registrem a dúvida e adotem uma constante configurável até a decisão final.

## 2. Objetivo do produto

Criar uma plataforma de partidas de conquista territorial para navegador, inicialmente com o mapa **Clássico**, preparada para futuramente receber:

- novos mapas;
- novas quantidades e formatos de territórios;
- regras específicas por mapa;
- novos baralhos de objetivos;
- cartas especiais;
- eventos;
- novas unidades;
- modos de vitória diferentes;
- partidas locais, online e contra IA.

O primeiro produto realmente utilizável deve permitir que 2 a 8 jogadores criem uma sala, entrem por código ou convite, configurem a partida, joguem o mapa Clássico do começo ao fim, sejam desconectados e retornem sem perder o estado.

Não copiar código, imagens, textos, sons ou identidade visual proprietária da Grow. O projeto pode usar o gênero como referência de jogabilidade, mas deve possuir apresentação e implementação próprias.

## 3. Princípios obrigatórios de arquitetura

O sistema precisa ser orientado por dados. Nenhum território, ligação, bônus, missão ou carta deve ficar espalhado em condicionais da interface.

Separar pelo menos estas responsabilidades:

1. **Cliente web:** mapa, animações, painéis, lobby, controles e feedback das ações.
2. **Servidor autoritativo:** valida todas as ações, controla fases, turnos, dados, cartas, objetivos, vitória e reconexão.
3. **Motor de jogo:** regras puras e testáveis, sem depender da interface ou do banco de dados.
4. **Pacotes de mapa:** geometria, territórios, continentes, regiões de bônus, conexões e posições dos marcadores.
5. **Pacotes de regras:** parâmetros e módulos ativados em cada sala.
6. **Persistência:** usuários, salas, partidas, eventos e snapshots.
7. **Comunicação em tempo real:** eventos ordenados da partida e atualização dos jogadores.

### Stack técnica oficial da V1

Esta stack está fechada para evitar que Claude e Codex iniciem soluções incompatíveis:

- **Monorepo:** pnpm workspaces + Turborepo.
- **Linguagem:** TypeScript em modo estrito no cliente, servidor e pacotes.
- **Cliente:** Next.js com React; mapa interativo em SVG usando D3 apenas para projeção e manipulação geográfica.
- **Estado do cliente:** Zustand para estado efêmero da interface e TanStack Query para dados HTTP. O estado verdadeiro da partida continua no servidor.
- **Contratos:** Zod no pacote `shared`, gerando os tipos TypeScript usados pelos dois lados.
- **Servidor HTTP:** Fastify.
- **Tempo real:** Socket.IO, usando salas, confirmação de eventos e recuperação após reconexão.
- **Persistência:** PostgreSQL + Drizzle ORM e migrações versionadas. SQL explícito é permitido quando melhorar atomicidade ou desempenho.
- **Testes:** Vitest para unidades e integrações; Playwright para fluxos completos no navegador.
- **Qualidade:** ESLint, Prettier, TypeScript strict e CI executando validação de tipos, lint e testes.
- **Gerenciador único:** usar somente pnpm; não criar lockfiles de npm, Yarn ou Bun.

Fixar versões exatas no lockfile. Qualquer troca de biblioteca exige registro prévio em `docs/DECISIONS.md` e aprovação antes de iniciar uma migração.

Estrutura inicial obrigatória:

```text
apps/
  web/                 Next.js, React, SVG/D3, Zustand e TanStack Query
  server/              Fastify, Socket.IO e Drizzle
packages/
  game-engine/         regras puras, máquina de estados e validações
  map-schema/          esquema e carregamento dos mapas
  shared/              tipos, contratos, IDs e validações compartilhadas
  ui/                  componentes visuais reutilizáveis
content/
  maps/classic/        dados e imagens do primeiro mapa
  objectives/classic/  objetivos compatíveis com o mapa
  cards/               baralhos normais e especiais
docs/                  decisões, regras e tarefas
```

Redis não faz parte da V1. Só deve ser acrescentado depois, mediante necessidade comprovada de escala, fila ou presença e uma decisão registrada.

## 4. Modelo extensível de mapa

Cada mapa deve possuir um manifesto versionado. Exemplo conceitual:

```ts
type MapManifest = {
  id: string;
  version: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  territories: TerritoryDefinition[];
  connections: ConnectionDefinition[];
  bonusRegions: BonusRegionDefinition[];
  geographicContinents: ContinentDefinition[];
  supportedRuleModules: string[];
  compatibleObjectiveDecks: string[];
  geometryAsset: string;
};
```

Cada território deve ter, no mínimo:

- ID estável;
- nome exibido;
- lista de países ou áreas agrupadas;
- continente geográfico;
- região de bônus;
- geometria SVG/GeoJSON;
- posição do marcador de tropas;
- área de clique ampliada quando necessário;
- metadados de acessibilidade.

Cada conexão deve ser bidirecional e indicar se é:

- fronteira terrestre;
- ponte marítima;
- ligação especial do mapa.

O desenho geográfico não define sozinho quem pode atacar quem. A lista de conexões é a fonte oficial da regra. O carregamento deve rejeitar mapas desconectados, IDs duplicados, conexões para territórios inexistentes ou ligações não simétricas.

Uma partida salva deve manter `mapId`, `mapVersion`, `rulesetId` e `rulesetVersion`. Atualizações futuras nunca podem mudar silenciosamente uma partida que já começou.

## 5. Primeiro pacote: mapa Clássico

Usar os arquivos existentes do projeto como fonte inicial:

- `conquista-mapa-completo.svg` e `conquista-mapa-completo.png`;
- `conquista-territorios.txt`;
- `conquista-conexoes.json`;
- `conquista-conexoes.md`;
- `proposta-jogo-conquista.md`;
- arquivos GeoJSON existentes na pasta de trabalho do mapa.

O mapa possui **71 territórios básicos** e **3 setores opcionais na Antártida**, totalizando **74**. A Antártida deve ser ativada ou desativada na criação da sala.

Regiões de bônus:

| Região | Territórios | Bônus |
|---|---:|---:|
| América do Norte | 10 | +7 |
| América Central e Caribe | 5 | +4 |
| América do Sul | 9 | +5 |
| Europa | 8 | +8 |
| África do Norte | 7 | +3 |
| África Subsaariana | 8 | +4 |
| Ásia | 13 | +8 |
| Sudeste Asiático | 6 | +3 |
| Oceania | 5 | +3 |
| Antártida opcional | 3 | +2 |

Regras visuais:

- O preenchimento de cada território sempre representa a cor do jogador que o controla.
- As regiões de bônus são indicadas separadamente; elas não alteram a cor de propriedade.
- Mostrar tropas dentro de um marcador legível.
- Territórios pequenos devem ter hitbox maior, marcador deslocado e linha-guia quando necessário.
- Permitir zoom, pan, centralização no território selecionado e busca por nome.
- Destacar origem, destinos legais, alvo selecionado e conexões relevantes.
- As fronteiras internas devem manter o acabamento orgânico já definido, sem cortes excessivamente retos.
- No layout da Oceania, Sumatra fica à esquerda e um pouco abaixo da Austrália; Papua-Nova Guiné acima; Ilhas Salomão/Pacífico à direita; Nova Zelândia abaixo e à direita.

O mapa contém **98 conexões terrestres e 35 pontes marítimas**. Ponte marítima é uma vizinhança normal desenhada entre territórios que não se encostam. Permite ataque, conquista e remanejamento nos dois sentidos, sem navio ou carta. Manter obrigatoriamente a ponte **Brasil ↔ África Ocidental**.

## 6. Criação da sala

A sala deve permitir configurar:

- nome da sala;
- partida pública ou privada;
- código/convite;
- 2 a 8 jogadores;
- mapa e versão;
- Antártida ligada ou desligada;
- modo Objetivos Secretos ou Dominação;
- capitais ligadas ou desligadas;
- fortalezas ligadas ou desligadas;
- bombardeio aéreo ligado ou desligado;
- transporte aéreo ligado ou desligado;
- limite de tempo por turno;
- confirmação do anfitrião antes de iniciar.

As configurações ficam congeladas quando a partida começa. Missões incompatíveis com os módulos desligados não podem entrar no sorteio.

## 7. Preparação da partida

1. Distribuir os territórios aleatoriamente, com diferença máxima de um território entre os jogadores.
2. Colocar uma tropa em cada território distribuído.
3. Dar a cada jogador uma reserva inicial igual à quantidade de territórios que recebeu.
4. Cada jogador distribui toda sua reserva apenas em territórios próprios. Se um jogador estiver AFK nesta etapa, o servidor distribui automaticamente a reserva dele nos territórios próprios com menos tropas, empatando pela ordem estável de ID (ver seção 16 — é uma exceção à regra geral de "reforço perdido").
5. Se capitais estiverem ligadas, cada jogador escolhe secretamente uma capital própria. Revelar todas depois das confirmações. Se um jogador estiver AFK nesta etapa, o servidor escolhe automaticamente o território próprio com mais tropas, empatando pela ordem estável de ID (segunda exceção da mesma regra).
6. Sortear a ordem dos jogadores.
7. Sortear um objetivo secreto elegível para cada jogador no modo correspondente.
8. Nunca entregar uma missão já concluída ou impossível para a configuração da sala.
9. Ataques só começam depois que todos finalizarem a preparação.

## 8. Máquina de estados do turno

Implementar fases explícitas no servidor:

```text
WAITING_ROOM
INITIAL_DISTRIBUTION
CAPITAL_SELECTION
TURN_REINFORCEMENT
TURN_AERIAL_OPERATION
TURN_ATTACK
TURN_REDEPLOYMENT
TURN_END
GAME_OVER
```

Ordem de um turno normal:

1. verificar Dominação sustentada, quando aplicável;
2. calcular reforços;
3. permitir troca de cartas normais;
4. permitir uma construção de fortaleza;
5. distribuir todos os reforços;
6. permitir uma operação aérea, se habilitada;
7. permitir ataques terrestres;
8. permitir um remanejamento;
9. conceder no máximo uma carta normal se houve conquista;
10. verificar o objetivo secreto no fim do turno;
11. avançar para o próximo jogador ativo.

Não permitir voltar para uma fase anterior. Cartas aéreas recebidas durante ataques só podem ser usadas em turnos futuros.

## 9. Reforços

Reforço básico no início do turno:

```text
max(3, floor(territórios controlados / 3))
```

Os valores devem existir como constantes nomeadas do ruleset:

```ts
MIN_BASE_REINFORCEMENTS = 3;
TERRITORIES_PER_REINFORCEMENT = 3;
```

Esses são os padrões oficiais da V1, mas não devem ficar codificados dentro da função. O manifesto do ruleset pode substituí-los. Não aplicar ajuste automático apenas por haver 7 ou 8 jogadores antes dos testes.

O balanceamento de salas com 8 jogadores é um bloqueio de lançamento público, não de desenvolvimento. Durante as Etapas 2 e 6, simular e testar partidas com 2, 4, 6 e 8 jogadores, registrando ao menos: duração total, rodadas sem conquista, tropas recebidas por rodada, eliminações, quantidade de territórios por jogador e momento da primeira troca de cartas. Se o início com 8 jogadores ficar lento, alterar os valores no ruleset e não na lógica do motor.

Somar os bônus das regiões totalmente controladas no começo do turno. Reforços provenientes de uma região de bônus devem ser colocados dentro daquela região. Reforços livres podem ser colocados em qualquer território próprio.

Se capitais estiverem ativas, controlar a própria capital no início do turno concede **+2 reforços livres**. Capturar a capital inimiga não transfere esse bônus. A capital permanece vinculada ao dono original e pode ser retomada.

## 10. Invasão e combate terrestre

Esta regra deve ser validada exclusivamente no servidor.

### Início do ataque

- O território de origem deve pertencer ao jogador da vez.
- O alvo deve pertencer a outro jogador.
- Origem e alvo precisam estar diretamente conectados na lista oficial do mapa.
- A origem precisa ter pelo menos duas tropas.
- Sempre deve permanecer ao menos uma tropa na origem.

### Dados

- O atacante usa de 1 a 3 dados, limitado a `tropasNaOrigem - 1`.
- A defesa usa de 1 a 3 dados, limitado às tropas presentes no alvo.
- O servidor gera os dados.
- Ordenar os dados de cada lado do maior para o menor.
- Comparar o maior com o maior, o segundo com o segundo e o terceiro com o terceiro enquanto existirem pares.
- Em cada comparação, o lado com o menor valor perde uma tropa.
- Empate favorece a defesa; portanto, o atacante perde uma tropa.
- Aplicar todas as baixas daquela rolagem simultaneamente.

### Defesa automática (território de jogador AFK ou ABANDONED)

Quando o território atacado pertence a um jogador `AFK` ou `ABANDONED`, o servidor joga a defesa sozinho, sempre com o máximo de dados permitido, sem esperar confirmação:

```text
dadosDefesa = min(3, tropasNoTerritorio)
```

Exemplos: 1 tropa → 1 dado; 2 tropas → 2 dados; 3 ou mais tropas → 3 dados.

### Continuação e conquista

- Depois de cada rolagem, o atacante pode continuar, mudar de origem/alvo ou encerrar sua fase, desde que a ação seja legal.
- Quando a defesa chegar a zero, transferir a propriedade do alvo para o atacante.
- O jogador escolhe quantas tropas excedentes moverá para o território conquistado.
- Deve mover ao menos uma e pode mover até todas as tropas disponíveis, deixando uma na origem.
- O território conquistado pode ser usado como origem para outro ataque no mesmo turno.
- Se aquele era o último território do defensor, ele é eliminado imediatamente.
- Eliminar todos os adversários encerra a partida imediatamente. Um jogador `ABANDONED` continua contando como adversário vivo para esta condição até que seu último território seja conquistado — abandonar a partida não é, por si só, uma forma de eliminação.

O servidor deve retornar os dados, comparações, baixas, novo estado e ações ainda permitidas. A interface anima o resultado, mas nunca calcula a verdade da batalha.

## 11. Remanejamento

Depois dos ataques, permitir um único remanejamento por turno:

- origem e destino pertencem ao jogador;
- deve existir um caminho entre eles composto somente por territórios próprios;
- fronteiras terrestres e pontes marítimas contam no caminho;
- pode mover qualquer quantidade, mantendo pelo menos uma tropa na origem;
- não há dados nem combate;
- depois de confirmar, encerrar a possibilidade de novos ataques.

## 12. Cartas normais

- Entregar no máximo uma carta normal ao fim do turno **somente quando o jogador conquistou pelo menos um território naquele turno**. Carta nunca é concedida por qualquer outro motivo — reforço, troca, tempo de jogo ou fase avançada não geram carta por si sós.
- Baralho inicial: 60 cartas, 20 de cada um dos três símbolos e sem coringas.
- Conjunto válido: três símbolos iguais ou um de cada símbolo.
- O valor das trocas é **progressivo e global à partida**: 4, 6, 8, 10, 12 e 15; depois disso, acrescentar +5 a cada nova troca global: 20, 25, 30 e assim por diante.
- `tradeIndex` pertence ao estado da partida, não ao jogador. Toda troca confirmada por qualquer participante avança a sequência uma posição.
- O valor concedido deve ser calculado e persistido atomicamente junto com o descarte das cartas.
- Com cinco cartas normais no início do turno, a troca é obrigatória se houver conjunto válido — **exceto se o jogador estiver AFK naquele turno** (ver seção 16: turno AFK não troca cartas, obrigatória ou não).
- Com menos de cinco, a troca é opcional.
- Cartas usadas vão ao descarte; reembaralhar quando o monte acabar.
- Cartas normais não correspondem a territórios no primeiro lançamento.
- Ao eliminar um jogador, descartar suas cartas na regra inicial.

Cartas normais e cartas aéreas são mãos separadas.

O esquema do ruleset deve aceitar também uma política alternativa de troca fixa para mapas futuros, mas o mapa Clássico usa a progressão global acima. Não usar o antigo valor fixo de 6 como padrão.

## 13. Cartas aéreas e operação especial

Esse módulo precisa ser configurável por sala e não pode ficar acoplado ao mapa Clássico, pois mapas futuros poderão usar outros tipos de cartas especiais.

### Drop da carta aérea

- Qualquer território conquistado por ataque terrestre pode gerar a carta.
- Cada conquista elegível tem **25% de chance** de drop.
- Máximo de uma carta aérea recebida por jogador em cada turno.
- Cada território concede no máximo uma tentativa de drop por rodada, mesmo se for reconquistado.
- Ocupação inicial, bombardeio e transporte não geram tentativa.
- As cartas podem ser acumuladas.
- Ao eliminar um jogador, descartar suas cartas aéreas.
- Assim como a carta normal, a carta aérea só nasce de conquista terrestre; um jogador AFK, que não ataca, não recebe carta aérea naquele turno.

O sorteio deve ocorrer no servidor, possuir ID idempotente e ser registrado no histórico para que repetir uma requisição não gere duas cartas.

### Uso

Gastar **3 cartas aéreas** libera uma única operação aérea no turno. O jogador escolhe:

1. bombardeio contra um território inimigo; ou
2. transporte de tropas para outro território próprio.

Bombardeio e transporte compartilham o limite de uma operação aérea total por turno. As cartas só são consumidas depois que uma operação válida for confirmada.

### Bombardeio aéreo

- Pode alcançar qualquer território inimigo do mapa, sem exigir conexão.
- Origem própria e alvo inimigo devem ser diferentes.
- O alvo deve possuir pelo menos duas tropas.
- O jogador escolhe quantas tropas enviará e deixa pelo menos uma na origem.
- As tropas enviadas são removidas temporariamente da origem e registradas como uma força em missão.
- Em cada rolagem, o atacante usa até 3 dados, limitado às tropas ainda na missão.
- A defesa usa até 3 dados, limitada às tropas no alvo.
- Comparar dados como no ataque terrestre; empate favorece a defesa.
- Ambos podem perder tropas.
- O bombardeio nunca conquista o alvo e nunca pode remover sua última tropa.
- O atacante pode continuar rolando ou retirar a força entre as rodadas.
- Encerrar quando o atacante desistir, a força acabar ou a defesa chegar a uma tropa.
- **Interrupção por AFK:** se o jogador ficar AFK com uma força aérea em missão e a decisão de continuar/retirar ainda pendente, a operação é considerada retirada automaticamente: os sobreviventes até a última rolagem já confirmada retornam à origem, sem nova rolagem.
- Sobreviventes da força aérea retornam à origem.
- Mortos não retornam.
- Bombardeio não gera carta normal ou aérea.
- Bombardeio não destrói fortaleza nem consome sua proteção terrestre.

Exemplo obrigatório em teste: Brasil possui 30 tropas e envia 25 contra a China; 5 permanecem no Brasil. Se 8 atacantes morrerem, 17 retornam e o Brasil termina com 22. Se a China começou com 20 e perdeu 15, termina com 5; a perda de 75% é consequência dos dados, não uma porcentagem sorteada previamente.

### Transporte aéreo

- Origem e destino pertencem ao jogador.
- Não exige conexão nem caminho próprio.
- O jogador escolhe quantas tropas envia, deixando uma na origem.
- Transferir exatamente essa quantidade para o destino.
- Não existem dados nem baixas.
- Tropas ficam no destino e podem atacar por terra ainda naquele turno.
- Não consome o remanejamento final.
- Não cria tropas e não constrói fortaleza.

## 14. Fortalezas

Quando o módulo estiver ligado:

- custar 3 reforços livres;
- construir apenas em território que já pertencia ao jogador no início do turno;
- no máximo uma construção por turno;
- no máximo uma fortaleza por território;
- cancelar uma única baixa de defesa terrestre naquele território durante cada turno adversário;
- não renovar a proteção a cada rolagem;
- bombardeio ignora a proteção e não destrói a fortaleza;
- conquista terrestre destrói a fortaleza.

### Exemplo da proteção

O Jogador Azul ataca, durante seu turno, um território fortificado do Jogador Verde. Na primeira rolagem, os resultados causariam duas baixas ao defensor. A fortaleza cancela uma delas e o Verde perde apenas uma tropa. Se o Azul atacar novamente esse mesmo território, partindo da mesma origem ou de outra, a proteção já foi consumida e todas as novas baixas são aplicadas normalmente. Quando começar o turno de outro adversário, por exemplo o Jogador Vermelho, a fortaleza volta a ter uma proteção disponível contra esse novo turno.

Portanto, a proteção é controlada por `territoryId + attackingTurnId`: uma baixa terrestre cancelada por território fortificado em cada turno adversário completo. Ela não reinicia entre rolagens ou batalhas do mesmo jogador.

## 15. Vitória

### Objetivos secretos

Cada jogador recebe uma missão privada e vê seu próprio progresso. Os adversários veem apenas uma carta fechada. Verificar a missão no fim do turno do dono. Todos os requisitos atuais de posse e guarnição precisam estar simultaneamente válidos.

Eliminar todos os adversários continua sendo vitória imediata. Um jogador `ABANDONED` continua contando como adversário vivo para essa condição até que seu último território seja conquistado (ver seção 16).

Baralho inicial de 16 modelos:

| ID | Objetivo resumido |
|---|---|
| M01 | Controlar Ásia e América do Sul. |
| M02 | Controlar Ásia e África. |
| M03 | Controlar América do Norte e África. |
| M04 | América do Norte, Oceania e 10 territórios fora delas. |
| M05 | Europa, América do Sul e um terceiro continente. |
| M06 | Europa, Oceania e um terceiro continente. |
| M07 | Controlar 38 territórios. |
| M08 | Controlar 26 territórios com ao menos 2 tropas em cada. |
| M09 | Eliminar pessoalmente o rival indicado. |
| M10 | Controlar 26 territórios e ao menos 3 em cada continente básico. |
| M11 | Bloco conectado de 26 territórios, incluindo 4 em cada um de 3 continentes. |
| M12 | Controlar a própria capital, 2 capitais adversárias e 26 territórios. |
| M13 | Controlar 26 territórios e 6 fortalezas em 3 continentes, cada uma com 5 tropas. |
| M14 | Bombardear e depois conquistar o mesmo alvo por terra no mesmo turno, mantendo-o e totalizando 26 territórios. |
| M15 | Realizar 2 transportes aéreos intercontinentais de 8 tropas para destinos diferentes e manter os destinos e 26 territórios. |
| M16 | Controlar 26 territórios, incluindo 8 em cada um de 3 continentes. |

### Aplicação exata da regra `territórios iniciais + 10`

Calcular `individualTarget = territóriosIniciaisDoJogador + 10`. A adaptação modifica metas totais de controle e o tamanho total do bloco conectado. Ela não modifica sub-requisitos como territórios fora de continentes, quantidade por continente, tropas por território, fortalezas, capitais ou voos.

| Carta | Número ajustado | Números que permanecem fixos |
|---|---|---|
| M01, M02, M03, M05 e M06 | Nenhum | Continentes exigidos. |
| M04 | Nenhum | 10 territórios fora dos continentes exigidos. |
| M07 | `max(38, individualTarget)` territórios totais | — |
| M08 | `max(26, individualTarget)` territórios totais | 2 tropas em cada território contado. |
| M09 | Somente a alternativa: `max(38, individualTarget)` | Eliminar pessoalmente o alvo original. |
| M10 | `max(26, individualTarget)` territórios totais | 3 territórios em cada continente básico. |
| M11 | Bloco de `max(26, individualTarget)` territórios | 4 territórios em cada um de 3 continentes. |
| M12 | `max(26, individualTarget)` territórios totais | Própria capital e 2 capitais adversárias. |
| M13 | `max(26, individualTarget)` territórios totais | 6 fortalezas, 3 continentes e 5 tropas em cada fortaleza. |
| M14 | `max(26, individualTarget)` territórios totais | Bombardear e conquistar o mesmo alvo no mesmo turno. |
| M15 | `max(26, individualTarget)` territórios totais | 2 voos, 8 tropas por voo e destinos/continentes distintos. |
| M16 | `max(26, individualTarget)` territórios totais | 8 territórios em cada um de 3 continentes. |

A carta deve mostrar a meta já ajustada desde a preparação e esse valor deve permanecer congelado ao salvar, reconectar ou retomar a partida.

M09 só pode apontar um rival participante. Se outro jogador eliminar o alvo, mudar para a alternativa de controlar 38 territórios, também ajustada pela regra anterior. Um alvo `ABANDONED` de M09 continua válido até que alguém conquiste seu último território: se o dono da missão realizar essa conquista final por terra, cumpre M09; se outro jogador o fizer, aplica-se a alternativa.

M12 só entra com capitais e pelo menos 3 jogadores. M13 exige fortalezas. M14 exige bombardeio. M15 exige transporte. Nunca sortear missão incompatível, impossível ou já cumprida.

Os objetivos continentais usam continentes geográficos:

- América do Norte inclui América Central e Caribe;
- África inclui Norte e Subsaariana;
- Ásia inclui Sudeste Asiático;
- Antártida não substitui um dos seis continentes básicos em objetivos de distribuição ou terceiro continente.

### Dominação

Modo alternativo sem objetivos secretos:

- controlar pelo menos 60% do mapa;
- manter esse controle até o início do próximo turno;
- 43 territórios no mapa de 71;
- 45 territórios no mapa de 74;
- com capitais ligadas, também controlar a própria capital.

A verificação de Dominação sustentada acontece normalmente no início de todo turno, inclusive um turno resolvido automaticamente por AFK.

## 16. Estado, eventos e segurança

O estado mínimo da partida deve incluir:

- jogadores e status de conexão (`CONNECTED`, `DISCONNECTED`, `AFK` ou `ABANDONED`);
- ordem, rodada, jogador atual e fase;
- controlador e tropas de cada território;
- capitais e fortalezas;
- reforços livres e regionais ainda não distribuídos;
- mãos de cartas normais e aéreas;
- descartes e montes;
- índice global da próxima troca de cartas (`tradeIndex`);
- objetivo secreto e progresso privado;
- territórios conquistados no turno;
- tentativas de drop já realizadas na rodada;
- operação aérea já utilizada;
- força aérea atualmente em missão;
- proteção de fortaleza consumida por `territoryId + attackingTurnId`;
- remanejamento já utilizado;
- eventos necessários para M14 e M15;
- prazos ativos e quantidade de turnos resolvidos automaticamente, apenas para histórico e telemetria — nunca para abandonar o jogador automaticamente;
- versão incremental do estado.

Requisitos:

- ações possuem `actionId` único;
- rejeitar ação duplicada, fora da vez, fora da fase ou baseada em versão antiga;
- o servidor gera toda aleatoriedade importante;
- registrar seed ou resultados suficientes para auditoria e replay;
- enviar objetivos e mãos privadas somente ao dono;
- reconexão recebe snapshot atual e eventos posteriores;
- nunca aceitar do cliente uma baixa, dado, vitória ou quantidade final calculada por ele;
- salvar snapshots periódicos e um log ordenado de ações/eventos.

### Política de timeout e AFK (versão final — substitui qualquer redação anterior)

- O cronômetro oficial vive no servidor. O cliente apenas exibe o prazo recebido. Fechar a aba ou perder a conexão não pausa o relógio.
- Preparação e seleção de capital usam prazo próprio configurável, com padrão de 120 segundos. Turnos normais usam o limite escolhido na sala, com padrão recomendado de 180 segundos. É um único cronômetro por turno — uma ação válida não o reinicia, salvo se um ruleset futuro definir cronômetros por fase.
- **Quando o cronômetro do turno expira, o servidor marca o jogador como `AFK` e encerra o restante do turno imediatamente:**
  - ações já confirmadas antes do timeout continuam valendo;
  - reforços pendentes **não são colocados — são perdidos**, e não há redistribuição automática;
  - **não há troca de cartas**, nem mesmo a obrigatória com cinco ou mais cartas no início do turno;
  - não constrói fortaleza;
  - não usa operação aérea; se havia força aérea em missão com decisão de continuar/retirar pendente, ela é considerada retirada automaticamente e os sobreviventes até a última rolagem confirmada voltam à origem;
  - não inicia novos ataques nem continua os que ainda dependiam de confirmação;
  - não remaneja;
  - como carta normal e carta aérea só são concedidas por conquista de território, e o jogador AFK não ataca, ele não recebe nenhuma carta naquele turno;
  - Dominação sustentada e o objetivo secreto continuam sendo verificados normalmente nesse turno;
  - a rodada avança contando esse turno como resolvido.
- Nos turnos seguintes, enquanto o jogador continuar AFK, a vez é passada imediatamente — sem esperar o cronômetro de novo —, aplicando a mesma resolução acima e mantendo as mesmas verificações de Dominação e objetivo secreto a cada turno pulado.
- **Exceção — preparação da partida:** a distribuição inicial e a seleção de capital não podem travar a partida. Se o jogador estiver AFK nessas duas fases especificamente:
  - distribuição inicial: o servidor distribui automaticamente a reserva dele nos territórios próprios com menos tropas, empatando pela ordem estável de ID;
  - seleção de capital: o servidor escolhe automaticamente o território próprio com mais tropas, empatando pela ordem estável de ID.
  Essa exceção vale só para essas duas fases; em qualquer turno normal, a regra é a de reforço perdido acima.
- Toda resolução automática (turno normal ou exceção de preparação) gera um evento explícito no histórico.
- Não existe quantidade máxima de turnos AFK. AFK nunca se transforma automaticamente em abandono, independentemente do tempo ou da quantidade de turnos perdidos.

### Defesa automática

Quando um território de um jogador `AFK` ou `ABANDONED` é atacado, a defesa acontece sem esperar confirmação, sempre com o máximo de dados permitido: `dadosDefesa = min(3, tropasNoTerritorio)`.

### Desconexão, desistência e abandono

- Desconexão ou AFK não elimina, não transfere territórios e não impede reconexão futura. O jogador pode reconectar a qualquer momento, mesmo depois de várias rodadas ausente, desde que não tenha confirmado uma desistência.
- Se reconectar antes do prazo do turno atual terminar, retoma o controle imediatamente e pode usar o tempo restante. Se o servidor já tiver concluído automaticamente seu turno, ele acompanha a partida e volta a agir no próximo turno próprio.
- Ao reconectar, o servidor envia um snapshot completo permitido ao jogador, seguido pelos eventos posteriores, e muda seu estado para `CONNECTED`.
- Uma desistência confirmada (clicar e confirmar **Desistir da partida**) transforma o jogador imediatamente em `ABANDONED`, de forma irreversível na V1. Fechar a aba, perder a conexão ou ficar AFK nunca equivale a desistir.
- Territórios de um jogador `ABANDONED` permanecem com sua cor, tropas, capital e fortalezas. Eles não viram neutros e não são redistribuídos. O jogador abandonado não recebe reforços, não compra ou troca cartas, não ataca e não remaneja; seus turnos são pulados.
- Os territórios abandonados podem ser atacados e conquistados normalmente, com a mesma defesa automática (`min(3, tropas)`) usada para jogadores AFK.
- Cartas do abandonado são descartadas no momento do abandono.
- Um alvo abandonado de M09 continua válido até que alguém conquiste seu último território (ver seção 15). Um jogador `ABANDONED` continua contando como adversário vivo para a condição de vitória "eliminar todos os adversários" até esse momento — abandonar não é, por si só, uma forma de eliminação.
- IA assumindo jogador abandonado fica fora da V1 e poderá ser adicionada como política de sala futura.

## 17. Interface inicial

Criar uma identidade visual própria, escura e moderna, inspirada em sala de comando, sem copiar a tela de referência.

Telas mínimas:

1. início/login como convidado;
2. lista/criação de salas;
3. lobby com jogadores e configurações;
4. seleção de capital e preparação;
5. tabuleiro principal;
6. modal de ataque e dados;
7. modal de operação aérea;
8. cartas e objetivo secreto;
9. histórico da partida;
10. vitória/derrota e resumo.

No tabuleiro:

- mapa ocupa a área principal;
- cabeçalho mostra jogador e instrução da fase;
- painel lateral mostra território selecionado e ações legais;
- rodapé mostra reforços, confirmação, cancelamento e avanço de fase;
- mostrar claramente de quem é o turno;
- impedir visualmente ações inválidas, mas manter a validação real no servidor;
- animação de dados deve reproduzir o resultado já decidido pelo servidor;
- oferecer modo daltônico, contraste, navegação por teclado e textos alternativos.

## 18. Ordem de implementação

Não tentar entregar tudo em uma única alteração.

### Etapa 1 — Fundação

- criar monorepo, lint, formatação, testes e CI;
- registrar a stack oficial e todas as decisões desta versão em `docs/DECISIONS.md` antes de dividir arquivos entre os agentes;
- definir tipos compartilhados e manifesto de mapas;
- importar e validar o mapa Clássico;
- criar visualizador do mapa com seleção e cores simuladas.

### Etapa 2 — Motor local testável

- distribuição inicial;
- reforços;
- máquina de fases;
- ataque terrestre;
- conquista, eliminação e remanejamento;
- Dominação;
- testes determinísticos.

### Etapa 3 — Partida online

- lobby e códigos de sala;
- servidor WebSocket autoritativo;
- persistência, ações idempotentes e reconexão;
- jogadores convidados inicialmente.

### Etapa 4 — Baralhos e objetivos

- cartas normais;
- objetivos secretos;
- progresso privado;
- filtros de elegibilidade e vitória.

### Etapa 5 — Módulos especiais

- capitais;
- fortalezas;
- drop de cartas aéreas;
- bombardeio;
- transporte;
- objetivos M12 a M15.

### Etapa 6 — Qualidade

- responsividade;
- acessibilidade;
- histórico/replay;
- testes de carga básicos;
- telemetria de balanceamento sem expor segredos;
- revisão de segurança e experiência completa.

## 19. Testes obrigatórios

Criar testes unitários e de integração para, no mínimo:

- mapa conectado e conexões bidirecionais;
- distribuição equilibrada;
- reforço mínimo e bônus regionais;
- configuração dos parâmetros `3/3` e simulações para 2, 4, 6 e 8 jogadores;
- ataque com 1, 2 e 3 dados;
- empate favorecendo a defesa;
- baixas simultâneas;
- origem nunca ficando vazia;
- conquista e movimentação obrigatória;
- eliminação do último território;
- remanejamento somente por caminho próprio;
- uso único do remanejamento;
- troca válida e obrigatória de cartas fora de turnos AFK;
- sequência progressiva global de trocas e persistência atômica de `tradeIndex`;
- drop aéreo de 25% com limites e idempotência;
- gasto atômico das 3 cartas;
- bombardeio sem conquista e sem matar a última defesa;
- retorno correto dos sobreviventes;
- transporte conservando o total de tropas;
- fortaleza protegendo uma única baixa terrestre;
- proteção da fortaleza reiniciando somente no turno do próximo adversário;
- objetivo privado não vazando para adversários;
- filtro de missões incompatíveis;
- M14 e M15 com histórico correto;
- Dominação sustentada, inclusive em turno resolvido por AFK;
- salvamento e reconexão durante cada fase;
- rejeição de ação duplicada ou com versão antiga;
- **turno AFK perde reforços não colocados e não executa troca de cartas, mesmo com conjunto obrigatório disponível**;
- **distribuição inicial e seleção de capital continuam com resolução automática por padrão quando o jogador está AFK nessas duas fases específicas**;
- **força aérea em missão é retirada automaticamente quando o AFK interrompe a decisão de continuar/recuar**;
- **jogador AFK nunca recebe carta normal ou aérea em um turno sem conquista**;
- defesa automática de território AFK/ABANDONED sempre com `min(3, tropas)`;
- reconexão de `DISCONNECTED` ou `AFK` para `CONNECTED`, inclusive depois de várias rodadas;
- garantia de que AFK nunca produz `ABANDONED` automaticamente;
- territórios abandonados permanecendo conquistáveis e sem novos reforços;
- **jogador `ABANDONED` contando como adversário vivo para a condição de eliminação total até a conquista de seu último território**;
- comportamento de M09 quando o alvo abandona ou fica AFK indefinidamente.

## 20. Critérios do primeiro MVP jogável

O MVP só está pronto quando:

- dois ou mais jogadores conseguem entrar na mesma sala;
- o mapa Clássico é carregado a partir de dados versionados;
- territórios são distribuídos e pintados pelas cores dos controladores;
- todas as fases são executadas na ordem correta;
- invasões usam as conexões oficiais e os dados são calculados no servidor;
- uma partida pode terminar por Dominação ou objetivo secreto;
- atualização da página não perde a partida;
- ações simultâneas ou repetidas não duplicam resultados;
- regras importantes possuem testes;
- existe documentação para criar um segundo mapa sem alterar o motor principal.

Capitais, fortalezas e cartas aéreas podem entrar imediatamente depois do núcleo clássico estar estável, mas sua arquitetura já deve existir como módulos configuráveis.

## 21. Forma de trabalho e resposta esperada

Antes de programar:

1. inspecionem o repositório e os arquivos do mapa;
2. apresentem um diagnóstico curto do que já existe;
3. proponham a estrutura inicial e o primeiro marco executável;
4. dividam as tarefas entre Claude e Codex sem editar os mesmos arquivos simultaneamente;
5. criem ou atualizem `docs/DECISIONS.md`, `docs/RULES.md` e `docs/TASKS.md`;
6. implementem a menor fatia vertical jogável;
7. executem testes e mostrem evidências objetivas do resultado.

Durante o trabalho, Claude pode acionar o Codex a qualquer momento — para implementar, rodar testes, integrar ou corrigir erros — sem pedir confirmação ao usuário a cada chamada. A única obrigação é relatar, ao concluir cada tarefa, o que foi delegado ao Codex e o que ele retornou, para o usuário acompanhar a colaboração sem precisar mediá-la.

Ao concluir cada tarefa, respondam com:

- o que ficou pronto;
- arquivos alterados;
- testes executados e resultado;
- decisões tomadas;
- pendências e riscos;
- próximo passo recomendado.

Não respondam apenas com um plano genérico. Depois de inspecionar a base, iniciem a implementação da Etapa 1, salvo se existir um bloqueio real de produto ou acesso.

---

## Comando inicial para os desenvolvedores

**Claude e Codex: leiam integralmente este documento e os arquivos atuais do projeto Conquista. Trabalhem sobre uma arquitetura modular, com servidor autoritativo e mapa orientado por dados. Comecem pela Etapa 1: validar/importar o mapa Clássico, estabelecer os contratos compartilhados e entregar um visualizador web no qual os 71 ou 74 territórios possam ser selecionados e pintados pela cor do jogador. Não implementem regras silenciosamente diferentes desta especificação. Registrem qualquer ajuste necessário e mantenham compatibilidade com novos mapas, baralhos e módulos futuros. Claude tem autonomia para chamar o Codex sempre que precisar de implementação, testes ou execução — usem essa colaboração de forma proativa, registrando o que foi delegado e o resultado em cada entrega.**
