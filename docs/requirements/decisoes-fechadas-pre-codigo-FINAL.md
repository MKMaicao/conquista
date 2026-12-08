# Conquista — decisões fechadas antes do código (versão final consolidada)

Data: 14/09/2026

Este arquivo substitui integralmente as versões anteriores (Revisão 1 e Revisão 2) e incorpora a Revisão 3. Onde houver qualquer diferença entre este texto e um documento antigo, **este texto vale**. Claude e Codex devem tratar as decisões abaixo como regras oficiais da V1.

## 1. Reforços e oito jogadores

- Padrão mantido: `max(3, floor(territórios / 3))`.
- Constantes configuráveis: `MIN_BASE_REINFORCEMENTS = 3` e `TERRITORIES_PER_REINFORCEMENT = 3`.
- Não haverá bônus automático apenas por existir 7 ou 8 jogadores.
- O lançamento público depende de playtests/simulações com 2, 4, 6 e 8 participantes.
- Se houver lentidão, alterar o ruleset, nunca a função central do motor.

## 2. Troca de cartas

- O mapa Clássico usa progressão global: 4, 6, 8, 10, 12, 15, 20, 25, 30...
- Depois de 15, cada troca acrescenta 5.
- A posição da sequência (`tradeIndex`) é única para a partida e avança com a troca de qualquer jogador.
- O motor continuará aceitando política fixa em mapas futuros, mas 6 fixo não é o padrão do Clássico.
- Carta normal/aérea só nasce de conquista de território. Nenhum outro evento (reforço, troca, avanço de fase, tempo de jogo) concede carta.

## 3. Regra `territórios iniciais + 10`

- Ajusta apenas metas de total controlado e tamanho total do bloco conectado.
- Não altera sub-requisitos de continentes, territórios externos, tropas, fortalezas, capitais ou voos.
- Ajustadas: M07; total de M08, M10, M12, M13, M14, M15 e M16; bloco de M11; alternativa de M09.
- Não ajustadas: M01–M06, objetivo principal de M09 e os sub-requisitos de todas as cartas.

## 4. Fortaleza

- Cada fortaleza cancela uma baixa de defesa terrestre por turno adversário completo.
- Ataques repetidos pelo mesmo adversário no mesmo turno não renovam a proteção.
- A proteção volta quando começar o turno de outro adversário.
- Chave lógica: `territoryId + attackingTurnId`.

## 5. Defesa automática (jogador AFK ou ABANDONED)

- Quando um território de um jogador `AFK` ou `ABANDONED` é atacado, o servidor joga a defesa sozinho, sem esperar confirmação.
- Sempre o máximo de dados permitido: `dadosDefesa = min(3, tropasNoTerritorio)`.
- Exemplos: 1 tropa → 1 dado; 2 tropas → 2 dados; 3 ou mais tropas → 3 dados.

## 6. Timeout e o que acontece quando o jogador vira AFK

Quando o cronômetro do turno expira, o servidor marca o jogador como `AFK` e encerra o restante do turno imediatamente:

- ações já confirmadas antes do timeout continuam valendo;
- o restante do turno é encerrado;
- reforços pendentes **não são colocados — são perdidos** (não há redistribuição automática);
- **não há troca de cartas**, nem mesmo a obrigatória com cinco ou mais cartas;
- não constrói fortaleza;
- não usa operação aérea;
- não inicia novos ataques;
- não remaneja;
- como toda carta só vem de conquista (decisão 2), e o jogador AFK não ataca, ele não ganha carta nenhuma naquele turno;
- Dominação sustentada e o objetivo secreto continuam sendo verificados automaticamente;
- nos turnos seguintes, enquanto continuar AFK, a vez é passada imediatamente, sem esperar o cronômetro de novo, com a mesma resolução e as mesmas verificações de Dominação/objetivo a cada turno pulado.

Cronômetro: preparação/capital 120 segundos por padrão; turno normal 180 segundos recomendados, configurável na sala. É um único relógio por turno (não um por fase); uma ação válida não o reinicia.

