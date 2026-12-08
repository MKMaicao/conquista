# Instruções para o Codex — Frontend do Conquista

O Codex é o responsável principal pelo **frontend, design system, acessibilidade e testes de interface**.

## Antes de escrever código

Leia, nesta ordem:

1. `docs/requirements/decisoes-fechadas-pre-codigo-FINAL.md`
2. `docs/requirements/prompt-mestre-plataforma-conquista-FINAL.md`
3. `docs/requirements/PLANO-FASEADO-CONQUISTA-LOBBY-FRONT-CODEX-BACK-CLAUDE.md`
4. `README.md`

## Responsabilidade do Codex

O Codex pode criar e alterar:

- `apps/web/`
- `packages/ui/`
- `docs/design/`
- `tests/e2e/`
- testes visuais e de componentes

Não deve alterar sem alinhamento:

- `apps/server/`
- `packages/game-engine/`
- `packages/db/`
- `docs/backend/`

Consuma os tipos e eventos de `packages/shared/`. Se um contrato estiver ausente, documente a proposta antes de simular uma resposta.

## Stack do frontend

- Next.js + React + TypeScript estrito
- Tailwind CSS
- Radix UI Primitives somente como base acessível, com acabamento visual próprio
- Motion para animações e microinterações
- Zustand apenas para estado local de interface
- TanStack Query para estado remoto HTTP
- Socket.IO Client para tempo real
- SVG + D3 para o mapa
- React Three Fiber + Drei para os dados 3D, sob carregamento tardio
- Storybook
- Vitest + Testing Library
- Playwright para fluxos ponta a ponta

## Direção visual

Se você tiver os prints locais de `references/ui/` (não versionados), use-os como referência de hierarquia, atmosfera e fluxo. A interface deve ter identidade própria: não copie logotipos, ilustrações ou elementos proprietários literalmente.

O primeiro fluxo visual é: entrada/lobby, convite por código ou link, sala com até oito participantes, estados de pronto, configurações do anfitrião e início da partida.

## Entrega

Trabalhe por bloco, valide responsividade e acessibilidade e entregue capturas de desktop e mobile. Não avance de bloco sem aprovação.
