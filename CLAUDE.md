# CLAUDE.md — regras e arquitetura do projeto

Launcher de jogos Big Picture para Windows (substituto pessoal do Playnite), focado em ser **fluido e "crocante"**. Distribuído grátis no GitHub. Idioma da UI e do dono: **português (pt-BR)**.

Especificação completa: [`docs/especificacao.md`](docs/especificacao.md). Roadmap: [`docs/roadmap.md`](docs/roadmap.md). Mockups (fora do repositório, podem não existir no seu ambiente): `../imagens da interface/` (modo PC) e `../imagens da interface retro/` (modo Retrô).

Ambiente: Windows 11, Steam instalada. Repositório Git = esta pasta (`launcher/`); as pastas irmãs não são versionadas.

## Regras do projeto (não quebrar)
- Licença **GPL-3.0-or-later**. Código do **BoxShelf (GPL-3.0)** pode ser reaproveitado com crédito.
- **EmuFii (AGPL-3.0)**: só inspiração de ideias. **Não copiar código.**
- **Nenhuma chave de API no repositório.** Cada usuário informa as suas (Steam Web API, SteamGridDB, ScreenScraper, RetroAchievements) nas configurações.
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
npm run capture    # screenshots offscreen em .captures/ (CAPTURE_STEPS=home,library,game,retro,move-down-right; CAPTURE_PORTRAIT=1 = 1080×1920)
```

## Estrutura
- `src/main/index.ts` — janela (instância única), IPC com validação do remetente (`handle()`), monitor do jogo rodando (poll 2,5 s, fim confirmado por 2 leituras), modo captura (perfil temporário por padrão; `CAPTURE_REAL=1`, `CAPTURE_LARGE=1`).
- `src/main/steam.ts` + `vdf.ts` — leitura local da Steam, **sem API** (registro, `libraryfolders.vdf`, `appmanifest_*.acf`, `localconfig.vdf`, `loginusers.vdf`); scan marca `partial` quando algo falha. Lista de exclusões (Proton, runtimes, RetroArch, Wallpaper Engine...).
- `src/main/catalog.ts` — `userData/catalog.json` (v1, com `.bak`, gravação atômica em fila): biblioteca (com dono `steamId64`), favoritos/progresso, avatar, onboarding, seções da Home, tela cheia, movimento da Home, coleções, organização, artes escolhidas, backlog (notas, avaliação, guias, sessões por conta), chaves Steam e SteamGridDB criptografadas. Cada campo é validado na leitura e antes de gravar; catálogo incompatível abre em somente leitura.
- `src/main/steamKey.ts` — credenciais dos quatro provedores via `safeStorage`, lidas só pelo processo principal. Steam e SteamGridDB mostram o sufixo da chave, ScreenScraper mascara as senhas e RetroAchievements mostra só o sufixo do usuário.
- `src/main/gridArt.ts` + `artSelection.ts` — SteamGridDB (busca com `Authorization: Bearer`, imagens só de `cdn2.steamgriddb.com`, até 12 MB, cache em `imgcache/steamgriddb`); a interface escolhe por token, nunca por URL.
- `src/main/details.ts` — conquistas (Steam Web API, cabeçalho `x-webapi-key`) e trailer HLS (appdetails), cache de 6 h em `userData/game-details`.
- `src/main/images.ts` + `imageCache.ts` — protocolo `gameimg://steam/<appid>/<kind>`, `gameimg://avatar/self`, `gameimg://achievement/<appid>/<arquivo>`; cache em `userData/imgcache` com limite de 500 MB; falhas expiram em 10 min. O mesmo protocolo serve `gameimg://capture/<appid>/<arquivo>[?thumb=1]`, `gameimg://avatar/custom` e `gameimg://sound/<pack>/<som>`.
- `src/main/captures.ts` — F11 global só com jogo confirmado rodando (`armCapture`/`disarmCapture` em index.ts), PNG em `Imagens/Launcher/<jogo>/` (pasta-base nas Configurações), toast sem foco, miniaturas em `userData/capthumbs`, exclusão para a Lixeira.
- `src/main/avatar.ts`, `soundPacks.ts` — arquivos do usuário pelo diálogo nativo, limite de tamanho, bytes mágicos e cópia para `userData/avatar` e `userData/sounds`.
- `src/main/detailsView.ts` — aba Detalhes: `WebContentsView` com partição `persist:details`, sem Node/preload, permissões e downloads negados, só a mesma origem; o launcher mantém o foco.
- `src/shared/retro.ts` — modo Retrô: `SYSTEMS` (26 prateleiras, `ports` por último), presets de emuladores e cores do RetroArch, tipos (`RetroGame`, `Emulator`, `RetroData`...) e validadores; argumentos como lista (`{rom}` exatamente uma vez, `{core}` só no RetroArch); filtros de .exe dos ports.
- `src/main/retro.ts` (`RetroService`: estados dos consoles, pastas, emuladores, "Detectar" por token, ficha: favorito/ocultar/abrir pasta, capa `gameimg://retro/<id>/cover`), `retroScan.ts` (scanner incremental + fs.watch; agrupa .cue/.m3u/.gdi/"Disc N"; nunca executa, move ou apaga), `retroLaunch.ts` (spawn sem shell, sessão, F11 retrô), `retroModels.ts` (.glb do usuário em `userData/modelos`, `gameimg://model/<id>[/controle]`), `retroPorts.ts` (busca de .exe sem executar + revisão obrigatória). A interface manda só ids/tokens, nunca caminhos.
- `src/main/retroArt.ts` e `retroManual.ts` — artes locais e manuais do Retrô. O scanner de artes usa `seen.json` e a estante aplica mudanças com `Museum.refreshArt`. Manuais aceitam PDF, imagens e CBZ.
- `src/main/retroHash.ts`, `src/shared/retroVersions.ts` e `src/main/screenscraper.ts` — hashes locais em fila pausável, versões regionais e duplicatas, associação por hash e revisão das buscas por título. Artes e metadados importados preservam os campos travados.
- `src/main/retroRuntime.ts`, `src/shared/bios.ts` e `src/main/retroSaves.ts` — presets do RetroArch, verificação local de BIOS e backups de saves com SHA1 e confirmação. A retenção automática preserva backups manuais.
- `src/main/retroAchievementHash.ts` e `retroAchievements.ts` — identificação de cartuchos pelas regras do RetroAchievements e consulta de progresso em cache por conta. Os ícones são servidos por `gameimg://ra-badge/` e ficam no cache de imagens.
- `src/preload/index.ts` — expõe `window.api` (tipos em `src/shared/types.ts`). Validação compartilhada em `src/shared/`: `preferences`, `collections`, `organization`, `artwork`, `backlog`, `userData`, `settings` (preferências da v0.4: acessibilidade, fluidez, OLED, áudio, haptics, site da aba Detalhes).
- `src/renderer/lib/nav.ts` — navegação espacial (`data-nav`, `data-nav-group`, `data-nav-key`, `data-nav-default`, `data-nav-layer`, `data-nav-up/down/left/right`), memória por tela (`enterScreen()`), `registerGridMove` para grades virtualizadas.
- `src/renderer/lib/input.ts` — gamepad, teclado e mouse → ações; **ignora entrada quando a janela não tem foco**.
- `src/renderer/lib/` — `settings.ts` (preferências, só mudam após gravar), `appearance.ts` (aplica no <html>: texto, contraste, movimento, fluidez, jogo rodando, OLED, pixel shift), `haptics.ts`, `avatar.ts`, `sound.ts` (packs), `color.ts`, `store.ts` (favoritos/progresso via catálogo, só muda após gravação confirmada), `format.ts`, `roulette.ts`, `homeMotion.ts` (Ken Burns), `organization.ts`, `retro.ts` (estado retrô + `useRetro`), `museum.ts` (carrega o Museu, `#museum` fora do React, estilos das caixas, pré-carga dos .glb).
- `src/renderer/screens/` — `Home` (seções configuráveis, coleções fixadas, roleta), `Library` (grade virtualizada, layouts, filtros, Coleções/Franquias/Ocultos), `GamePage` (trailer, conquistas, progresso, coleções, organizar, arte, notas, histórico, guias), `Setup` (onboarding e Configurações), `Details` (aba do site), `Retro` (estante do Museu, ficha do jogo, lista simples sem WebGL), `RetroSetup` ("Consoles, Emuladores e Jogos": pastas, emuladores, modelos 3D, fontes e Ports/Recomps), `RetroGame.tsx` (Mídias, Detalhes, Conquistas, Saves e Opções).
- `src/renderer/components/` — `Header`, `ui.tsx`, `Modal`, `Achievements`, `Trailer`, `Folders`, `Organization`, `ArtPicker`, `PersonalPanel`, `Roulette`, `Gallery` (capturas), `AvatarPicker`, `ProfilePanel`, `SettingRows`, `Rest` (escurecer/descanso).
- `src/renderer/public/museum/` — **a cópia que o app usa** do Museu do BoxShelf (GPL-3.0, com LICENSE) + `consoleModels.js`, carregada como scripts globais (`window.Museum`, `window.ConsoleModels`). Alterações nossas no museum.js são marcadas "Launcher (alteração)".
- `retro3d/` — protótipo: `museu/` (estante de referência), `consoleModels.js` (consoles e controles 3D procedurais) e `gallery.html`. Ao mudar o protótipo, copie de novo para `public/museum/`. `.glb` em `retro3d/modelos/` nunca vão para o Git.
- `tests/` — `node --test --test-concurrency=1 tests/*.cjs` (tudo, inclusive interface; em paralelo os testes de interface disputam a instância única); após o build, `node tests/instance.cjs` e os testes de interface `node tests/<nome>-ui.cjs` (Electron com perfil temporário e controle simulado; suporte em `tests/electron-ui.cjs`).

