# Interface e temas

O script public/theme.js aplica as preferências antes do React. Os tokens de src/styles/tokens.css usam color-scheme, seletores de tema e prefers-color-scheme para os modos claro, escuro e automático. As paletas areia, violeta, azul, verde, vinho, laranja e rosa compartilham a hierarquia de fundo, superfície, elevação, borda e texto. A elevação clara deriva da cor de superfície. Preserve os tokens ao criar componentes.

A navegação principal mantém os destinos frequentes. O menu Mais separa produtividade e conta. O painel exibe quatro indicadores agregados e expande atividade e permissões sob demanda. Contas habilitadas representam contas sem suspensão, não usuários online. Solicitações abertas incluem as que estão em análise. A central de segurança mostra sessões e expande configuração e histórico.

## Verificação visual pendente

Testar a 320, 375, 768, 1024 e 1440 px, com zoom, teclado, foco visível, movimento reduzido, temas, mensagens longas e nomes extensos. Conferir login, MFA, agenda, configurações, perfil, segurança e painel por cargo. Validar ausência de rolagem lateral e acesso ao último item com teclado móvel. Conferir estados selecionado, hover, desabilitado, erro e os gráficos. A suíte de contraste cobre textos primário e secundário sobre três fundos nos dois modos de cada paleta. Não comprova o contraste de todos os componentes renderizados.
