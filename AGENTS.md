# AGENTS.md — contexto para agentes (Codex, Claude etc.)

Launcher de jogos Big Picture para Windows (substituto pessoal do Playnite), focado em ser **fluido e "crocante"**. Distribuído grátis no GitHub. Idioma da UI e do dono: **português (pt-BR)**.

## Regras do projeto (não quebrar)
- Licença **GPL-3.0-or-later**. Código do **BoxShelf (GPL-3.0)** pode ser reaproveitado com crédito.
- **EmuFii (AGPL-3.0)**: só inspiração de ideias. **Não copiar código.**
- **Nenhuma chave de API no repositório.** Cada usuário informa as suas (Steam Web API, SteamGridDB, ScreenScraper) nas configurações.
- **Não distribuir ROMs, BIOS nem arte de jogos.** Imagens vêm de cache local da Steam/CDN em tempo de execução.
- Recomps e ports ficam **só no modo Retrô**. RetroArch também (excluído do modo PC).
- Não depender do BoxShelf instalado.
- Entrada híbrida: **controle primeiro**, mas mouse e teclado funcionam. Glyphs se adaptam ao controle conectado.
- **F11 é reservado** para capturas de tela.
- Especificação completa: `../txtr ideias/especificacao_completa_do_launcher_de_jogos_v2.txt`. Mockups: `../imagens da interface/` (modo PC) e `../imagens da interface retro/` (modo Retrô, trailer EmuFii v3).

## Stack
Electron 45 · React 19 · TypeScript 7 (só typecheck) · Vite 8 (renderer) · esbuild (main/preload → CJS).

```
npm install
npm run dev        # janela
npm run dev:full   # tela cheia
npm run build      # dist/
npx tsc -p .       # typecheck
npm run capture    # screenshots offscreen em .captures/ (CAPTURE_STEPS=home,library,game,retro,move-down-right)
```
Rode sempre dentro da pasta `launcher/`.

## Estrutura
- `src/main/steam.ts` — lê a Steam localmente, **sem API**: registro (SteamPath, RunningAppID), `libraryfolders.vdf`, `appmanifest_*.acf`, `localconfig.vdf` (tempo jogado / último jogo), `loginusers.vdf` (perfil). Lista de exclusões (Proton, runtimes, RetroArch, Wallpaper Engine...).
- `src/main/vdf.ts` — parser KeyValues.
- `src/main/images.ts` — protocolo `gameimg://steam/<appid>/<capsule|hero|logo|header>` e `gameimg://avatar/self`, com cache em disco (userData/imgcache). Capsule prefere CDN (600x900); o resto prefere `appcache/librarycache`.
- `src/main/index.ts` — janela, IPC (`library:get/refresh`, `game:launch` via `steam://rungameid`, `steam:open`), monitor do jogo rodando (poll 2,5 s; ao fechar, reescaneia e refoca a janela), modo captura.
- `src/preload/index.ts` — expõe `window.api` (tipos em `src/shared/types.ts`).
- `src/renderer/lib/nav.ts` — navegação espacial. Elementos focáveis têm `data-nav`; extras: `data-nav-group`, `data-nav-key`, `data-nav-default`, `data-nav-layer`, `data-nav-up/down/left/right` (caminho forçado). Memória de foco por tela via `enterScreen()`.
- `src/renderer/lib/input.ts` — gamepad (Gamepad API), teclado, mouse → ações (`up/down/left/right/accept/back/lb/rb/x/y/start/select`). Teclado: setas, Enter, Esc, Q/E, F, X, M, Tab.
- `src/renderer/lib/` — `sound.ts` (WebAudio), `color.ts` (cor dominante da capa → brilho do foco), `store.ts` (favoritos/progresso em localStorage), `format.ts`.
- `src/renderer/screens/` — `Home`, `Library`, `GamePage`, `Retro` (prévia).
- `src/renderer/components/` — `Header`, `ui.tsx` (GameCard, Backdrop, Hints, Glyph, Toasts...).
- `src/renderer/styles.css` — tema inteiro (vidro escuro no PC; tema claro pastel no Retrô).

## Estado atual (v0.1 protótipo)
Pronto: modo PC com Home, Biblioteca (filtros/ordem/busca), Página do jogo (favorito, progresso), detecção de jogo rodando, glyphs, sons, prévia do Retrô.
Não testado ainda: controle físico, iniciar jogo pelo JOGAR, sons, tela cheia real.

## Próximas fases
1. Modo Retrô: estante estilo BoxShelf (caixas no plástico), área por console, scanner de ROMs, emuladores.
2. Menu de pausa / painel rápido, capturas no F11.
3. Configurações + onboarding (chaves de API do usuário).
4. Conquistas e amigos (Steam Web API com chave do usuário).
5. Integração com Game Mod Sync (saves no Google Drive), Game Mod Hub e site pessoal.
6. Repositório GitHub, empacotamento e auto-update.

## Convenções
- Textos da UI em pt-BR.
- Performance primeiro: animações em transform/opacity, nada que trave a navegação.
- Antes de concluir mudanças: `npx tsc -p .` e, se mexer em UI, `npm run capture` para conferir.
