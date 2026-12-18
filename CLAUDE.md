# CLAUDE.md — regras e arquitetura do projeto

Launcher de jogos Big Picture para Windows (substituto pessoal do Playnite), focado em ser **fluido e "crocante"**. Distribuído grátis no GitHub. Idioma da UI e do dono: **português (pt-BR)**.

Especificação completa: [`docs/especificacao.md`](docs/especificacao.md). Roadmap: [`docs/roadmap.md`](docs/roadmap.md). Mockups (fora do repositório, podem não existir no seu ambiente): `../imagens da interface/` (modo PC) e `../imagens da interface retro/` (modo Retrô).

Ambiente: Windows 11, Steam instalada. Repositório Git = esta pasta (`launcher/`); as pastas irmãs não são versionadas.

## Regras do projeto (não quebrar)
- Licença **GPL-3.0-or-later**. Código do **BoxShelf (GPL-3.0)** pode ser reaproveitado com crédito.
- **EmuFii (AGPL-3.0)**: só inspiração de ideias. **Não copiar código.**
- **Nenhuma chave de API no repositório.** Cada usuário informa as suas (Steam Web API, SteamGridDB, ScreenScraper) nas configurações.
- **Não distribuir ROMs, BIOS nem arte de jogos.** Imagens vêm do cache local da Steam/CDN em tempo de execução.
- Recomps e ports ficam **só no modo Retrô**. RetroArch também (excluído do modo PC).
- Não depender do BoxShelf instalado.
- Entrada híbrida: **controle primeiro**, mas mouse e teclado funcionam. Glyphs se adaptam ao controle conectado.
- **F11 é reservado** para capturas de tela.

## Stack e comandos
Electron 45 · React 19 · TypeScript 7 (só typecheck) · Vite 8 (renderer) · esbuild (main/preload → CJS). Requer Node 22+.

Rode sempre dentro de `launcher/` (raiz do Git):
```
npm install
npm run dev        # janela 1600x900
npm run dev:full   # tela cheia
npm run build      # dist/
npx tsc -p .       # typecheck
npm run capture    # screenshots offscreen em .captures/ (CAPTURE_STEPS=home,library,game,retro,move-down-right)
```

## Estrutura
- `src/main/steam.ts` — lê a Steam localmente, **sem API**: registro (SteamPath, RunningAppID), `libraryfolders.vdf`, `appmanifest_*.acf`, `localconfig.vdf` (tempo jogado / último jogo), `loginusers.vdf` (perfil). Lista de exclusões (Proton, runtimes, RetroArch, Wallpaper Engine...).
- `src/main/vdf.ts` — parser KeyValues.
- `src/main/images.ts` — protocolo `gameimg://steam/<appid>/<capsule|hero|logo|header>` e `gameimg://avatar/self`, com cache em disco (userData/imgcache). Capsule prefere CDN (600x900); o resto prefere `appcache/librarycache`.
- `src/main/index.ts` — janela, IPC (`library:get/refresh`, `game:launch` via `steam://rungameid`, `steam:open`), monitor do jogo rodando (poll 2,5 s; ao fechar, reescaneia e refoca a janela), modo captura.
- `src/preload/index.ts` — expõe `window.api` (tipos em `src/shared/types.ts`).
- `src/renderer/lib/nav.ts` — navegação espacial. Elementos focáveis têm `data-nav`; extras: `data-nav-group`, `data-nav-key`, `data-nav-default`, `data-nav-layer`, `data-nav-up/down/left/right` (caminho forçado). Memória de foco por tela via `enterScreen()`.
- `src/renderer/lib/input.ts` — gamepad (Gamepad API), teclado, mouse → ações (`up/down/left/right/accept/back/lb/rb/x/y/start/select`). Teclado: setas, Enter/Espaço, Esc/Backspace, Q/E, F, X, M, Tab.
- `src/renderer/lib/` — `sound.ts` (WebAudio), `color.ts` (cor dominante da capa → brilho do foco), `store.ts` (favoritos/progresso em localStorage), `format.ts`.
- `src/renderer/screens/` — `Home`, `Library`, `GamePage`, `Retro` (prévia).
- `src/renderer/components/` — `Header`, `ui.tsx` (GameCard, Backdrop, Hints, Glyph, Toasts...).
- `src/renderer/styles.css` — tema inteiro (vidro escuro no PC; tema claro pastel no Retrô).

## Estado atual (v0.1 protótipo)
Pronto: modo PC com Home, Biblioteca (filtros/ordem/busca), Página do jogo (favorito, progresso), detecção de jogo rodando, glyphs, sons, prévia do Retrô. Git local inicializado.
Não testado ainda: controle físico, iniciar jogo pelo JOGAR, sons, tela cheia real.

## Próximas versões
Roadmap completo em [`docs/roadmap.md`](docs/roadmap.md) (v0.2 → v1.x). A versão em andamento fica detalhada em `PLAN.md`.

## Decisões já tomadas (sobrepõem a especificação)
- Arquitetura: **Electron + React próprio, sem Playnite** (a especificação deixava em aberto, seção 2/7).
- Steam lida dos arquivos locais; APIs web só com chave do próprio usuário.
- Dados do usuário (favoritos, progresso) hoje ficam em `localStorage` (`user-data-v1`) — será migrado para catálogo persistente na v0.2.

## Convenções
- Textos da UI em pt-BR.
- Performance primeiro: animações em transform/opacity, nada que trave a navegação.
- Antes de concluir mudanças: `npx tsc -p .` e, se mexer em UI, `npm run capture` para conferir.

---
## Protocolo de Trabalho entre Agentes

| Arquivo | Papel | Quem escreve | Quem lê |
| :--- | :--- | :--- | :--- |
| CLAUDE.md | Regras fixas e arquitetura do projeto | Usuário / Claude (sob demanda) | Claude e Codex |
| AGENTS.md | Ponto de entrada de regras para o Codex | Usuário / Claude (sob demanda) | Codex |
| PLAN.md | Roteiro da tarefa atual com checklist [ ] | Claude cria; Codex marca [x] e anota desvios | Claude e Codex |
| AUDIT.md | Relatório de bugs/testes (arquivo:linha) | Codex | Claude |

Regras:
- NUNCA crie arquivos .md extras (como SUMMARY.md, NOTES.md ou logs) sem pedido explícito.
- Sobrescreva PLAN.md e AUDIT.md a cada nova tarefa.
- Não faça git add nem git commit de PLAN.md ou AUDIT.md.
- Sempre use git status e git diff (incluindo arquivos novos) para revisar o trabalho do outro agente.
---
