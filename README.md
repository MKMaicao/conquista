# Conquista

Jogo de estratégia por turnos no navegador: de 2 a 8 jogadores dividem um mapa-múndi de 74
territórios, reforçam suas fronteiras, atacam vizinhos nos dados e correm atrás de um objetivo
secreto. Feito para jogar com os amigos, cada um no seu computador, sem instalar nada.

![Ataque no tabuleiro](docs/design/reviews/fase-8-redesign-global/iteracao-8-3-ataque/02-impacto.png)

## Como se joga

1. **Sala.** Alguém cria a sala, escolhe o mapa e manda o link. Cada jogador entra com um
   apelido, pega uma cor e marca "pronto".
2. **Início.** O servidor sorteia a ordem dos turnos, divide os territórios e entrega a cada um
   um **objetivo secreto** (dominar continentes, ter N territórios, eliminar um rival...).
3. **Turno.** Cada turno tem três fases:
   - **Reforço:** você recebe `max(3, territórios ÷ 3)` tropas, mais o bônus de cada região que
     controla inteira, e as distribui pelos seus territórios.
   - **Ataque:** escolha um território seu com 2 ou mais tropas e um vizinho inimigo. Ataque
     quantas vezes quiser (veja [Os dados](#os-dados)).
   - **Remanejamento:** mova tropas entre territórios seus, sempre deixando 1 em cada.
4. **Cartas.** Quem conquista pelo menos um território no turno ganha uma carta. Três cartas
   iguais ou uma de cada símbolo viram tropas extras: 4, 6, 8, 10, 12, 15 e depois +5 a cada
   troca da partida. Com 5 cartas na mão a troca é obrigatória.
5. **Vitória.** Vence quem cumprir o próprio objetivo primeiro.

O turno tem tempo. Quem cai da conexão pode voltar para a mesma partida, e quem fica ausente
tem a defesa e o fim de turno resolvidos pelo servidor.

## Os dados

Todo sorteio acontece no servidor; o navegador só mostra o resultado.

- **Quantos dados.** O atacante rola `mín(3, tropas na origem − 1)`: a tropa que fica para
  guardar a origem não luta. O defensor rola `mín(3, tropas no alvo)`. Nesta versão os dois
  lados sempre usam o máximo permitido.
- **Comparação.** Os dados de cada lado são ordenados do maior para o menor e comparados em
  pares: maior com maior, segundo com segundo. Em cada par, quem tirou menos perde 1 tropa.
- **Empate é da defesa.** Se o par empata, o atacante perde.
- **Dados sobrando não contam.** 3 dados contra 1 é um único par: só o maior de cada lado.
- **Conquista.** Se o alvo fica com 0 tropas, ele é seu. Você escolhe quantas tropas avançam:
  de 1 a 4, sempre deixando ao menos 1 na origem.

Exemplo: atacante tira 6-4-2, defensor tira 5-4. Pares: 6×5 (defensor perde) e 4×4 (empate,
atacante perde). Resultado: −1 para cada lado; o 2 não entra.

Chances por rolagem, calculadas sobre todas as combinações possíveis:

| Atacante × defensor | Atacante perde tudo | Dividido          | Defensor perde tudo | Média de baixas (atq / def) |
| ------------------- | ------------------- | ----------------- | ------------------- | --------------------------- |
| 1 × 1               | 58,3%               | —                 | 41,7%               | 0,58 / 0,42                 |
| 1 × 2               | 74,5%               | —                 | 25,5%               | 0,75 / 0,25                 |
| 1 × 3               | 82,6%               | —                 | 17,4%               | 0,83 / 0,17                 |
| 2 × 1               | 42,1%               | —                 | 57,9%               | 0,42 / 0,58                 |
| 2 × 2               | 44,8%               | 32,4%             | 22,8%               | 1,22 / 0,78                 |
| 2 × 3               | 61,9%               | 25,5%             | 12,6%               | 1,49 / 0,51                 |
| 3 × 1               | 34,0%               | —                 | 66,0%               | 0,34 / 0,66                 |
| 3 × 2               | 29,3%               | 33,6%             | 37,2%               | 0,92 / 1,08                 |
| 3 × 3               | 38,3%               | 26,5% + 21,5% (*) | 13,8%               | 1,89 / 1,11                 |

(*) Em 3 × 3, "dividido" é atacante −2/defensor −1 (26,5%) ou atacante −1/defensor −2 (21,5%).

Na prática: contra 1 tropa, 2 ou 3 dados levam vantagem. Quando o defensor tem 2 dados ou mais,
o único confronto a favor do atacante é **3 × 2**. Como o defensor sempre rola até 3, atacar um
território bem guardado custa caro: junte tropas antes. A regra fica em
[`packages/game-engine/src/dice.ts`](packages/game-engine/src/dice.ts).

## Rodando na sua máquina

Precisa de **Node.js 20+**, **pnpm 10** (`corepack enable` resolve) e **Docker** para o
PostgreSQL.

```bash
pnpm install
cp .env.example .env          # troque COOKIE_SECRET por um valor aleatório
docker compose up -d          # PostgreSQL na porta 5433
pnpm --filter @conquista/db db:migrate
pnpm dev                      # servidor em :3001, jogo em http://localhost:3000
```

Para testar com várias pessoas, abra janelas anônimas diferentes: cada uma é um jogador.

## Comandos

| Comando                                  | O que faz                                             |
| ---------------------------------------- | ----------------------------------------------------- |
| `pnpm dev`                               | Servidor e web em modo de desenvolvimento             |
| `pnpm build`                             | Build de todos os pacotes                             |
| `pnpm test`                              | Testes unitários e de integração (Vitest)             |
| `pnpm lint` / `pnpm typecheck`           | ESLint e TypeScript                                   |
| `pnpm format`                            | Prettier                                              |
| `cd apps/web && npx playwright test`     | Testes ponta a ponta (com servidor e banco no ar)     |

Nos testes ponta a ponta muitos jogadores entram do mesmo IP; use `DISABLE_RATE_LIMIT=true` no
`.env` (só em desenvolvimento, o servidor recusa essa opção em produção).

## Estrutura

```text
apps/
  server/        Fastify + Socket.IO: salas, partidas, turnos, reconexão
  web/           Next.js: lobby, sala da partida, mapa (D3)
packages/
  game-engine/   Regras puras: dados, reforços, conquista, cartas, objetivos
  shared/        Contratos (Zod) entre servidor e navegador
  db/            Schema Drizzle e migrações do PostgreSQL
  map-schema/    Formato e validação dos mapas
  ui/            Componentes e tokens visuais
content/maps/    Mapa clássico: territórios, regiões e conexões
tests/e2e/       Playwright
docs/            Decisões, tarefas, requisitos e evidências de design
```

O servidor é a única fonte da verdade: valida cada ação, sorteia tudo e guarda o estado no
banco. O navegador nunca decide resultado.

## Contribuindo

- Leia [`docs/DECISIONS.md`](docs/DECISIONS.md) antes de mexer em regra ou contrato.
- Mudança de regra vai em `packages/game-engine` com teste; mudança de contrato vai em
  `packages/shared` e precisa atualizar servidor e web juntos.
- Antes do PR: `pnpm lint && pnpm typecheck && pnpm test`.

## Sobre o projeto

Conquista é um projeto independente, com nome, mapa, arte e efeitos próprios. Ele não usa
marcas, imagens, ícones ou sons de outros jogos de tabuleiro e não tem vínculo com seus
fabricantes.

Código sob a licença [MIT](LICENSE).
