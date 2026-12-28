# GameModeLauncher

Launcher para Windows x64, com interface para controle, teclado e mouse. O modo PC reúne jogos da Steam e os da Epic e da GOG, quando habilitados, e os que você adicionar. O modo Retrô organiza a biblioteca por console, com estante 3D, lista simples e emuladores configurados pelo usuário.

![Tela Início com biblioteca de demonstração](docs/capturas/inicio.png)

## Instalação no Windows

O launcher é instalado pelo GameModeHub. Baixe o **[GameModeHub.exe](https://github.com/enzoleite78-svg/GameModeHub/releases/latest/download/GameModeHub.exe)**, abra e clique em **BAIXAR** no cartão do GameModeLauncher.

- O Hub instala na sua conta do Windows, com as opções que você marcar. Quando sai uma versão nova, o launcher avisa e abre o Hub, que baixa e instala.
- Os executáveis desta versão são distribuídos sem assinatura de código. O Windows pode mostrar um aviso do SmartScreen. Confira a origem do arquivo antes de decidir se quer continuar. [Documentação do Windows](https://support.microsoft.com/en-us/windows/security/information-about-the-attachment-manager-in-microsoft-windows)

Para abrir em modo seguro, use `--safe` ou segure Shift ou LB ao abrir. Em **Configurações → Sistema → Diagnóstico e restauração**, você pode exportar um relatório com logs redigidos ou restaurar os padrões por área com cópia anterior.

## Controles

| Ação | Controle Xbox | Teclado |
|---|---|---|
| Navegar | Direcional ou analógico | Setas |
| Selecionar | A | Enter |
| Voltar | B | Esc |
| Trocar aba | LB ou RB | Q ou E |
| Buscar na Biblioteca | Y | F |
| Alternar PC e Retrô | View | M |
| Capturar uma partida detectada | — | F11 |
| Abrir o menu durante o jogo | Home (Guide) | Ctrl+Shift+Home |
| Abrir o acesso rápido durante o jogo | Home (Guide) + Y | Ctrl+Shift+End |

![Estante Retrô com jogos fictícios](docs/capturas/retro.png)

## Contas e chaves opcionais

A biblioteca local da Steam funciona sem chave. O launcher guarda as credenciais informadas nas configurações com a proteção do Windows.

- **Steam Web API** — Entre na sua conta e registre uma chave pessoal. No launcher, use o campo **Steam Web API** em **Configurações → Contas e chaves** para conquistas e recursos da conta. [Registrar a chave na Steam](https://steamcommunity.com/dev/apikey)
- **SteamGridDB** — Entre na sua conta, gere a chave nas preferências da API e informe-a em **Configurações → Contas e chaves** para escolher capas, heróis e logos. [Preferências da API do SteamGridDB](https://www.steamgriddb.com/profile/preferences/api)
- **ScreenScraper** — Crie sua conta. A documentação do serviço orienta solicitar as credenciais de desenvolvedor pelo fórum. Informe os dados autorizados em **Retrô → Consoles, Emuladores e Jogos → Fontes de artes e dados**. [Cadastro](https://www.screenscraper.fr/membreinscription.php) · [Documentação da API](https://www.screenscraper.fr/webapi2.php)
- **RetroAchievements** — Obtenha a Web API Key nas configurações da sua conta. Informe usuário e chave em **Retrô → Consoles, Emuladores e Jogos → Fontes de artes e dados**. [Guia do RetroAchievements](https://api-docs.retroachievements.org/getting-started)

Use suas próprias ROMs, BIOS e instalações de emuladores. O launcher não baixa esses arquivos.

### Nuvem de saves

A página de cada jogo mostra se os saves estão na nuvem. Jogos com Steam Cloud usam a da própria Steam. Os outros, e os emuladores, podem ser guardados no seu Google Drive, na pasta `GameModeHub/Saves`, no mesmo formato do [GameModeSync](https://github.com/enzoleite78-svg/GameModeSync). O launcher só enxerga os arquivos que ele e o GameModeSync criaram com a mesma chave. Quem já usava a pasta antiga `GameModeSync` não precisa fazer nada: ela muda de lugar sozinha quando todos os aparelhos estiverem no GameModeSync 0.16 ou mais novo.

**Launcher na conta** (opcional, nas Configurações, na parte da nuvem) guarda preferências, favoritos, progresso, coleções, notas, horas e conquistas de cada perfil em `GameModeHub/Configs/Launcher`, para continuar em outro PC. Chaves, senhas, caminhos, jogos e emuladores nunca são enviados.

Nas versões publicadas basta clicar em **Entrar no Google**. Quem compila o próprio launcher precisa de uma chave de aplicativo do Google (JSON do tipo "App para computador", com a API do Drive ativada): aponte `LAUNCHER_GOOGLE_KEY` para o arquivo antes de `npm run dist`, ou gere sem ela com `npm run dist -- --sem-chave` e escolha o arquivo nas Configurações, na parte da nuvem. A chave nunca vai para o repositório.

## Desenvolvimento

Requer Node.js 22.12 ou mais recente e npm. Execute os comandos na raiz do repositório.

```sh
npm install
npm run dev
npx tsc -p .
npm run build
node --test --test-concurrency=1 tests/*.cjs
npm run dist
```

`npm run dist` gera o instalador em `release/`. Para capturar telas fora da área de trabalho, use `npm run capture`. Os resultados ficam em `.captures/`. Use `CAPTURE_PORTRAIT=1` para retrato.

Depois do build, rode o ensaio de desempenho e os 50 ciclos de telas com PowerShell.

```powershell
$env:PERF_VALIDATION = '1'
node --test tests/performance.cjs
```

[Comece por aqui](CLAUDE.md) · [Arquitetura](docs/arquitetura.md) · [Compilar, testar e publicar](docs/compilar-testar-publicar.md) · [Histórico](docs/historico.md) · [Especificação](docs/especificacao.md) · [Roadmap](docs/roadmap.md)

## CHANGELOG

### 1.8.1

- A pasta da nuvem de cada save aparece pelo nome, e dá para trocar por outra ou criar uma nova. Nas pastas do GameModeSync, a troca direta precisa da versão 0.16.2 dele.
- Jogos da família Steam aparecem na Biblioteca, com um filtro para mostrar, ver só os dela ou esconder.
- As conquistas do perfil trazem todos os jogos da sua conta do RetroAchievements, e não só os abertos pelo launcher.
- O aviso de save state explica que os saves normais, feitos dentro do jogo, ficam em outra pasta.

### 1.8.0

- Instalação e atualização agora são feitas pelo GameModeHub.
- Wii U, 3DS e DS com uma ou duas telas: o launcher pergunta antes de abrir o jogo e pode acender a segunda tela só durante a partida. Também funciona com tela virtual e Moonlight.
- Menu HOME nos jogos do Retrô, com o visual de cada console, e botões extras do controle (GameSir G7 Pro e 8BitDo Ultimate 2).
- HDR automático por jogo, e troca da saída de som no acesso rápido.
- Wii U lê jogos em pasta. Atualizações e DLCs que faltam aparecem na capa e podem ser instaladas no Cemu.
- Saves na nuvem na página de cada console. O launcher procura as pastas, e a que faltar pode ser escolhida à mão.
- "Testar integridade na nuvem" confere os saves de um jogo sem mudar nada.
- Fundos melhores para os jogos de PC, busca de capas por nomes parecidos e informações dos jogos do Retrô preenchidas sozinhas.
- Caixas do Retrô em três tamanhos.
- Fechar um jogo pelo menu do botão Home fecha o menu junto e também funciona com jogos da Epic, da GOG e adicionados à mão.
- Corrigido: o HDR aparecia ligado em telas que só usam o ajuste automático de cor do Windows 11.
- Corrigido: alguns jogos com Steam Cloud apareciam sem nuvem.

### 1.7.0

- Nuvem de saves: guarde os saves de jogos de PC e emuladores no seu Google Drive. O launcher traz o save mais novo antes de abrir o jogo, envia ao fechar e pergunta quando dois aparelhos jogaram ao mesmo tempo.
- As versões anteriores de cada save ficam guardadas e dá para voltar a uma delas.
- Cada jogo mostra a situação da nuvem. Os que têm Steam Cloud usam a da própria Steam.
- Usa a mesma nuvem do GameModeSync e nunca mexe nas pastas que ele já cuida neste PC. Em outros aparelhos, use o GameModeSync 0.16 ou mais novo.
- Launcher na conta, opcional: preferências, favoritos, progresso, coleções, notas, horas e conquistas de cada perfil acompanham você em outro PC.
- No Drive, tudo fica na pasta `GameModeHub`: os saves em `Saves` e os dados do launcher em `Configs`.

### 1.6.0

- Adicione à Biblioteca jogos de fora da Steam: escolha um programa do PC ou o arquivo do jogo. Nome, capa e argumentos podem ser trocados depois.
- Jogos da Epic e da GOG que estão na sua conta e não foram instalados aparecem em "Não instalados". O programa de cada loja precisa estar instalado e conectado.
- "Continuar" também abre o último save state nos jogos do RetroArch, exceto no modo hardcore das conquistas.
- "Guardar todos os saves" copia de uma vez os emuladores que você marcar.
- Corrigido: jogos da versão nova do programa da Epic, instalada por usuário, não apareciam.
- Corrigido: em Emuladores, o botão B podia fechar a tela por trás de um diálogo aberto.

### 1.5.0

- Todos os saves em uma pasta: em cada emulador, um botão copia os saves, confere a cópia e muda a pasta na configuração dele. Funciona com PCSX2, DuckStation, RetroArch, mGBA, melonDS, Dolphin, Cemu, RPCS3, Azahar/Citra e PPSSPP.
- Os arquivos originais ficam no lugar, versões substituídas são guardadas e dá para voltar atrás.
- Atalhos na mesma pasta para o que o emulador não deixa mudar: save states do Dolphin, RPCS3 e Azahar/Citra, e saves do Ryujinx, Xenia, Flycast, Vita3K, xemu, Mesen e Snes9x.
- O jogo não abre se o disco dessa pasta estiver desconectado.
- Corrigido: arquivos guardados no OneDrive podiam ser ignorados no backup de saves e nas buscas de jogos, BIOS e emuladores.

### 1.4.0

- Layout Vitrine e modo claro, escolhidos à parte para o PC e o Retrô. O menu da Vitrine fica em cima ou na lateral.
- Caixas em 3D no Retrô, com o formato de cada console. O analógico direito, ou arrastar com o mouse, gira a caixa.
- "Montar a caixa": frente, verso, lombada, disco ou cartucho e livrinho de cada jogo.
- Revistas, guias e manuais de acesso público do Internet Archive, baixados a pedido e lidos no launcher.
- "Continuar" abre o último save state no PCSX2, DuckStation, Dolphin, PPSSPP e mGBA.
- Ports e recomps podem aparecer na estante do console de origem.
- 50 ícones de avatar, criador de avatar e ícone novo do launcher.
- Jogos da conta Steam ainda não instalados na Biblioteca, com botão Instalar (exige a chave da Steam).
- Opção de abrir o GameModeSync minimizado junto com o launcher.

### 1.3.0 (incluída na 1.4.0)

- Perfis separados por pessoa, cada um com seus amigos, conquistas e configurações.
- Configurações divididas por categoria e acesso rápido em abas.
- O launcher cobre a abertura da Steam, traz o jogo para a frente e o suspende enquanto o menu do botão Home está aberto.
- Nova tela inicial do Retrô e busca automática de capas, discos e cartuchos.
- Parear e remover dispositivos Bluetooth sem sair do launcher.
- Filtro de conquistas por DLC, música de fundo no modo PC e teclado virtual no Discord.

### 1.2.0

- Aba do Discord dentro do launcher, com chamadas de voz. Durante a chamada, o aviso "Em chamada" fica no topo.
- DualSense e Switch Pro lidos direto por USB ou Bluetooth, com giroscópio, calibração e uso por cima do jogo (opção desligada por padrão).
- Troféus do PS3 pelo RPCS3, com pop-up próprio durante a partida.
- Conquistas do RetroArch ligadas pelo launcher, com revisão e cópia de segurança do arquivo de configuração. A senha continua só no RetroArch.
- Ajustes de controle por jogo: vibração, gestos do pause e do painel e modo mouse.
- Tela Conquistas pelo Perfil e pelo painel rápido, reunindo Steam, RetroAchievements e PS3.

### 1.1.0

- Pop-up de conquistas durante a partida, para Steam e RetroAchievements, num canto à escolha e com som próprio.
- Status no Discord mostrando o jogo atual, desligado por padrão. Jogos ocultos nunca aparecem.
- Steam silenciosa: ao jogar com a Steam fechada, ela abre em segundo plano e as janelas dela não roubam a tela.
- Som ao entrar em cada console do Retrô, com a opção de importar um som próprio.
- Botão para configurar o controle do jogo no Steam Input e teste do botão Guide.
- Atalhos globais só durante a partida, atualização automática opcional e ajuda para desligar o pop-up da Steam.

### 1.0.0

- Instalador por usuário, edição portátil e atualização via GitHub Releases, com opção de voltar à versão anterior.
- Modo seguro, diagnóstico, logs rotativos com dados sensíveis ocultados e restauração de padrões por área.
- Validação com bibliotecas sintéticas, rolagem da grade virtual e ciclos de abertura e fechamento de telas. A estante libera recursos ao fechar, e o monitoramento de pastas reaproveita apenas os observadores ativos.

## English summary

GameModeLauncher is a controller-friendly Windows launcher for Steam, optional local Epic and GOG libraries, and retro games with your own emulators. It is installed through GameModeHub and offers safe mode and local diagnostic export. ROMs, BIOS files and emulators are supplied by the user.

## Créditos e licença

- [BoxShelf](https://github.com/sassiestrhihno/boxshelf-source) (GPL-3.0) — base do Museu usado na estante Retrô, das medidas das caixas em 3D, das fontes e regras de título da busca de artes e da busca de revistas, guias e manuais. A tela "Montar a caixa" é inspirada no Art Studio dele.
- [8bitdo-ultimate2-linux](https://github.com/MiguelSanzBr/8bitdo-ultimate2-linux) (MIT) — referência do protocolo dos botões extras do 8BitDo Ultimate 2.
- [Internet Archive](https://archive.org) — revistas, guias e manuais de acesso público, baixados só quando a pessoa pede.
- [Ludusavi Manifest](https://github.com/mtkennerly/ludusavi-manifest) (MIT, de mtkennerly) — lista de onde cada jogo de PC guarda os saves, baixada só ao conectar um jogo à nuvem.
- [libretro-thumbnails](https://github.com/libretro-thumbnails/libretro-thumbnails) e [LaunchBox Games Database](https://gamesdb.launchbox-app.com/) — imagens dos jogos retrô, baixadas só em tempo de execução.
- [Emufii](https://github.com/jojodogm-ctrl/emufii) — inspiração visual para o modo Retrô.

GameModeLauncher é licenciado em [GPL-3.0-or-later](LICENSE). As capturas acima usam bibliotecas fictícias e artes de demonstração.