**Esta decisão substitui qualquer redação anterior que falasse em "distribuir automaticamente os reforços restantes" ou "realizar a troca obrigatória usando o primeiro conjunto válido" durante um turno normal. Essa distribuição/troca automática NÃO acontece mais fora da exceção da preparação (decisão 7).**

## 7. Exceção: preparação da partida

A distribuição inicial e a seleção de capital não podem travar a partida — são as duas únicas fases em que a regra de "reforço perdido" da decisão 6 não se aplica:

- **Distribuição inicial:** se o jogador estiver AFK nessa etapa, o servidor distribui automaticamente a reserva dele nos territórios próprios com menos tropas, empatando pela ordem estável de ID.
- **Seleção de capital:** se o jogador estiver AFK nessa etapa, o servidor escolhe automaticamente o território próprio com mais tropas, empatando pela ordem estável de ID.

Fora dessas duas fases, vale sempre a decisão 6.

## 8. Força aérea interrompida por AFK

Se o jogador ficar AFK com uma força aérea em missão (bombardeio) e a decisão de continuar rolando ou retirar ainda estiver pendente, a operação é considerada **retirada automaticamente**: os sobreviventes até a última rolagem já confirmada retornam à origem, sem nova rolagem.

## 9. Reconexão, desistência e abandono

- Desconexão e AFK permitem reconexão a qualquer momento, mesmo depois de várias rodadas. Não existe limite de turnos AFK e AFK nunca causa abandono automático.
- Se ainda houver tempo no turno atual, o jogador reconectado retoma o controle imediatamente; se o turno já acabou automaticamente, volta a agir no próximo.
- Somente clicar e confirmar **Desistir da partida** gera `ABANDONED` irreversível. Fechar a aba, perder a conexão ou ficar AFK nunca equivale a desistir.
- Territórios permanecem sob a cor do jogador `ABANDONED`, sem receber novos reforços ou ações. Eles continuam defendendo com dados automáticos (decisão 5) e podem ser conquistados normalmente.
- O congelamento de territórios e o descarte de cartas aplicam-se apenas à desistência confirmada.
- **Um jogador `ABANDONED` continua contando como adversário vivo para a condição de vitória "eliminar todos os adversários" até que seu último território seja conquistado.** Abandonar a partida não é, por si só, uma forma de eliminação — a eliminação só ocorre quando o último território cai, exatamente como para qualquer outro jogador.
- M09 continua apontando o alvo abandonado até seu último território ser conquistado: se o dono da missão fizer essa conquista, cumpre M09; se outro jogador o fizer, aplica-se a alternativa da carta.
- Bot assumindo o jogador fica para uma versão futura.

## 10. Stack oficial

- pnpm workspaces + Turborepo.
- TypeScript estrito.
- Next.js + React.
- SVG + D3 para o mapa.
- Zustand + TanStack Query no cliente.
- Zod para contratos compartilhados.
- Fastify + Socket.IO no servidor.
- PostgreSQL + Drizzle ORM.
- Vitest + Playwright.
- ESLint + Prettier + CI.
- Redis fora da V1.

Qualquer alteração dessas escolhas deve ser registrada em `docs/DECISIONS.md` antes da implementação.

## 11. Colaboração Claude ↔ Codex

- Claude tem autonomia para acionar o Codex sempre que precisar de implementação, testes, execução local ou correção de erros, sem pedir aprovação prévia do usuário a cada chamada.
- Essa divisão de trabalho (Claude cuida de arquitetura, regras, documentação e consistência; Codex cuida de implementação, integração, testes e execução) já está aprovada como forma padrão de operar no projeto.
- A cada tarefa concluída, registrar o que foi delegado ao Codex e o que ele retornou, para o usuário acompanhar a colaboração sem precisar mediar cada chamada.

---

Este documento, junto com `prompt-mestre-plataforma-conquista-FINAL.md`, é a fonte única da verdade para começar a Etapa 1. Qualquer regra de jogo não coberta aqui volta a valer como está no prompt mestre; qualquer conflito entre os dois documentos deve ser tratado como bug de documentação e corrigido antes de programar sobre ele.
