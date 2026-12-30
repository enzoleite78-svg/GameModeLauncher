# GameModeLauncher

Launcher para Windows x64, com interface para controle, teclado e mouse. O modo PC reúne jogos da Steam e os da Epic e da GOG, quando habilitados, e os que você adicionar. O modo Retrô organiza a biblioteca por console, com estante 3D, lista simples e emuladores que você já tem ou que o launcher baixa do lugar oficial, com a sua confirmação.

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

## Jogos, BIOS e emuladores

**O launcher não oferece, não procura e não baixa ROMs nem BIOS de lugar nenhum da internet.** Use os seus próprios jogos. A única coisa que ele copia para o PC são os arquivos que você mesmo guardou no seu Google Drive, se você ligar essa opção.

### Seus jogos no Google Drive

Opcional e desligado até você entrar. Em **Configurações → Nuvem e Google Drive → 2. Jogos**, entre na sua conta e escolha as pastas. Os jogos aparecem no Retrô como "Para instalar", e você escolhe quais e em qual disco. Eles ficam em `GameModeLauncher\roms`, separados por console. Desinstalar manda os arquivos para a Lixeira.

- É uma ligação separada da nuvem dos saves e **só de leitura**: o launcher não muda nem apaga nada no seu Drive. O Google pede acesso de leitura ao Drive inteiro, mas o launcher só procura jogos nas pastas que você escolher.
- O Google mostra o aviso **"O Google não verificou este app"**, porque o launcher ainda não passou pela verificação dele. Para continuar, use **Avançado → Acessar**. Se preferir não continuar, o resto do launcher funciona igual.
- Enquanto não houver essa verificação, o Google limita quantas pessoas podem entrar. Se aparecer "Acesso bloqueado", o limite foi atingido.

### Como preparar os jogos no Drive

1. Faça **uma pasta por console**, com o nome dele: `PS3`, `Xbox 360`, `Wii U`, `PS1`.
2. Jogo que é uma pasta (PS3, Xbox 360, Wii U): compacte a pasta inteira, **um compactado por jogo**, com o nome do jogo. No Windows: botão direito na pasta, compactar em **.zip**.
3. Prefira **.zip**. Também servem .rar e .7z, desde que os nomes de dentro não estejam em japonês ou outro alfabeto.
4. **Sem senha e sem dividir em partes.**
5. Jogo de vários discos: um compactado por disco, com o mesmo nome e `(Disc 1)`, `(Disc 2)` no final.
6. Arcade: deixe o `.zip` como está. Ele não é aberto.

O launcher baixa, descompacta, confere e apaga a cópia baixada. O arquivo do Drive não muda. Durante a instalação, o disco precisa caber o compactado **e** o jogo aberto.

### Baixar emuladores

Se faltar o emulador de um jogo, o launcher mostra de onde ele vem, a licença, o tamanho e o disco, e só baixa depois do seu sim. A lista completa fica em **Retrô → Consoles, Emuladores e Jogos → Baixar emulador**.

- São 16: RetroArch, Dolphin, Cemu, Azahar, melonDS, mGBA, Mesen, Snes9x, DuckStation, PCSX2, RPCS3, PPSSPP, Vita3K, xemu, Xenia e Flycast.
- Eles vêm só do projeto original no GitHub ou, no caso do Dolphin e do RetroArch, do site oficial. Nenhum vem junto com o launcher.
- **Switch fica de fora:** os projetos originais foram encerrados. Se você já tem um emulador, pode adicioná-lo.
- BIOS e sistema dos consoles são seus. O launcher diz o que falta e onde pôr.
- O launcher não atualiza os emuladores depois.

Ao abrir um jogo, o launcher ajusta o controle em seis emuladores (Dolphin, Cemu, RPCS3, PCSX2, DuckStation e Azahar). Ele muda só as linhas de controle, com o emulador fechado e guardando o que havia antes. Se você já tinha configurado, ele pergunta. Para desligar: **Configurações → Controles → Emuladores**.

## Modo Console

Opcional: o Windows entra direto no launcher, sem barra de tarefas nem programas de início. Fica em **Configurações → Sistema → Modo Console**.

- Vale para uma entrada ou para sempre que o PC ligar, à sua escolha. Um ícone na área de trabalho, também opcional, reinicia o PC nesse modo.
- Muda só um ajuste do seu usuário, que se desfaz sozinho. Se o launcher fechar ou travar, a área de trabalho volta.
- Comece por **Reiniciar no Modo Console**, que vale uma vez só. Leia antes, na mesma página, como sair se a tela ficar vazia, e deixe um teclado por perto.
- Alguns jogos, como os da loja da Microsoft, podem não abrir sem a área de trabalho.

## Nuvem


### Nuvem de saves

