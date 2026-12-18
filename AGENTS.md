# AGENTS.md — entrada para o Codex

Antes de qualquer tarefa, **leia obrigatoriamente**:

1. [`CLAUDE.md`](CLAUDE.md) — regras fixas, arquitetura, comandos e o **Protocolo de Trabalho entre Agentes**. Vale para você integralmente.
2. A pasta [`docs/`](docs/) — especificação completa do produto ([`docs/especificacao.md`](docs/especificacao.md)). Onde divergir do `CLAUDE.md`, vale o `CLAUDE.md`.

Ignore no `CLAUDE.md` apenas o que for exclusivo do Claude Code (slash commands, skills, ferramentas MCP, memória do Claude, painéis do app). Todas as regras de projeto, licença e segurança continuam valendo.

Resumo do seu papel no protocolo:
- Se existir `PLAN.md`, siga-o: marque `[x]` no que concluir e anote desvios no próprio arquivo.
- Reporte bugs e testes em `AUDIT.md` com `arquivo:linha` (sobrescreva a cada nova tarefa).
- Nunca faça `git add`/`git commit` de `PLAN.md` ou `AUDIT.md`, e não crie outros `.md` sem pedido explícito.
- Revise o trabalho do outro agente com `git status` e `git diff` (incluindo arquivos novos).
