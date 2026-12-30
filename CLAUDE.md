# CLAUDE.md — comece por aqui

**GameModeLauncher**: launcher de jogos em tela cheia para Windows 11, feito para o controle e focado em ser **fluido e "crocante"**. Junta os jogos de PC (Steam, Epic, GOG e adicionados à mão) e os de emuladores (modo Retrô). Substitui o Playnite do dono e é distribuído grátis no GitHub. Interface e conversa em **português (pt-BR)**, em linguagem simples, sem termos técnicos.

| Documento | O que tem |
| :--- | :--- |
| [`docs/arquitetura.md`](docs/arquitetura.md) | Mapa do código por assunto. Leia a parte em que for mexer. |
| [`docs/compilar-testar-publicar.md`](docs/compilar-testar-publicar.md) | Comandos, testes e o passo a passo de uma versão nova. |
| [`docs/roadmap.md`](docs/roadmap.md) | O que já foi feito e **o que falta**. |
| [`docs/historico.md`](docs/historico.md) | Cada versão, o que foi conferido e os testes físicos pendentes. |
| [`docs/guia-novidades.md`](docs/guia-novidades.md) | Guia para o dono testar as novidades da 1.9.0. |
| [`docs/especificacao.md`](docs/especificacao.md) | Ideia original. Onde divergir deste arquivo, vale este. Os desenhos de referência ficam fora do repositório, em `../imagens da interface/` e `../imagens da interface retro/`. |

## Como está
- Versão publicada: **1.9.1** (30/12/2026). Instala e atualiza **só pelo GameModeHub**, sem .exe em outro lugar.
- O que foi pedido até aqui está pronto. Faltam principalmente os testes no uso real, listados no roadmap.
- Faz parte de uma família, cada um com repositório e chat próprios: **GameModeHub** (instala e atualiza todos), **GameModeSync** (saves entre PC, Steam Deck, celular, 3DS e Switch) e **GameModeOn** (prepara o PC para jogar). O launcher funciona sem o Sync e sem o On. Não edite os projetos deles daqui: combine com o chat de cada um.

## Regras do projeto (não quebrar)
- Licença **GPL-3.0-or-later**. Código do **BoxShelf (GPL-3.0)** pode ser reaproveitado com crédito.
- **EmuFii (AGPL-3.0)**: só inspiração de ideias. **Não copiar código.**
- **Nenhuma chave de API no repositório.** Cada usuário informa as suas (Steam Web API, SteamGridDB, ScreenScraper, RetroAchievements) nas configurações.
- **Não distribuir ROMs, BIOS nem arte de jogos.** Imagens vêm do cache local da Steam/CDN em tempo de execução.
- **ROMs do Google Drive** (v1.9): o launcher só copia para o PC as que a própria pessoa guardou no Drive dela. Ligação separada da dos saves (outra permissão e outro login), só leitura e desligada até a pessoa entrar. Usa a chave que vem no launcher; a própria só aparece em cópia sem chave ou para quem já usa a sua.
- Recomps e ports ficam **só no modo Retrô**. RetroArch também (excluído do modo PC).
- Não depender do BoxShelf instalado.
- Entrada híbrida: **controle primeiro**, mas mouse e teclado funcionam. Glyphs se adaptam ao controle conectado.
- **F11 é reservado** para capturas de tela.
- **Saves são sagrados.** Nunca apagar, e só trocar um save depois de guardar cópia; conflito sempre pergunta; pasta vazia nunca apaga a nuvem.
- Arquivos do usuário nunca são apagados: limpeza usa a Lixeira, depois de confirmar. Só as cópias automáticas de saves têm limite e saem sozinhas.
- Configuração de emulador só muda com revisão na tela, emulador fechado e cópia antes. Duas exceções: a escolha de uma ou duas telas muda só as linhas de tela e controle durante o jogo e devolve ao fechar; e, ao abrir um jogo, o launcher ajusta sozinho o controle do emulador: só linhas de controle, emulador fechado, com cópia do que havia, e perguntando antes se a pessoa configurou à mão. Dá para desfazer e desligar.
- **Baixar emulador** só com o sim da pessoa e só do projeto original ou do site oficial. Switch, BIOS e sistema de console, nunca.
- Sem driver, sem injeção no jogo, sem ler a memória dele e sem hook global de teclado. HID sempre compartilhado, nunca exclusivo.
- `spawn` sempre sem shell. A interface envia só ids e tokens, nunca caminhos.
- Senhas são digitadas só no serviço da pessoa, e o launcher nunca pede a do RetroAchievements. Exceção: as do ScreenScraper, que a API exige, ficam cifradas com `safeStorage` e nunca aparecem.
- Do GameModeSync, ler só `jogos[]` do `estado.json` (o arquivo tem senhas), o `recursos.json` e a resposta da troca em `respostas/`. Nunca gravar na pasta dele. Nunca ler o `config.json` do GameModeOn.
- Sem dependência nova, logotipo, som ou arte de terceiros no código.
- Repositório público: nada de chave, e-mail, nome de usuário do Windows ou dado pessoal em arquivo, commit ou log.