A página de cada jogo mostra se os saves estão na nuvem. Jogos com Steam Cloud usam a da própria Steam e, se você quiser, têm mais uma cópia no Drive. Os outros, e os emuladores, podem ser guardados no seu Google Drive, na pasta `GameModeHub/Saves`, no mesmo formato do [GameModeSync](https://github.com/enzoleite78-svg/GameModeSync). Esta ligação só enxerga os arquivos que o launcher e o GameModeSync criaram com a mesma chave. Quem já usava a pasta antiga `GameModeSync` não precisa fazer nada: ela muda de lugar sozinha quando todos os aparelhos estiverem no GameModeSync 0.16 ou mais novo.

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

### 1.9.1

**Corrigido**
- Ao escolher um botão em "aperte o botão", o que você aperta dentro do jogo não vira mais configuração. Só vale com o launcher na frente.
- Na página dos jogos do Retrô, com a estante 3D e o tema claro, "Adicionar", "Procurar", "Manual", "Capturas" e "Voltar à estante" voltaram a parecer botões.

### 1.9.0

- **Seus jogos do Google Drive no Retrô.** Entre com a sua conta, escolha as pastas em que você guardou as suas ROMs, e elas aparecem como "Para instalar". O launcher baixa, descompacta e põe no disco que você escolher, com o tempo que falta. O launcher não oferece nem procura ROMs em outro lugar.
- **Baixar o emulador que falta.** Ao abrir um jogo sem emulador, o launcher oferece baixar um dos 16 que conhece, direto do projeto oficial e só com o seu sim. Emulador de Switch, BIOS e sistema de console não são baixados.
- **Controle pronto nos emuladores.** Dolphin, Cemu, RPCS3, PCSX2, DuckStation e Azahar são configurados para o controle que está na sua mão. Se você já tinha configurado o seu, o launcher pergunta antes, e dá para desfazer. Os botões podem ser trocados por console e por tipo de controle.
- **Modo Console.** Entre no Windows direto no launcher, sem a área de trabalho, uma vez ou sempre que ligar o PC. Dá para voltar à área de trabalho quando quiser e ter um ícone para reiniciar nesse modo. Vem desligado.

**Durante o jogo**
- Medidor no canto da tela, com processador, placa de vídeo, memória, temperatura da placa e outros. O FPS precisa de uma permissão do Windows, pedida uma vez e só se você quiser.
- O menu do botão Home cobre a tela inteira. Fechar um jogo mostra o que será fechado e espera o emulador terminar de gravar o save antes de forçar.
- Dolphin, RPCS3 e Flycast abrem em tela cheia.
- No Vita3K, o jogo já instalado abre direto, sem instalar de novo.

**Saves**
- Jogos com nuvem da Steam também podem ter uma cópia no seu Google Drive. A Steam continua cuidando do save, e a cópia só volta se você pedir.
- Quando algo parece estranho, como um save antigo de volta ou outra conta da Steam, o launcher pergunta qual fica e não envia nada até você escolher. "Decidir depois" não perde nada.
- Tela única com as pastas de saves de todos os emuladores, com "Arrumar tudo". Uma pasta ligada à nuvem nunca é trocada sozinha: o launcher para e avisa.

**Biblioteca e visual**
- Fundo da Biblioteca: cores, 10 papéis de parede animados, uma foto ou um vídeo seu, com ou sem som.
- Jogos da mesma franquia são agrupados sozinhos. Dá para desfazer e para desligar.
- No Retrô, o primeiro filtro é "Últimos jogados", e o controle passa por todos os filtros sem pular nenhum.
- Mais capas encontradas, mesmo com nomes escritos de outro jeito, e nova tentativa quando a internet falha.
- Conquistas do RetroAchievements: quando a conta não funciona, o launcher diz o motivo e como arrumar.

**Corrigido**
- Tema claro mais fácil de ler em Controles, Conquistas, página do jogo e outras telas.
- Na página dos jogos do Retrô, botões e abas que quase não apareciam, como "Entrar no Google", agora dão para ler.
- No tema escuro, os textos não somem mais sobre imagens claras, como na página do jogo, no Início e na Vitrine.
- O teclado da tela só abre quando você aperta A ou clica no campo, e as teclas de baixo cabem na largura.
- O aviso "A Steam precisa da sua atenção" fica na frente das outras janelas e some quando o jogo abre.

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

GameModeLauncher is a controller-friendly Windows launcher for Steam, optional local Epic and GOG libraries, and retro games with your own emulators. It is installed through GameModeHub and offers safe mode and local diagnostic export. It can install games you stored in your own Google Drive and download emulators from their official projects after you confirm. It never offers or searches for ROMs or BIOS files; those are supplied by the user.

## Créditos e licença

- [BoxShelf](https://github.com/sassiestrhihno/boxshelf-source) (GPL-3.0) — base do Museu usado na estante Retrô, das medidas das caixas em 3D, das fontes e regras de título da busca de artes e da busca de revistas, guias e manuais. A tela "Montar a caixa" é inspirada no Art Studio dele.
- [8bitdo-ultimate2-linux](https://github.com/MiguelSanzBr/8bitdo-ultimate2-linux) (MIT) — referência do protocolo dos botões extras do 8BitDo Ultimate 2.
- [Internet Archive](https://archive.org) — revistas, guias e manuais de acesso público, baixados só quando a pessoa pede.
- [Ludusavi Manifest](https://github.com/mtkennerly/ludusavi-manifest) (MIT, de mtkennerly) — lista de onde cada jogo de PC guarda os saves, baixada só ao conectar um jogo à nuvem.
- [libretro-thumbnails](https://github.com/libretro-thumbnails/libretro-thumbnails), [LaunchBox Games Database](https://gamesdb.launchbox-app.com/) e [GameTDB](https://www.gametdb.com/) (GameCube e Wii) — imagens dos jogos retrô, baixadas só em tempo de execução. O LaunchBox também fornece fundos para jogos de PC.
- [SteamGridDB](https://www.steamgriddb.com) e [ScreenScraper](https://www.screenscraper.fr) — imagens e dados, só com a conta ou chave da própria pessoa.
- [Wikidata](https://www.wikidata.org) e [Wikipédia](https://pt.wikipedia.org) (CC BY-SA) — ano, estúdio, gênero e descrição dos jogos retrô.
- [Emufii](https://github.com/jojodogm-ctrl/emufii) — inspiração visual para o modo Retrô.

GameModeLauncher é licenciado em [GPL-3.0-or-later](LICENSE). As capturas acima usam bibliotecas fictícias e artes de demonstração.
