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
Electron 45 · React 19 · TypeScript 7 (só typecheck) · Vite 8 (renderer) · esbuild (main/preload → CJS). Requer Node.js 22.12 ou mais recente.

Rode sempre dentro de `launcher/` (raiz do Git):
```
npm install
npm run dev        # janela 1600x900
npm run dev:full   # tela cheia
npm run build      # dist/
npx tsc -p .       # typecheck
npm run capture    # screenshots offscreen em .captures/ (CAPTURE_STEPS=home,library,game,retro,move-down-right; CAPTURE_PORTRAIT=1 = 1080×1920)
npm run dist       # instalador NSIS por usuário em release/ (LAUNCHER_SAIDA muda a pasta)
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

- `src/main/system.ts`, `native/display.ts` e `powerPlans.ts` — inicialização em modo console, monitores, HDR, reversão em 15 s, energia e acesso ao áudio do Windows. `src/renderer/components/SystemControls.tsx` serve às Configurações e ao painel rápido.
- `src/main/wireless.ts`, `wifi.ts`, `bluetooth.ts` e `native/windowsText.ts` — perfis Wi-Fi por usuário, inventário Bluetooth, confirmação por janela e interpretação da saída do Windows. `WirelessControls.tsx` compartilha os controles com o painel rápido.
- `src/main/storage.ts`, `native/drives.ts`, `src/shared/storage.ts` e `src/renderer/screens/Storage.tsx` — inventário, aviso de espaço livre, seleção e revisão por tokens. `quickPanel.ts` fornece a medição de volumes, `retroSaves.ts` valida as cópias e `imageCache.ts` serializa a limpeza com os downloads.
- `tests/secondary-monitor.cjs` — com `UI_SECONDARY=1`, limita os testes de interface ao segundo monitor e emula o foco. As capturas continuam fora da tela.

- `src/main/stores.ts` e `src/shared/stores.ts` — leitura local e opcional de Epic/GOG (a Epic antiga em `ProgramData` e a nova, por usuário, em `%LOCALAPPDATA%\com.epicgames.eglv2`; a pasta `auth` dela nunca é lida), IDs por loja e abertura de jogos com validação no processo principal.
- `src/main/social.ts` e `src/renderer/components/SocialPanels.tsx` — lista de amigos da Steam e centro de notificações com consultas sob demanda e caches em memória.
- `src/main/statistics.ts` e `src/renderer/components/Statistics.tsx` — agregação local de sessões por fuso e período, retrospectivas e leitura de conquistas já em cache.
- `src/main/backup.ts`, `src/main/modApps.ts` e `src/renderer/components/BackupControls.tsx` — pasta portátil `.launcher-backup`, revisão de importação, cópia de segurança anterior à restauração e atalhos GameModeSync/GameModeOn.

- `src/main/steamQuiet.ts` — Steam silenciosa: `steam.exe -silent` ao jogar com a Steam fechada, minimiza só janelas passivas dela (nunca fecha) e avisa quando um diálogo pede ação.
- `src/main/achievements.ts` e `achievementPopup.ts` — pop-up de conquistas durante a partida (Steam 30 s, RA 15 s, base no início), janela sem foco num dos 4 cantos, sons sintetizados.
- `src/main/rpcs3Trophies.ts` e `achievementShelf.ts` (+ `src/shared/achievementShelf.ts`) — troféus locais do RPCS3 (só leitura, `vfs.yml`, ícones `gameimg://trophy/<usuário-NPCOMMID>/<n>`, pop-up do PS3) e a estante de conquistas (IPC `achievements:shelf` e `achievements:shelfGame`), montada só com caches locais.
- `src/main/native/hid.ts`, `hidReports.ts` e `hidPads.ts` — DualSense e Switch Pro por HID (v1.2, opção `hidDirect`, desligada por padrão): acesso sempre compartilhado, ReadFile assíncrono sem bloquear o main, jogadores 5 a 8, giroscópio e calibração em `catalog.motionCalibration`.
- `src/main/retroarchCheevos.ts` — liga as conquistas no `retroarch.cfg` (v1.2): revisão por token, só com o RetroArch fechado, cópia `.launcher-bak`, troca atômica e só três chaves; a senha nunca passa pelo launcher.
- `src/main/discordView.ts` e `src/renderer/screens/Discord.tsx` — aba Discord (v1.2): site oficial em `persist:discord`, só microfone e notificações, navegação presa ao Discord, vista destruída ao sair exceto em chamada (aviso "Em chamada" no Header). Dentro do site o controle vira mouse; Esc ou B segurado devolve ao launcher.
- `src/main/discord.ts` — Discord Rich Presence pelo pipe local `discord-ipc-N`, sem dependência. Jogos ocultos nunca aparecem. `DISCORD_CLIENT_ID` é público.
- `src/main/hubSetup.ts` — `hub-setup.json` gravado pelo GameModeHub: lido uma vez ao abrir, campo a campo, depois renomeado. Desde a v1.8 vale também para quem já usa (o Hub manda só o que a pessoa mudou). `accounts` é só a lista de contas a mostrar (`shared/hub.ts`, `catalog.hubTodo`): o login é feito em `Setup.tsx`, uma vez. Nunca traz chaves. Campo novo aqui = linha em `Escolhas.cs` do Hub.
- `src/main/profiles.ts` e `src/shared/profiles.ts` — perfis de pessoas (v1.3): cada um tem a própria pasta em `userData/perfis/<id>` (catálogo, chaves, amigos, conquistas), escolhida antes da trava de instância; o principal usa a pasta-base. Trocar reinicia o launcher.
- `src/main/gameFront.ts`, `gameFreeze.ts` e `native/freeze.ts` — launcher por cima durante a abertura, janela do jogo trazida para a frente e jogo suspenso enquanto o menu do botão Home está aberto (`launchOnTop`, `pauseFreeze`).
- `src/main/music.ts` e `renderer/lib/music.ts` — música de fundo escolhida pela pessoa, só no modo PC e sem jogo aberto.
- `src/main/bluetoothTool.ts` — procura, pareamento, remoção e rádio Bluetooth por WinRT (C# compilado pelo PowerShell do Windows). `wireless.ts` guarda os endereços e entrega só tokens; os testes trocam o `spawn` em `tests/electron-ui.cjs`.
- `src/main/boxArt.ts`, `src/shared/boxArt.ts` e `components/ArtFinder.tsx` — motor de artes do Retrô: capas do libretro-thumbnails (GitHub) e base do LaunchBox (112 MB, só a pedido), resumidas em `userData/boxart`. Fonte `auto` nunca substitui arte local, escolhida ou removida; a escolha usa tokens (`gameimg://boxart/<token>`). Sem rede em testes e capturas (`BOXART_FIXTURE`, `BOXART_NAMES`).
- `src/main/gameFacts.ts` — informações do Retrô (v1.8): Wikidata (nome igual e mesmo console) e Wikipédia em português. Só preenche campo vazio e não travado, um pedido por vez; cada jogo é consultado uma vez a cada 30 dias. Testes usam `FACTS_FIXTURE`.
- `boxArt.ts` (v1.8): GameCube e Wii também usam o GameTDB, pelo código do disco. A base do LaunchBox é baixada sozinha uma vez, com nova tentativa depois de 3 horas se o site estiver fora do ar.
- `cloudService.ts` (v1.8): o `estado.json` do GameModeSync só vale enquanto o programa existir no PC (`syncAppHere`: aberto, no início do Windows ou no caminho escolhido). Se ele sair, o launcher avisa e `adopt()` assume as pastas depois do sim; se ele voltar, as pastas são dele de novo. Na dúvida, ele está no PC.
- Pastas de saves dos emuladores (v1.8): `RetroService.fillFolders()` preenche só as vazias, ao cadastrar ou trocar o emulador, ao abrir o launcher e ao fechar um jogo. "Esquecer pasta" grava `ownFolders` e a busca não a põe de volta. Nada é movido.
- Foco (v1.8): regra de tema com `box-shadow` em botão precisa de `:not(:focus)`, senão apaga a marca do item escolhido. `tests/focus-ui.cjs` confere todas as telas nos dois temas.
- `retroBox` (v1.8): caixas do Retrô em pequeno, médio e grande (`box-*` em `retroPicker.css`); `tests/box-size-ui.cjs` mede as sobreposições.
- `gameFront.ts`: ter o foco não garante estar visível. Ao deixar de ficar por cima, o launcher vai para trás da janela do jogo (`placeBehind`).
- `src/renderer/screens/RetroPicker.tsx` — tela inicial do Retrô (v1.3). A estante 3D abre pelo botão Museu (passo de teste `museum`).
- `src/renderer/screens/Settings.tsx`, `components/SettingBlocks.tsx` e `ApiKey.tsx` — Configurações em categorias; `Setup.tsx` ficou só com o onboarding.
- `details.ts` (`parseSets`) — conjuntos de conquistas da Steam (jogo base e DLCs), consulta pública sem chave.
- `scripts/distribution.mjs`, `src/main/releases.ts`, `updateRuntime.ts` e `build/updates.nsh` — distribuição, consulta a GitHub Releases, aplicação explícita e cópia do instalador por versão. Decisão do dono (v1.8): só se instala pelo GameModeHub, sem portátil. O instalador vai para a release (`vX.Y.Z`) do depósito `GameModeLauncher-Arquivos`, de onde só o Hub baixa; a página `GameModeLauncher` mostra só o link direto do Hub (`https://github.com/enzoleite78-svg/GameModeHub/releases/latest/download/GameModeHub.exe`), no README e no topo das notas de cada versão, nunca uma cópia dele. O launcher consulta a versão, avisa uma vez e abre o Hub com `--programa GameModeLauncher` (o caminho dele fica em `%LOCALAPPDATA%\GameModeHubCentral\hub.txt`; sem ele, abre a página). Voltar à versão anterior usa os instaladores guardados por `updates.nsh`.
- `src/main/safeBoot.ts`, `native/startupButtons.ts`, `diagnosticLog.ts`, `maintenance.ts` e `src/renderer/screens/Maintenance.tsx` — modo seguro, logs rotativos redigidos, diagnóstico local e cópias das preferências por área antes de restaurar padrões.
- `src/main/captureLibrary.ts`, `capturePerformance.ts` e `tests/performance.cjs` — bibliotecas em perfil descartável, medições de abertura e navegação e ciclos de telas e janelas. `CAPTURE_PC_COUNT=50`, `2000` ou `10000` seleciona o volume de PC. `CAPTURE_RETRO_COUNT=5000` adiciona as entradas fictícias do Retrô. Para o ensaio completo, compile e rode `node --test tests/performance.cjs` com `PERF_VALIDATION=1`.

- `scripts/light-theme.mjs` — modo claro (v1.4): plugin do PostCSS que cria a versão clara de cada cor fixa dentro de `:where(html[data-theme=light])`. Regra nova no CSS ganha versão clara sozinha; para manter algo escuro, acrescente a classe em `KEEP`. Ajustes à mão usam `html[data-theme=light]` em `styles.css`.
- Aparência por modo (v1.4): `pcLayout`, `retroLayout` (`classic` | `vitrine`), `pcTheme` e `retroTheme`. `lib/appearance.ts` grava `data-layout` e `data-theme` no <html>; overlay e HUD ficam sempre no escuro clássico.
- `src/renderer/screens/Picker.tsx` — vitrine de jogos comum ao Retrô (`RetroPicker`) e ao Início do PC no layout Vitrine (`HomeShowcase`). `components/Rail.tsx` é a barra lateral, com as mesmas chaves de foco do Header.
- `src/main/ownedGames.ts` — jogos da conta Steam ainda não instalados (exige a chave) e instalação pela própria Steam.
- `src/main/ownedStores.ts` — jogos da conta Epic e GOG ainda não instalados (v1.6), lidos do cache dos próprios clientes, sem login nem rede. O banco do Galaxy é lido por uma cópia temporária.
- `src/main/localGames.ts`, `src/shared/localGames.ts` e `components/AddGame.tsx` — jogos de fora da Steam (v1.6), id `local:<uuid>`, em `userData/local-games.json`. A interface recebe tokens e nomes, nunca caminhos. Tirar do launcher só marca o registro, para as horas voltarem. A sessão conta apenas quando o jogo é aberto pelo launcher.
- `src/main/storeArt.ts` — capas de jogos de fora da Steam: a escolhida, a da loja (`gameimg://store/<id>/cover`) ou a da Steam quando o nome é idêntico (`artAppId`). Sem rede em testes e capturas.
- `src/shared/avatars.ts`, `lib/avatarArt.ts` e `components/AvatarCreator.tsx` — 50 ícones prontos e criador de avatar.
- `src/main/reading.ts`, `src/shared/reading.ts` e `components/ReadingRoom.tsx` — revistas, guias e manuais do Internet Archive: só itens abertos, redirecionamento preso a `archive.org`, páginas em `userData/reading/<id>`. Sem rede em testes e capturas (`READING_FIXTURE`).
- Ports nos consoles (v1.4): `atOrigin` no jogo faz o port aparecer na estante do console de origem. Para agrupar ou desenhar a caixa use `shelfOf(game)`; `game.system` continua `ports` e diz como o jogo abre. A busca nas pastas de um console só roda a pedido.
- Caixa em 3D (v1.4): `Case` em `Picker.tsx` tem seis faces, com medidas e cores por console em `lib/boxShape.ts` (tabela do BoxShelf, GPL-3.0). `lib/boxPose.ts` gira a escolhida pelo analógico direito (`rightStick()` em `lib/input.ts`) ou arrastando, fora do React. A grade do Clássico e o PC usam capas planas; `pcBox3d` liga o 3D no PC. A caixa usa `--size` em `retroPicker.css`, com a barra de filtros e o título calculados a partir dela.
- `menuPlace` (`top` | `side`): menu da Vitrine em cima (padrão) ou na barra lateral. O CSS da barra depende de `html[data-rail]`, não do layout.
- `src/main/retroResume.ts` — "Continuar": save state mais novo do jogo (PCSX2, DuckStation, Dolphin, PPSSPP, mGBA e RetroArch), ligado pelo nome da ROM ou pelo horário de uma sessão. A interface manda só um booleano. No RetroArch (v1.6) usa `-e N` com uma cópia temporária `<jogo>.stateN.entry`, que nunca substitui arquivo existente e some quando o jogo fecha; fica indisponível no modo hardcore.
- Pasta única de saves (v1.5): `src/main/saveLayouts.ts` sabe onde cada emulador guarda os saves e qual opção dele muda a pasta (PCSX2, DuckStation, RetroArch, mGBA, melonDS, Dolphin, Cemu, RPCS3, Azahar/Citra e PPSSPP, conferidos no código-fonte oficial). `src/main/saveHome.ts` revisa, copia, confere por hash e só então grava a opção, com cópia `.launcher-saves-bak`. Os originais nunca são movidos nem apagados, vale sempre o arquivo mais novo e o outro vai para "Versões anteriores". O que o emulador não deixa mudar entra como atalho (junção do Windows, ou `.lnk` onde o disco não aceita): save states de Dolphin, RPCS3 e Azahar/Citra, e os saves de Ryujinx, Xenia, Flycast, Vita3K, xemu, Mesen e Snes9x (`findLinks`). Tirar um atalho usa só `unlink`, nunca remoção recursiva. O registro fica em `userData/save-home.json`. "Guardar todos os saves" (`SaveHomeAllModal`) repete a revisão individual de cada emulador, um por vez. Testes usam `SAVE_HOME_SANDBOX`, nunca as pastas reais.
- Listagem de arquivos do usuário: use `realEntry()` de `realPath.ts`. O OneDrive marca arquivos comuns e o `Dirent` do Node os chama de atalho.
- `syncStart` abre o GameModeSync com `--minimizado` junto com o launcher. Ele cuida das pastas dele e o launcher só mostra a situação.
- Nuvem de saves (v1.7): `cloudService.ts` junta conta, telas e momentos (antes de abrir, 3 s depois de fechar, a cada 5 min parado); `cloudSync.ts` é o motor (decidir, enviar, trazer, juntar, conflito, versões) e `cloudStore.ts` fala com o Google Drive (`drive.file`, PKCE) ou com uma pasta, nos testes. O formato é o do GameModeSync (`jogos/<id>/jogo.json` e pacotes com SHA-256): mudar um lado sem o outro quebra a compatibilidade. Regras: conflito sempre pergunta, pasta vazia nunca apaga a nuvem, cópia em `userData/nuvem/copias` antes de trocar, lixeira do Drive em vez de apagar. O launcher só lê `jogos[]` de `%APPDATA%/GameModeSync/estado.json` (o arquivo tem senhas) e nunca sincroniza uma pasta que ele já cuida. Emulador usa uma chave por pasta (`emu:<id>:<lugar>`, em `cloudPlaces.ts`). Pastas de PC vêm do Ludusavi Manifest (`ludusavi.ts`), baixado só ao conectar.
- Pastas no Drive: `GameModeHub/Saves` (saves, comum ao GameModeSync 0.16+) e `GameModeHub/Configs/Launcher/<perfil>`. Em `CloudStore`, um caminho comum é dos saves e um que começa com `/` conta a partir de `GameModeHub`. A pasta antiga `GameModeSync` muda de lugar inteira (mesmo id, sem cópia) só quando todos os aparelhos dos últimos 60 dias atualizaram; a regra é igual em `ProvedorGoogle.cs` e as duas precisam mudar juntas.
- `src/main/accountData.ts` — dados do launcher na conta (v1.7, desligado por padrão, por perfil): `dados.json` (preferências portáteis, favoritos, progresso, coleções, organização, notas e sessões) com junção de três lados e `conquistas.json`, que só cresce. A lembrança da última junção só vale se `catalog.accountMark` for a mesma, para um catálogo novo nunca parecer "apaguei tudo". Preferência que depende do PC entra em `LOCAL`. Nunca vão chaves, caminhos, biblioteca nem emuladores.
- Chave do Google: nunca no código nem no Git. A pessoa escolhe o JSON nas Configurações (cifrado em `userData/nuvem/conta.json`) ou o build recebe `LAUNCHER_GOOGLE_KEY` (caminho do arquivo). Decisão do dono: a versão publicada leva a chave dentro, por isso `npm run dist` para se ela faltar (`--sem-chave` pula).
- `src/main/steamCloud.ts` — quais jogos têm Steam Cloud e a última situação, só com arquivos locais (`appcache/appinfo` em 256 partes ou o arquivo único antigo).
- Testes da nuvem: `tests/cloud.cjs` e `tests/cloud-ui.cjs` (`tests/cloud-kit.cjs` é apoio). Com `SAVE_HOME_SANDBOX` a nuvem é uma pasta do perfil temporário, sem internet.
- `src/main/native/audio.ts` e `components/AudioOutputs.tsx` (v1.8): troca a saída de som no acesso rápido. `components/CloudPanel.tsx` é a aba Nuvem do acesso rápido. Pastas do GameModeSync só sincronizam por pedido (`native/signal.ts`, evento do Windows) em versões dele posteriores à 0.16.0.
- Preparo do jogo (v1.8, ideias do GameModeOn, sem depender dele): `autoHdr.ts`, `dualScreens.ts` (Cemu, Azahar, Lime3DS, Citra e melonDS 1.0+), `playMode.ts` (só desfaz um Modo Jogo deixado ligado por versão anterior: a tela saiu por decisão do dono e fica no GameModeOn), `extraButtons.ts` + `extraPads.ts` (G7 Pro e Ultimate 2), `programs.ts` e `native/screens.ts`; tela em `components/Gameplay.tsx`. O que foi mudado é anotado em `preparo/` da pasta-base ANTES de mudar e desfeito ao fechar ou na próxima abertura; o que a pessoa mudou no meio fica. Nunca tocam em saves. Telas, HDR, som, energia, programas e controle são de mentira em testes e capturas (`pretend` em index.ts): nenhum teste mexe nos reais.
- Telas do Wii U e do 3DS e Menu HOME (v1.8): `components/ConsoleScreens.tsx` traz a escolha de telas do GameModeOn e o Menu HOME de todos os jogos do Retrô, com os desenhos em `lib/consoleArt.ts` (vetores do mesmo autor, sem arte da Nintendo). O visual de cada console está em `lib/pauseSkins.ts` (desenho do dono, refeito em vetor e com os nomes só em texto, sem logotipos); `pauseSkin()` em `shared/pause.ts` escolhe, e console sem visual próprio usa o universal. O visual do PS4 está pronto, mas ainda não há esse console. Jogos de PC continuam com o menu de `Pause.tsx`. Fundo próprio por console em `userData/fundos` (`screenArt.ts`). B na escolha abre o jogo sem mudar nada. As cores são as do console, nos dois temas.
- Segunda tela (v1.8): `secondScreen.ts` e `components/SecondScreen.tsx` (Configurações → Segunda tela). Só vale a tela escolhida ali; sem escolha, a pergunta avisa e leva à página. A tela apagada é acesa durante o jogo, com o retrato anotado em `preparo/segunda-tela.json` antes. Do Sunshine/Apollo só se lê `sunshine.conf` e `sunshine.log`: nada é gravado neles. O código da tela (`deviceCode`) é calculado como na libdisplaydevice (GPL-3.0), com o caractere nulo no fim do nome; se ela mudar a conta, vale o código do log. O launcher nunca instala driver de tela virtual (só abre a página oficial). No melonDS a seção `[Instance0.Window1]` já existe (seção repetida apaga a configuração dele), o `-f` sai e o F24, enviado só à janela dele, põe as duas em tela cheia. Teste: `tests/second-screen-ui.cjs`.
- Botões extras têm uma configuração só, igual em todos os consoles (pedido do dono), mudada no Menu HOME ou em Controles → Botões extras. Eles gravam na memória do controle só durante um jogo do Retrô, com cópia do perfil antes. O protocolo do Ultimate 2 vem de MiguelSanzBr/8bitdo-ultimate2-linux (MIT).
- Testes físicos pendentes da v1.8: HDR por jogo, Wii U, 3DS e DS com uma e duas telas conferindo o save, tela apagada ou virtual acesa só durante o jogo, Moonlight, gravação no G7 real e o Ultimate 2, nunca testado em um controle de verdade.
- `src/main/backdrops.ts`, `backdropScore.ts` e `components/BackdropPicker.tsx` (v1.8) — robô de fundos do PC (`pcAutoArt`): compara a imagem da Steam com as do LaunchBox (`userData/boxart/base-pc.json`) por uma nota de quanto da tela tem desenho e só troca quando melhora. Casa pelo código da Steam ou por nome igual e único; a escolha da pessoa fica travada. Imagens em `userData/fundos-pc`, servidas por `gameimg://fundo/`.
- Busca de artes (v1.8): sem nome exato, `options()` oferece títulos parecidos (`likeness`), marcados com `similar`; o robô automático nunca usa um parecido.
- `components/EmulatorCloud.tsx` e `CloudService.plan()` (v1.8) — robô dos saves dos emuladores: abre ao cadastrar um emulador com a conta ligada, pergunta se já há pasta na nuvem e liga cada uma por `cloudConnect`. Pasta cuidada pelo GameModeSync só aparece como aviso; saves diferentes sempre perguntam. Teste: `tests/robots-ui.cjs`.
- `src/main/wiiu.ts`, `lib/wiiu.ts` e `components/WiiU.tsx` (v1.8) — Wii U em pasta (`code/content/meta` ou `title.tmd`): um jogo por título, com atualizações e DLCs fora da lista. O que não está no mlc01 nem em uma pasta de jogos do Cemu aparece como "Instalar" e é copiado a pedido (cópia ao lado, conferência e troca; a versão antiga vai para a Lixeira). O formato do console só o Cemu instala. Para nomes e artes use `romStem()`, nunca o nome do `.rpx`. Testes: `tests/wiiu.cjs` e `tests/wiiu-ui.cjs`.
- `src/main/native/hdr.ts` (v1.8) — o Windows 11 24H2 responde "cor avançada ligada" também para a cor automática; a consulta nova (tipo 15) manda e a antiga só vale em Windows antigo.
- Teste de integridade (v1.8): `CloudService.test()` e `components/CloudTest.tsx` só leem. Na Steam comparam com o `remotecache.vdf`; na nuvem do launcher baixam a versão para uma pasta temporária e conferem o SHA-256. `components/SystemCloud.tsx` mostra os saves na página do console, e a pasta indicada à mão fica em `nuvem/pastas-escolhidas.json`.
- Nome e troca da pasta na nuvem (1.8.1): `SwapModal` em `CloudSaves.tsx`, na página do jogo e na do console (`SystemCloud.tsx`). Nas pastas do launcher, `CloudSync.swap()` liga os saves a outra pasta livre, sem base (saves diferentes perguntam) e sem apagar a antiga. Nas do GameModeSync quem troca é ele: o launcher chama `--trocar-pasta` (contrato em `Core/PedidosTroca.cs` dele) e lê `respostas/troca-<código>.json`; só se `recursos.json` disser que a versão aceita (0.16.2), senão explica e abre o programa. Nunca grava na pasta dele.
- Família da Steam (1.8.1): `steamFamily.ts` lê `licensecache` (dono de cada licença) e `packageinfo.vdf`, só neste PC e só leitura; do registro saem apenas o pacote e se o dono é outra pessoa. Os não instalados entram na Biblioteca com `family: true`, e o botão Família (`filters.family`, campo opcional) mostra, isola ou esconde. Formato desconhecido = sem família, nunca erro.
- Conquistas da conta do RetroAchievements (1.8.1): ao abrir a estante, `RetroAchievements.syncAccount()` pede a lista de jogos da conta e consulta só os que mudaram, 12 por vez. Vale para qualquer console do site, mesmo sem a ROM no launcher.
- Fechar o jogo pelo menu Home (v1.8): vale o jogo ter saído, não a resposta de cada processo; aí `leave()` fecha o menu e volta ao launcher.
- `components/BoxStudio.tsx` — "Montar a caixa": frente, verso, lombada, mídia, livrinho, logo e fundo de um jogo retrô.

## Estado atual (v1.8 — publicada, validação física pendente)

Primeira versão distribuída só pelo GameModeHub. Duas telas, Menu HOME por console, botões extras, HDR por jogo, Wii U em pasta, robôs de fundos e de saves e teste de integridade da nuvem. Os testes físicos pendentes estão listados na parte da v1.8 acima.

## Estado anterior (v1.7 — publicada, validação física pendente)

Nuvem de saves e dados do launcher no Google Drive e situação da Steam Cloud em cada jogo. Testada com um Drive simulado e, nos dois sentidos, com o motor original do GameModeSync. Login no Google e dados do launcher conferidos no Drive real. Falta testar de verdade: a pasta antiga mudar para `GameModeHub/Saves`, saves pelo Drive real, partida real e ida e volta com o Steam Deck.

## Estado anterior (v1.6 — publicada, validação física pendente)

Jogos de fora da Steam, biblioteca da Epic e da GOG, "Continuar" no RetroArch e todos os saves de uma vez. Leitura da Epic nova conferida com uma conta real. Falta testar de verdade: instalar e abrir pela Epic, GOG Galaxy (só dados fictícios), `-e` no RetroArch real e um jogo que pede administrador.

## Estado anterior (v1.5 — publicada, validação física pendente)

Pasta única de saves pronta e testada com arquivos fictícios e com cópias de saves reais. Falta abrir cada emulador real depois da mudança e conferir o save dentro do jogo. A regra do Ryujinx (`bis/user/save`) não foi conferida no código oficial, que não estava acessível.

## Estado anterior (v1.4 — publicada, validação física pendente)

Avatares, ícone novo, layouts e temas por modo, jogos não instalados, revistas e guias no Museu e montagem da caixa. Lista em PLAN.md.

**Testes físicos pendentes da v1.4**

- Vitrine e modo claro na TV, com controle, em retrato e com texto ampliado.
- Instalar um jogo pela Biblioteca com a conta real. Epic e GOG não listam o que não está instalado.
- Girar a caixa com o analógico direito real. "Continuar" com save states reais de cada emulador. GameModeSync abrindo junto.
- Baixar revista, guia e manual, cancelar no meio e ler no Museu.

## Estado anterior (v1.3 — validação física pendente)

Os 19 pedidos do teste físico da v1.2.0 estão prontos (lista em PLAN.md): partida por cima da Steam e jogo congelado no menu do botão Home, Configurações em categorias, perfis por pessoa, música, acesso rápido em abas, Bluetooth, teclado no Discord, seletor e artes do Retrô e filtro de conquistas por DLC.

**Testes físicos pendentes da v1.3**

- Jogos reais: diálogo da Steam coberto, jogo vindo à frente, congelar e soltar no menu do botão Home (jogos online podem cair se ficarem parados muito tempo).
- Parear e remover um controle e um fone Bluetooth, com e sem código; desligar e ligar o rádio.
- Clicar em um campo do Discord real com o controle. Trocar de perfil com outra conta da Steam.
- Busca de artes numa biblioteca retrô grande.

## Estado anterior (v1.1 e v1.2)

C1–C7, X1 e X2 prontas: Steam silenciosa, pop-up de conquistas, Discord, atalhos só na partida, escolhas do GameModeHub, nomes GameModeSync/GameModeOn, controle na Steam e teste do Guide, som ao entrar em cada console (`consoleSounds.ts`, `renderer/lib/consoleSound.ts`) e ajuda para desligar o pop-up da Steam (`SteamPopupHelp.tsx`). Discord ligado ao app GameModeLauncher; falta só subir a arte `logo` (Rich Presence → Art Assets) para o Retrô ter imagem. Detalhes em PLAN.md.

## Estado anterior (v1.0 — implementação concluída)

O GameModeLauncher gera instalador por usuário e edição portátil. O atualizador da edição instalada baixa em segundo plano e pede confirmação com os jogos fechados. O portátil mantém o perfil em `dados` e abre a página da nova versão. A primeira distribuição está configurada sem assinatura de código.

O modo seguro abre com `--safe` ou pela consulta inicial de Shift e LB no Windows. As Configurações reúnem diagnóstico, exportação de logs redigidos e restauração com cópia anterior. A grade virtual, a estante 3D e o ciclo de vida das telas foram exercitados em perfis sintéticos.

**Validação física e de distribuição pendente**

- Instalar e desinstalar em um Windows limpo com conta padrão. Conferir o aviso do SmartScreen após um download e o perfil portátil em outra unidade.
- Publicar duas versões acessíveis para exercitar consulta, download, confirmação, reversão NSIS e aviso da edição portátil. A publicação fica a cargo do dono do projeto.
- Testar Shift e LB físicos ao abrir. Conferir teclado, mouse, Xbox, DualSense e Switch, incluindo troca de foco, vibração, Guide disputado pelo Steam Input e uso em retrato e em dois monitores.
- Validar abertura, rolagem e estante com bibliotecas reais, discos externos ou rede e emuladores reais. Conferir retorno ao fechar, F11, saves, manuais, BIOS e modelos próprios. Medir a estabilidade durante partidas reais em janela, sem borda e tela cheia exclusiva.
- Conferir resolução/HDR e reversão, planos de energia, início com o Windows, saída de áudio, Wi-Fi e Bluetooth reais. Exercitar armazenamento com arquivos descartáveis.
- Conferir Epic/GOG, integrações externas, contas opcionais, estatísticas com histórico real e backup entre computadores contendo mídias e capturas. As seções anteriores preservam os casos específicos de cada versão.

## Estado anterior (v0.9 — concluída, validação física pendente)

O modo PC inclui Epic Games e GOG opcionais, com leitura local. O Perfil exibe amigos da Steam e atividade. O centro de notificações reúne notícias de jogos favoritos e recentes. Estatísticas e retrospectivas combinam sessões datadas de PC e Retrô e exibem as horas acumuladas da Steam à parte.

Configurações exporta e importa pastas com sufixo `.launcher-backup`. A cópia inclui catálogo portátil, configurações, avatar, sons, artes do Retrô, manuais escolhidos e capturas quando solicitadas. Chaves, ROMs, BIOS e saves ficam fora. A importação exige revisão, cria um ponto de restauração em `userData/restore-points` e reinicia o launcher. Os caminhos de instalação, emuladores, saves e executáveis de integração continuam vinculados ao computador de destino.

GameModeSync e GameModeOn podem ser abertos pela página do jogo e pelo painel rápido após a seleção de um executável nas Configurações. O contrato de comunicação entre os aplicativos continua pendente.

**Testes físicos pendentes da v0.9**

- Abrir jogos reais pela Epic e GOG. Conferir detecção de sessões, F11 e retorno do foco.
- Conferir presença, lista privada e notícias com uma conta Steam real, incluindo anúncios de DLC.
- Usar controle físico e históricos extensos reais nas estatísticas e retrospectivas.
- Exportar e importar um perfil entre computadores, incluindo manual CBZ e muitas capturas. Conferir o reinício, a cópia anterior e o remapeamento de pastas locais do Retrô.
- Abrir GameModeSync e GameModeOn reais pelas páginas PC e Retrô e pelo painel durante uma partida.

## Estado anterior (v0.8 — concluída, validação física pendente)

O modo console inicia com o Windows quando ativado. Sistema e Wi-Fi e Bluetooth ficam nas Configurações e no painel rápido. Mudanças no Windows exigem confirmação inicial em Cancelar. A prévia de tela volta ao estado anterior em 15 segundos. Saída de áudio e pareamento Bluetooth usam as Configurações do Windows.

A tela Armazenamento mede os discos, separa o uso por categoria, mostra capturas e backups por jogo e ordena os instalados pelo tamanho informado pela Steam. O aviso da Home e do painel rápido usa `settings.diskWarning` (10% por padrão, 0 desliga). As limpezas dessa tela usam a Lixeira e preservam backups manuais, de pré-restauração e o automático mais recente. A desinstalação é confirmada pela Steam.

**Testes físicos pendentes da v0.8**

- Início em novo login do Windows, retorno ao encerrar um jogo e desligamento opcional pelo menu.
- Trocar monitor, resolução, taxa, HDR e plano de energia. Verificar a reversão real com e sem foco, inclusive em duas telas. Conferir saídas de áudio.
- Conectar e esquecer redes de teste, conferir WPA2/WPA3, cancelamento e falhas de permissão. Validar estado e pareamento Bluetooth com dispositivos reais.
- Usar controle físico, disco removível e unidade de rede. Conferir alerta de pouco espaço, Lixeira e recuperação com arquivos descartáveis, falha com arquivo bloqueado e confirmação de desinstalação no cliente Steam.

## Estado anterior (v0.7 — concluída, validação física pendente)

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
