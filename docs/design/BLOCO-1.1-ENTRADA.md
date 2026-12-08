# Bloco 1.1 — Entrada e sala

O fluxo organiza a chegada em três passos claros: identidade, decisão de sala e confirmação do lobby. A primeira tela reduz distrações para destacar apelido e avatar; a segunda equilibra criar e entrar sem favorecer uma ação por engano; a terceira confirma que o estado oficial mockado foi carregado, sem antecipar a grade completa do Bloco 1.2.

Os avatares usam monogramas abstratos próprios, evitando imagens proprietárias. Erros aparecem junto ao código, com `role="alert"`, linguagem orientada à recuperação e sem depender apenas da cor. Carregamentos desabilitam as duas ações concorrentes e mantêm o rótulo da operação em andamento.

Nesta fase não existe tráfego HTTP. O atraso curto é uma simulação visual local e todos os caminhos bem-sucedidos terminam no `mockLobbyState` publicado por `@conquista/shared`.