- `src/main/native/` — todas as chamadas nativas ficam atrás desta camada. A única dependência nativa da v0.7 é `koffi` 3.5.1 (MIT), com versão exata, tratada como externa no build. DLL ou símbolo ausente desativa o recurso correspondente. XInput, SendInput e APIs públicas do Windows. Sem driver, hook global de teclado ou acesso à memória do jogo.
- `src/main/overlay.ts`, `mouseMode.ts` e `quickPanel.ts` — pause e janelas do launcher, modo mouse, telemetria em fila, HUD e devolução de foco. A coleta completa depende do painel aberto.
- `src/shared/controllers.ts`, `src/main/native/input.ts` e `src/renderer/lib/input.ts` — perfis por família no campo opcional `controllers` do catálogo, remapeamento comum de ações e glyphs, prioridade de entrada, repetição e combinações Guide.
- `src/renderer/screens/Pause.tsx`, `screens/Controllers.tsx`, `components/Keyboard.tsx` e `components/QuickPanel.tsx` — pause, testador, perfis, teclado interno/externo e painel personalizável.

## Estado atual (v0.7 — concluída, validação física pendente)

O launcher tem menu de pause e painel lateral sobre jogos em janela ou sem borda, HUD compacto, modo mouse, teclado virtual e perfis de controle. Os perfis aplicam zona morta, repetição, troca Xbox/Nintendo, remapeamento e vibração nas ações do launcher. O jogo continua recebendo o controle segundo suas próprias configurações.

