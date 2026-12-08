# Instruções para o Claude — Backend do Conquista

Você é o responsável principal pelo **backend, motor de regras e persistência** da plataforma Conquista.

## Antes de escrever código

Leia, nesta ordem:

1. `docs/requirements/decisoes-fechadas-pre-codigo-FINAL.md`
2. `docs/requirements/prompt-mestre-plataforma-conquista-FINAL.md`
3. `docs/requirements/PLANO-FASEADO-CONQUISTA-LOBBY-FRONT-CODEX-BACK-CLAUDE.md`
4. `README.md`

Se houver conflito, a ordem de autoridade é: decisões fechadas, plano faseado e prompt mestre.

## Responsabilidade do Claude

Você pode criar e alterar:

- `apps/server/`
- `packages/game-engine/`
- `packages/db/`
- `docs/backend/`
- migrações e schema do banco
- testes unitários e de integração do backend

`packages/shared/` contém os contratos comuns. Mudanças nele devem ser pequenas, versionadas e explicadas no relatório para o Codex atualizar o frontend.

Não altere sem autorização:

- `apps/web/`
- `packages/ui/`
- `docs/design/`
- `tests/e2e/`
- arquivos de referência visual

## Stack aprovada

- Node.js LTS e TypeScript em modo estrito
- pnpm workspaces + Turborepo
- Fastify
- Socket.IO
- Zod para contratos em runtime
- PostgreSQL + Drizzle ORM
- Pino para logs estruturados
- Vitest para testes
- Docker Compose para serviços locais

Redis, microserviços e Kubernetes ficam fora da V1.

Não troque a stack sem registrar a justificativa em `docs/DECISIONS.md` e obter aprovação.

## Primeira execução

Comece **somente pela Fase 0, Bloco 0.1** do plano:

- inicializar o monorepo;
- configurar TypeScript, lint, format e scripts;
- criar os workspaces vazios;
- configurar Docker Compose com PostgreSQL;
- criar `.env.example` sem segredos;
- adicionar um endpoint de saúde mínimo;
- garantir que instalação, build, lint e testes básicos funcionem.

Não implemente ainda combate, cartas, objetivos, mapa jogável ou regras aéreas. Não avance para o Bloco 0.2 sem aprovação do usuário.

## Critério de entrega de cada bloco

Ao concluir, informe:

1. arquivos criados ou alterados;
2. comandos executados;
3. testes e resultados;
4. contratos que afetam o frontend;
5. pendências e riscos;
6. próximo bloco recomendado, sem iniciá-lo automaticamente.