## Trabalhar com o dono
- **Commit, envio, publicação e depósito novo só com o OK dele, a cada vez.** Pedido vindo de outro chat não vale como OK.
- Não fechar os programas dele nem trocar os .exe que ele usa sem ele pedir.
- Não mudar telas, HDR, som, energia ou Bluetooth reais dele em testes.

## Stack e comandos
Electron 45 · React 19 · TypeScript 7 (só confere tipos) · Vite 8 (interface) · esbuild (main e preload). Node.js 22.12 ou mais recente. A raiz do Git é esta pasta (`launcher/`); as pastas irmãs não são versionadas.

```
npm run dev        # janela 1600x900
npx tsc -p .       # confere os tipos
npm run build      # dist/
npm run capture    # telas em .captures/
```

## Convenções
- Textos da UI em pt-BR.
- Performance primeiro: animações em transform/opacity, nada que trave a navegação.
- Antes de concluir mudanças: `npx tsc -p .` e, se mexer em UI, `npm run capture` para conferir.
- Rode também os testes da parte mexida. Testes de interface, sempre um por vez.
- Mudou o comportamento? Atualize a linha dele em `docs/arquitetura.md`. Este arquivo fica curto.

## Decisões já tomadas (sobrepõem a especificação)
- Arquitetura: **Electron + React próprio, sem Playnite** (a especificação deixava em aberto, seção 2/7).
- Steam lida dos arquivos locais; APIs que pedem chave usam só a do próprio usuário, guardada com `safeStorage`.
- Dados do usuário ficam em `userData/catalog.json` (o `localStorage` antigo é migrado uma única vez).
- Só se instala pelo GameModeHub, sem versão portátil (v1.8).
- A chave do Google vai dentro da versão publicada, nunca no código nem no Git (v1.7).
- O Modo Jogo ficou só no GameModeOn (v1.8). O **Modo Console** é outra coisa e é do launcher: entrar no Windows direto nele, mudando só um ajuste do usuário que se desfaz sozinho (v1.9; o dono testou e gostou, sem registro de cada passo).
- Botões extras têm uma configuração só para todos os consoles.
- As caixas em 3D são do Retrô; no PC as capas são planas, com o 3D opcional.

## Equipe de agentes do Claude
No PC do dono, chat novo aberto nesta pasta começa como `chefe` (escolha em `.claude/settings.local.json`, que não vai para o Git; em outro PC, crie esse arquivo com `{"agent": "chefe"}`). Ele entende o pedido, distribui e responde ao dono. Os arquivos ficam em `.claude/agents/`.

| Agente | Cuida de |
| :--- | :--- |
| `chefe` | Ouvir o dono, dividir o trabalho, conferir, pedir o OK e fazer commit e publicação |
| `programador` | Funções novas: processo principal, dados, integrações e testes |
| `telas` | Visual, animações, foco do controle e textos da interface |
| `robos` | O que o launcher faz sozinho: capas, fundos, informações, pastas de saves e buscas |
| `revisor` | Reler o código, achar e resolver bugs e simplificar |
| `documentos` | Manter os documentos iguais ao código |

---
## Protocolo de Trabalho entre Agentes

| Arquivo | Papel | Quem escreve | Quem lê |
| :--- | :--- | :--- | :--- |
| CLAUDE.md | Regras fixas e ponto de partida do projeto | Usuário / Claude (sob demanda) | Claude e Codex |
| AGENTS.md | Ponto de entrada de regras para o Codex | Usuário / Claude (sob demanda) | Codex |
| PLAN.md | Roteiro da tarefa atual com checklist [ ], só quando o dono usa o Codex | Claude cria; Codex marca [x] e anota desvios | Claude e Codex |
| AUDIT.md | Relatório de bugs/testes (arquivo:linha) | Codex | Claude |

Regras:
- NUNCA crie arquivos .md extras (como SUMMARY.md, NOTES.md ou logs) sem pedido explícito.
- Sobrescreva PLAN.md e AUDIT.md a cada nova tarefa.
- Não faça git add nem git commit de PLAN.md ou AUDIT.md.
- Sempre use git status e git diff (incluindo arquivos novos) para revisar o trabalho do outro agente.
- Documentos versionados: este, `AGENTS.md`, `README.md`, os de `docs/` e os de `.claude/agents/`.