**Testes físicos pendentes da v0.7**

- Guide com e sem Steam aberta, incluindo possíveis capturas pelo Steam Input. Conferir atalhos customizados e restauração de foco em vários monitores.
- Overlay em jogo em janela, sem borda e tela cheia exclusiva. Tela cheia exclusiva pode ocultar as janelas do launcher.
- Fechar um jogo travado pelo fluxo de confirmação e conferir o retorno de foco. Validar também suspender e desligar.
- Modo mouse no EA App e Ubisoft Connect. Teclado externo num campo de login de launcher e retorno da entrada ao jogo.
- DualSense e controle de Switch. Sem XInput, esses controles dependem da janela focada e da Gamepad API. Validar Steam Input ou DS4Windows para uso externo.
- Conferir P1 a P4, bateria de controle e PC, vibração real, HUD em partida, rede e discos removíveis.

## Estado anterior (v0.6 — concluída)

O modo Retrô tem página por jogo, artes locais e ScreenScraper, manuais, capturas, agrupamento regional, ajustes por emulador e jogo, verificação de BIOS, backups de saves e progresso do RetroAchievements para cartuchos identificados por hash. A integração consulta o progresso. Desbloquear conquistas continua a cargo do emulador.

**Testes físicos pendentes**

- Credenciais reais do ScreenScraper e RetroAchievements, cotas, resultados e ícones reais.
- Controle físico em toda a navegação, retorno do foco após fechar emuladores e F11 durante uma partida.
- RetroArch com núcleos e shaders, saves/save states de emuladores reais, BIOS reais, manuais em PDF/CBZ e leitor padrão.
- Biblioteca grande com hashing ativo durante o uso, disco externo ou rede, modelos `.glb` e ports reais. Testar interrupção da restauração e o comportamento em retrato num monitor físico.

## Estado anterior (v0.5 — concluída)
Pronto: modo Retrô base — configuração de consoles/emuladores (presets, "Detectar", argumentos, pasta de trabalho), scanner incremental com monitoramento de pastas, lançamento pelo emulador com sessão e F11, estante do Museu com ficha do jogo (jogar, abrir com, favorito, abrir pasta, ocultar), lista simples sem WebGL, modelos .glb do usuário e Ports/Recomps com revisão obrigatória.
**Teste físico pendente:** emuladores reais (e RetroArch com cores), foco ao fechar um emulador em tela cheia, fs.watch em disco externo/rede, estante com centenas de jogos (desempenho), .glb reais, analógico direito girando a caixa, ports reais; estante em retrato (a caixa na mão sai cortada à direita — layout do Museu supõe paisagem).

## Estado anterior (v0.4 — concluída)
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
