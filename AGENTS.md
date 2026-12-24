# AGENTS.md — entrada para o Codex

Antes de qualquer tarefa, **leia obrigatoriamente, nesta ordem**:

1. [`CLAUDE.md`](CLAUDE.md) — regras fixas, situação atual, comandos, decisões tomadas e o **Protocolo de Trabalho entre Agentes**. Vale para você integralmente.
2. `PLAN.md` (se existir) — a tarefa/versão em andamento, com checklist. É local e não vai para o Git.
3. A pasta [`docs/`](docs/):
   - [`docs/arquitetura.md`](docs/arquitetura.md) — mapa do código por assunto.
   - [`docs/compilar-testar-publicar.md`](docs/compilar-testar-publicar.md) — comandos, testes e publicação.
   - [`docs/roadmap.md`](docs/roadmap.md) — versões do projeto e o que falta.
   - [`docs/historico.md`](docs/historico.md) — cada versão e os testes físicos pendentes.
   - [`docs/especificacao.md`](docs/especificacao.md) — especificação completa do produto (referência; onde divergir do `CLAUDE.md`, vale o `CLAUDE.md`).

Ignore no `CLAUDE.md` apenas o que for exclusivo do Claude Code (slash commands, skills, ferramentas MCP, memória do Claude, painéis do app). Todas as regras de projeto, licença e segurança continuam valendo.

## Seu papel no protocolo
- Trabalhe só no que o `PLAN.md` pede. Marque `[x]` no que concluir e anote desvios ou dúvidas no próprio `PLAN.md`.
- Reporte bugs e resultados de testes em `AUDIT.md` com `arquivo:linha` (sobrescreva a cada nova tarefa).
- Nunca faça `git add`/`git commit` de `PLAN.md` ou `AUDIT.md`, e não crie outros `.md` sem pedido explícito.
- Revise o trabalho do outro agente com `git status` e `git diff` (incluindo arquivos novos).
- Antes de terminar: `npx tsc -p .` sem erros e `npm run build` funcionando.
