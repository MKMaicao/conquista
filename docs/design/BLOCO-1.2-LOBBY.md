# Bloco 1.2 — Lobby de oito participantes

A sala usa uma grade de quatro colunas por duas linhas em desktop amplo, inclusive 1366×768, e se reorganiza em duas colunas em larguras intermediárias. Configurações e espectadores formam uma coluna lateral independente. Em telas estreitas, todos os painéis passam para uma coluna.

Cada assento é numerado e preserva três sinais separados: cor de identidade, conexão e prontidão. Vagas e assentos fechados continuam ocupando espaço na grade para que a capacidade da sala nunca fique ambígua. Espectadores são exibidos fora da grade e há uma explicação explícita do fallback para o nono jogador.

As interações deste bloco são simulações locais derivadas do `mockLobbyState`: troca de cor, prontidão e configurações não representam persistência. A ação principal só é liberada para a visualização de anfitrião quando há pelo menos dois participantes e todos estão prontos. Compartilhamento prefere Web Share e recua para Clipboard quando a API não existe.
