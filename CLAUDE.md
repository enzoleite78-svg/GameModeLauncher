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
- `src/main/index.ts` — janela (instância única), IPC com validação do remetente (`handle()`), monitor do jogo rodando (poll 2,5 s, fim confirmado por 2 leituras), modo captura (perfil temporário por padrão; `CAPTURE_REAL=1`, `CAPTURE_LARGE=1`).
- `src/main/steam.ts` + `vdf.ts` — leitura local da Steam, **sem API** (registro, `libraryfolders.vdf`, `appmanifest_*.acf`, `localconfig.vdf`, `loginusers.vdf`); scan marca `partial` quando algo falha. Lista de exclusões (Proton, runtimes, RetroArch, Wallpaper Engine...).
- `src/main/catalog.ts` — `userData/catalog.json` (v1, com `.bak`, gravação atômica em fila): biblioteca (com dono `steamId64`), favoritos/progresso, avatar, onboarding, seções da Home, tela cheia, movimento da Home, coleções, organização, artes escolhidas, backlog (notas, avaliação, guias, sessões por conta), chaves Steam e SteamGridDB criptografadas. Cada campo é validado na leitura e antes de gravar; catálogo incompatível abre em somente leitura.
- `src/main/steamKey.ts` — chaves da Steam Web API e da SteamGridDB via `safeStorage`; só o processo principal lê as chaves; a interface recebe só os 4 últimos caracteres.
- `src/main/gridArt.ts` + `artSelection.ts` — SteamGridDB (busca com `Authorization: Bearer`, imagens só de `cdn2.steamgriddb.com`, até 12 MB, cache em `imgcache/steamgriddb`); a interface escolhe por token, nunca por URL.
- `src/main/details.ts` — conquistas (Steam Web API, cabeçalho `x-webapi-key`) e trailer HLS (appdetails), cache de 6 h em `userData/game-details`.
- `src/main/images.ts` + `imageCache.ts` — protocolo `gameimg://steam/<appid>/<kind>`, `gameimg://avatar/self`, `gameimg://achievement/<appid>/<arquivo>`; cache em `userData/imgcache` com limite de 500 MB; falhas expiram em 10 min. O mesmo protocolo serve `gameimg://capture/<appid>/<arquivo>[?thumb=1]`, `gameimg://avatar/custom` e `gameimg://sound/<pack>/<som>`.
- `src/main/captures.ts` — F11 global só com jogo confirmado rodando (`armCapture`/`disarmCapture` em index.ts), PNG em `Imagens/Launcher/<jogo>/` (pasta-base nas Configurações), toast sem foco, miniaturas em `userData/capthumbs`, exclusão para a Lixeira.
- `src/main/avatar.ts`, `soundPacks.ts` — arquivos do usuário pelo diálogo nativo, limite de tamanho, bytes mágicos e cópia para `userData/avatar` e `userData/sounds`.
- `src/main/detailsView.ts` — aba Detalhes: `WebContentsView` com partição `persist:details`, sem Node/preload, permissões e downloads negados, só a mesma origem; o launcher mantém o foco.
- `src/preload/index.ts` — expõe `window.api` (tipos em `src/shared/types.ts`). Validação compartilhada em `src/shared/`: `preferences`, `collections`, `organization`, `artwork`, `backlog`, `userData`, `settings` (preferências da v0.4: acessibilidade, fluidez, OLED, áudio, haptics, site da aba Detalhes).
- `src/renderer/lib/nav.ts` — navegação espacial (`data-nav`, `data-nav-group`, `data-nav-key`, `data-nav-default`, `data-nav-layer`, `data-nav-up/down/left/right`), memória por tela (`enterScreen()`), `registerGridMove` para grades virtualizadas.
- `src/renderer/lib/input.ts` — gamepad, teclado e mouse → ações; **ignora entrada quando a janela não tem foco**.
- `src/renderer/lib/` — `settings.ts` (preferências, só mudam após gravar), `appearance.ts` (aplica no <html>: texto, contraste, movimento, fluidez, jogo rodando, OLED, pixel shift), `haptics.ts`, `avatar.ts`, `sound.ts` (packs), `color.ts`, `store.ts` (favoritos/progresso via catálogo, só muda após gravação confirmada), `format.ts`, `roulette.ts`, `homeMotion.ts` (Ken Burns), `organization.ts`.
- `src/renderer/screens/` — `Home` (seções configuráveis, coleções fixadas, roleta), `Library` (grade virtualizada, layouts, filtros, Coleções/Franquias/Ocultos), `GamePage` (trailer, conquistas, progresso, coleções, organizar, arte, notas, histórico, guias), `Setup` (onboarding e Configurações), `Details` (aba do site), `Retro` (prévia).
- `src/renderer/components/` — `Header`, `ui.tsx`, `Modal`, `Achievements`, `Trailer`, `Folders`, `Organization`, `ArtPicker`, `PersonalPanel`, `Roulette`, `Gallery` (capturas), `AvatarPicker`, `ProfilePanel`, `SettingRows`, `Rest` (escurecer/descanso).
- `retro3d/` — consoles e controles 3D procedurais (`consoleModels.js`) e galeria (`gallery.html`) para a v0.5; `.glb` do usuário em `retro3d/modelos/` nunca vão para o Git.
- `tests/` — `node --test --test-concurrency=1 tests/*.cjs` (tudo, inclusive interface; em paralelo os testes de interface disputam a instância única); após o build, `node tests/instance.cjs` e os testes de interface `node tests/<nome>-ui.cjs` (Electron com perfil temporário e controle simulado; suporte em `tests/electron-ui.cjs`).

## Estado atual (v0.4 — concluída)
Pronto: tudo da v0.3 mais capturas no F11 com galeria, avatar próprio e painel de perfil, aba Detalhes, acessibilidade (texto, contraste, movimento, repetição), perfis de fluidez com pausa durante o jogo, escurecer/modo descanso/pixel shift, volume, sound packs (3 próprios + do usuário) e vibração do controle.
**Teste físico pendente** (usuário fora de casa): controle real, JOGAR → fechar jogo → foco volta ao launcher, histórico da partida, tela cheia real, sons, chaves reais da Steam e da SteamGridDB; F11 durante um jogo real (toast, captura preta em tela cheia exclusiva), vibração no controle, diálogos de avatar e sound pack, um site real na aba Detalhes.

## Próximas versões
Roadmap completo em [`docs/roadmap.md`](docs/roadmap.md). A versão em andamento fica detalhada em `PLAN.md`.

## Decisões já tomadas (sobrepõem a especificação)
- Arquitetura: **Electron + React próprio, sem Playnite** (a especificação deixava em aberto, seção 2/7).
- Steam lida dos arquivos locais; APIs web só com chave do próprio usuário, guardada com `safeStorage`.
- Dados do usuário ficam em `userData/catalog.json` (o `localStorage` antigo é migrado uma única vez).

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
