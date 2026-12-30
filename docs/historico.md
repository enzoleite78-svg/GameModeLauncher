# Histórico das versões

O que entrou em cada versão, o que foi conferido e os testes que só dão para fazer no uso real. A lista de novidades para quem usa fica no CHANGELOG do [`README.md`](../README.md). As partes antigas foram mantidas como foram escritas e podem citar decisões que mudaram depois; "PLAN.md" nelas é um arquivo local que já foi reescrito.

## v1.9.1

**Publicada em 30/12/2026.** Só correções da 1.9.0.

| O que mudou | Testes escritos |
| :--- | :--- |
| "Aperte o botão", nos botões extras e no controle dos emuladores: um aperto feito dentro do jogo podia virar configuração. Agora a espera para quando o launcher não está na frente e recomeça na volta, depois de soltar tudo. No modo mouse, os apertos não valem e ela desiste em 8 s sem mudar nada. No menu do botão Home continua valendo sempre | `controllers.cjs` e `gameplay-ui.cjs` |
| Retrô com a estante 3D no tema claro: "Adicionar", "Procurar", "Manual", "Capturas" e "Voltar à estante" voltaram a ter fundo de botão | Nenhum novo |

- **Testes da 1.9.1**, terminados às 19h56 de 30/12/2026: tipos e compilação ok; 741 de 741 sem tela; 12 de 12 de tela (gameplay, emulator-pads, controllers, game-controls, steam-attention, keyboard, retro-game, retro-shelf, retro-picker, focus, pause e contrast). Foram só as telas afetadas, **não** a bateria inteira. A aba Mídias foi vista em foto da tela, na estante clara. O "aperte o botão" foi testado com controle simulado.
- **Instalador da 1.9.1:** feito em 30/12/2026 às 19h59, com a chave do Google. `distribution` 9 de 9 e abriu em `--smoke`. 112.840.122 bytes, SHA-256 `c000ed6b23b1865ba5f372bdfd166f1dc19c30a767b2315ae34fa2646c385a64`.

Falta ver os dois no uso real.

## v1.9.0

**Publicada em 30/12/2026.** Reúne tudo desde a 1.8.1. As versões 1.8.2 a 1.8.10 foram só testes no PC do dono e nunca saíram dele.

**Teste do dono:** ele usou a 1.8.10 e escreveu "tudo funcionando". Depois escreveu "eu testei o modo jogo, é bem legal", que entendemos como o Modo Console. Ele não disse quais passos fez, então isto **não** vale como prova de cada item. As frases "nada foi provado" abaixo são de antes desse teste. O que falta conferir está no [roadmap](roadmap.md#o-que-falta).

**Bateria final da 1.9.0**, em 30/12/2026, numa cópia limpa do código e com o segundo monitor ligado:
- Tipos e compilação ok; 737 de 737 sem tela; 66 de 66 de tela.
- **Não rodou nesta bateria:** `console-ask-ui`, que abre na tela principal.
- Rodada longa dos saves (`11,40,60`): 119 de 119. Foi feita antes do último conserto, que mudou só cores e o `contrast-ui`.
- A primeira bateria do dia deu 65 de 66 de tela. O `contrast-ui` reprovou porque a foto da tela saía atrasada, um erro do teste. Ao investigar, apareceu um defeito real: textos apagados no tema escuro sobre imagem clara. Os dois foram corrigidos e tudo foi repetido, menos a rodada longa dos saves.
- **Depois desta bateria** entrou mais um conserto, só de cores (CSS), nos textos da página do jogo do Retrô. A bateria completa **não** foi repetida: ele foi conferido só com os testes das telas afetadas.
- **Testes do conserto do Retrô**, todos ok: `contrast-ui` inteiro (16.998 textos e 1.713 botões com foco), focus, retro-game, retro-shelf, retro-picker, drive-roms, cloud, look e settings, de tela. Os testes sem tela foram repetidos com o código final: 737 de 737. O `contrast-ui` agora também abre a página do jogo do Retrô, a estante 3D e as janelas do Drive; com as cores antigas, reprovou em 70 pontos.
- **Instalador da 1.9.0:** refeito com o código final em 30/12/2026 às 17h42, com a chave do Google. `distribution` 9 de 9 e abriu em `--smoke`. 112.837.370 bytes, SHA-256 `6a08e555d15fcfdb9bb9fff58a3b34187f5db71dcb3acc92bda85187f7ca760d`.

**Consertos de 30/12/2026, depois da 1.8.10**

| O que mudou | Testes escritos |
| :--- | :--- |
| Teclado da tela: o Espaço ficou largo de novo e "Enter · Pronto" cabe na tecla | `keyboard-ui.cjs` |
| "A Steam precisa da sua atenção" fica na frente das outras janelas do launcher e some quando o jogo daquele aviso abre. O aperto que vinha para ele não cai no que está embaixo | `steam-attention-ui.cjs` e `steam-popup-help-ui.cjs` |
| Textos da página do jogo mais fáceis de ler no tema claro | `contrast-ui.cjs` |
| Tema escuro: textos apagados sobre uma arte clara na página do jogo de PC, no Início clássico e na Vitrine (menu do topo, filtros e etiquetas). Painéis, botões e etiquetas ganharam fundo mais firme | `contrast-ui.cjs`, que agora mede também com arte toda branca e toda preta |
| Página do jogo do Retrô: "Entrar no Google" e "Conectar à nuvem", a aba escolhida em Mídias, "Desinstalar" dos jogos do Drive e textos com a estante 3D no tema claro estavam ilegíveis | `contrast-ui.cjs`, que agora abre também essas telas |

Falta ver os cinco no uso real: entraram depois da versão que o dono testou.

**Modo Console**: entrar no Windows direto no launcher, sem a área de trabalho, e voltar a ela quando quiser. Como funciona está na [arquitetura](arquitetura.md#modo-console).

**Estudo e decisão**
- A referência foi o modo de tela cheia do ROG Xbox Ally. O [guia oficial da Microsoft](https://docs.xbox.com/build/gdk-and-engines/handheld/handheld-launchers) diz que ele não carrega a barra de tarefas, parte dos programas de início e outros serviços, para sobrar memória para o jogo, e que o fabricante define qual é o app inicial.
- O estudo não achou registro público para launchers de terceiros. Os caminhos da comunidade exigem certificado próprio, em geral o modo desenvolvedor, e fazer o PC se passar por portátil. Por isso não foram usados.
- A escolha foi o ajuste `Shell` só deste usuário, que vale uma entrada e se desfaz sozinho. Diferente do modo da Microsoft, os serviços do Windows não são tocados.
- A Microsoft não publica número de memória nesse guia; "1 a 2 GB" vem de guia de terceiros. O launcher não promete ganho: mede memória e processos neste PC, com e sem a área de trabalho, e mostra a diferença mesmo quando é pior.

**Escolha ao ligar o PC e ícone.** O dono pediu para escolher se o Windows inicia nesse modo ou não, e um ícone na área de trabalho, como o do Steam Deck, que reinicia o PC já nele.
- "Sempre iniciar assim" virou "Quando eu ligar o PC, abrir: Área de trabalho normal / Modo Console". A regra por baixo é a mesma.
- O ícone **pergunta antes de reiniciar**, porque reiniciar fecha os programas abertos e o que não foi salvo se perde. Vem desligado e vale para uma entrada.

**Conferido:** 44 testes em `tests/console-mode.cjs`, com registro, reinício e área de trabalho de mentira (o roteiro do guardião roda de verdade, com programas falsos), e os de interface em `tests/console-mode-ui.cjs` e `tests/console-ask-ui.cjs`. Revisado duas vezes antes do commit `feff2f0` e de novo na revisão final, que mudou o que conta como entrada boa no "sempre" e pôs a emergência na tela antes de ativar.

**Testes físicos:** o dono testou e gostou, sem registro de cada passo. A lista, a ordem e a recuperação estão no [roadmap](roadmap.md#o-que-falta).

**ROMs do Google Drive.** O dono pediu que o launcher visse as pastas de ROMs dele no Drive e mostrasse os jogos para instalar, escolhendo o disco, com pastas por família e console e o tempo do download. Como funciona está na [arquitetura](arquitetura.md#roms-do-google-drive).

**Decisão**
- O login da nuvem dos saves só enxerga o que o próprio launcher criou (`drive.file`), então não serve para ROMs que já estavam no Drive. Ler essas pastas exige `drive.readonly`, que dá acesso de leitura ao Drive inteiro.
- A ligação é **separada**: o login dos saves continua com a permissão pequena. No começo cada pessoa criava a própria chave. Em 28/12/2026 isso mudou: agora basta entrar no Google, com a chave que vem no launcher. O preço é o aviso de app não verificado e o limite de 100 pessoas, explicados em [compilar-testar-publicar](compilar-testar-publicar.md#publicar).

**Conferido** só com um Drive de mentira neste PC: `tests/drive-roms.cjs` (53 testes hoje: console, conjuntos, quedas e retomada, recusas do Google, discos, conflitos, desinstalação e 20 mil jogos na lista) e os de interface em `tests/drive-roms-ui.cjs` e `tests/google-tab-ui.cjs`. Revisado antes do commit `f2cf89a` e de novo na revisão final, que passou a reconhecer outro pendrive na mesma letra, avisa da API desligada logo após o login e trouxe a ajuda da chave para dentro do launcher. A troca de pendrive também foi testada só com números de mentira.

**Jogos em pasta e compactados.** O dono pediu para guardar no Drive a pasta do jogo em `.zip` ou `.rar` e o launcher baixar, descompactar, apagar o zip baixado e deixar pronto para abrir, em todos os emuladores que rodam em pasta. PS3 e Xbox 360 em pasta, que antes só apareciam com aviso, agora instalam, soltos ou compactados.
- **Conferido** com arquivos de mentira: 19 testes em `tests/drive-packs.cjs` (biblioteca, zip64, Deflate64, nomes em japonês, ataques, senha, partes, quedas em cada ponto, pausa, disco cheio e Desinstalar). Fora dos testes, o revisor abriu três `.zip` feitos pelo Explorer do Windows, com SHA-256 igual ao original: dois de 2,35 GB (Deflate64, sem zip64) e um de 4,87 GB (zip64, com Deflate comum). Um arquivo com os dois juntos não foi testado.
- **Falta provar:** `.rar` comprimido de verdade (os dos testes não têm compressão) e um jogo real abrindo no RPCS3, no Xenia e no Cemu.

**Testes físicos pendentes:** todos, com conta, discos e Lixeira reais. A lista e os limites estão no [roadmap](roadmap.md#o-que-falta).

**Rodada de 28/12/2026.** O guia para o dono está em [guia-novidades](guia-novidades.md). Os testes abaixo usam só dados de mentira. **Nada foi provado em jogo, conta ou Windows reais.**

**Resultado dos testes**
- **Antes do Codex** (commit `5d85fb6`): tipos e compilação ok; 598 sem tela e 62 de 62 de tela passaram.
- **Revisão do Codex:** 20 consertos, 2 deles críticos, nos saves: uma troca podia passar por cima de um save que apareceu no meio, e desfazer uma troca com erro podia apagar o que outro programa tinha gravado. Ele rodou 326 testes de 15 arquivos sem tela, incluindo a rodada longa dos saves, e nenhum de tela.
- **Conferência da equipe:** 16 consertos ficaram como estavam. 3 foram ajustados: fechar o emulador (deixava programas dele abertos), franquia renomeada entre dois PCs e marca velha de conflito da Steam (podia travar a cópia). 1 foi desfeito: a música parava ao trocar de janela, e o certo é continuar.
- **Rodada final** (28/12/2026, depois dos consertos do Codex): tipos e compilação ok; 626 de 626 sem tela e 62 de 62 de tela, todos de primeira.
- **Repetição depois do último conserto de fechar jogo:** 627 de 627 sem tela; 7 de 7 de tela (`pause`, `pause-skins`, `keyboard`, `quick-panel`, `meter`, `retro-game` e `cloud`); e a rodada longa dos saves (`11,40,60`), com 115 de 115 em `cloud.cjs`.

| O que entrou | Testes escritos | Falta no uso real |
| :--- | :--- | :--- |
| Pausa no monitor inteiro, fechar o jogo com tudo o que ele abriu e teclado da tela só com A ou clique | `pause.cjs` (27) | Barra do Windows escondida; fechar jogo de PC, RetroArch e port, e conferir o save |
| Som de passar mais grave; no Retrô, texto fora da caixa, "Últimos jogados" no lugar de "Todos" e perfil pelo controle | `retro-shelf.cjs` (7) e `retro-shelf-ui.cjs` | Ouvir o som e ver a estante na TV |
| Fundo da Biblioteca: cores, papéis animados e vídeo com som | `library-background.cjs` (8) e `library-background-ui.cjs` | Fluidez com vídeo grande e troca com a música |
| Sensores da placa de vídeo e medidor por cima do jogo | `performance-monitor.cjs` (11), `hud.cjs` (15) e `meter-ui.cjs` | Comparar com o Gerenciador de Tarefas; medidor em jogo de PC e emulador |
| FPS com permissão pelo botão | `fps.cjs` (30) | O roteiro inteiro da permissão e o número em jogo real |
| ROMs do Drive só com login, na aba "Nuvem e Google Drive" | `drive-roms.cjs` (53) e `google-tab-ui.cjs` | Login com conta real |
| Franquias organizadas sozinhas | `franchises.cjs` (17) e `franchises-ui.cjs` | Ver se os grupos fazem sentido na biblioteca real |
| Saves: modo cópia com a Steam, dúvida que não se perde, troca interrompida, contas da Steam, busca da pasta e versão guardada por segurança | `cloud.cjs` (115, com sorteio) e `cloud-ui.cjs` | Tudo: Steam, Drive, dois PCs e GameModeSync de verdade |

**Decisões**
- Temperatura da CPU fica de fora: exigiria um driver, e a regra do projeto é não usar nenhum.
- O FPS vem dos eventos do Windows, e não de dentro do jogo. Por isso precisa da permissão e o medidor não aparece em tela cheia exclusiva.
- O robô das franquias usa só o que a Steam já guardou no PC. Na dúvida, sugere em vez de fazer.
- Saves de jogo com nuvem da Steam: a Steam manda e o Drive só guarda. Com as duas trazendo, uma desfazia o que a outra fez.
- Na dúvida sobre um save, nada é enviado até a pessoa escolher. O que perde fica guardado.
- Franquia apagada não volta. Com outro nome, só bloqueia com pelo menos 2 jogos e mais da metade do total, para não barrar grupos que não têm a ver.

**Rodada de 29/12/2026: pedidos para a 1.9.** Versão de teste: 1.8.9. O passo a passo para o dono está nos itens 2, 3, 6 e 9 a 11 do [guia](guia-novidades.md). **Nada foi provado com emulador, controle ou Drive reais.**

**Resultado dos testes**
- **Primeira bateria:** 668 de 670 sem tela; os 2 que falharam, de extração do Drive, passaram repetidos com o PC livre. De tela, 59 de 62 de primeira. `cloud-ui` e `wiiu-ui` passaram repetidos. `backup-ui` falhou nas duas vezes e mostrou um **defeito real**: backups de versões anteriores eram recusados, por causa da marca nova dos argumentos dos emuladores. Foi consertado, com testes novos.
- **Repetição final**, com o código que foi para a 1.8.9: 674 de 674 sem tela; 8 de 8 de tela (`emulator-pads`, `retro-filters`, `library-background`, `focus`, `settings`, `save-home`, `retro-flow` e `pause`); e a rodada longa dos saves (`11,40,60`), com 119 de 119. Na rodada do conserto, `backup-ui`, `cloud-ui` e `wiiu-ui` passaram 3 vezes cada.
- **Não foi feito:** a bateria inteira de tela não foi repetida depois do conserto.
- **Instalador de teste 1.8.9**, com a chave do Google: abriu em perfil vazio.

| O que entrou | Testes escritos | Falta no uso real |
| :--- | :--- | :--- |
| Controle nos emuladores: Dolphin, PCSX2, DuckStation, Azahar, Cemu e RPCS3, com perfis por tipo, pergunta única e desfazer | `emulator-pads.cjs` (26) e `emulator-pads-ui.cjs` | Tudo: cada emulador com cada tipo de controle |
| Vita3K abre o jogo já instalado em vez de instalar de novo | `vita3k.cjs` (4) | Um jogo instalado e um novo |
| Tela cheia de fábrica no Dolphin, RPCS3 e Flycast | `retro.cjs` (20) | Abrir um jogo em cada um |
| Filtros e botões do Retrô e da Biblioteca pelo controle, sem pular nenhum | `retro-filters-ui.cjs` | Andar por todos na biblioteca real |
| Foto no fundo da Biblioteca e a escolha do vídeo com ou sem som | `library-background.cjs` (11) e `library-background-ui.cjs` | Ver na TV, com foto e vídeo do dono |
| Nomes limpos e mais capas nos jogos do Drive | `drive-roms.cjs` (55) e `box-art.cjs` (12) | Conferir na lista real |
| Saves: relógio do PC acertado para trás e arquivo do launcher preso pelo Windows não atrapalham mais a cópia | `cloud.cjs` (119) e `cloud-ui.cjs` | O mesmo da rodada anterior |
| Backup leva as escolhas de controle e aceita os de versões anteriores | `backup.cjs` (11) e `backup-ui.cjs` | Restaurar um backup antigo de verdade |

**Decisões**
- O launcher muda só as linhas de controle do emulador e guarda antes o que havia. Se a pessoa já tinha mexido, pergunta uma vez.
- Vale o lugar do botão, e não a letra, porque a letra muda de marca para marca. **Seguir a letra** é opção.
- No RPCS3, o controle fica num arquivo só do launcher, escolhido ao abrir. Os da pessoa não mudam.
- O Vita3K apaga o jogo instalado ao receber o arquivo de novo. Por isso, na dúvida, o launcher não abre.
- Os argumentos de fábrica antigos são trocados uma única vez. Os que a pessoa mudou ficam.

**Rodada de 30/12/2026: mais pedidos para a 1.9.** Versão de teste: 1.8.10. O passo a passo está nos itens 1, 6 e 12 a 15 do [guia](guia-novidades.md). **Nada foi provado no uso real, e ninguém abriu de verdade os emuladores baixados.**

**Revisões:** o download de emuladores foi aprovado, com um conserto. As pastas de saves foram reprovadas duas vezes, corrigidas e aprovadas.

**Bateria final**, numa cópia limpa do código:
- Tipos e compilação ok; 737 de 737 sem tela; 65 de 65 de tela, todos de primeira; e a rodada longa dos saves (`11,40,60`), com 119 de 119 em `cloud.cjs`.
- Os de tela rodaram com as janelas fora de qualquer tela, porque o segundo monitor estava desligado. Esse ajuste ficou só na cópia.
- **Não rodou:** `console-ask-ui`, que abre na tela principal.
- Instalador de teste: 1.8.10. Nada foi testado com emulador baixado, conta, nuvem ou controle reais.

| O que entrou | Testes escritos | Falta no uso real |
| :--- | :--- | :--- |
| Baixar o emulador que falta: 16, só da fonte oficial e com o sim da pessoa | `emulator-download.cjs` (23) e `emulator-store-ui.cjs` | Baixar, abrir e jogar em cada um |
| Pastas de saves num lugar só, com Arrumar tudo, Escolher pasta e Ligar de novo | `emulator-folders.cjs` (25) e `emulator-folders-ui.cjs` | Pastas, nuvem e disco externo de verdade |
| Menu Home: segunda confirmação se o jogo não volta a rodar; só para o emulador que o launcher abriu | `pause.cjs` (32) e `game-front.cjs` (11) | Jogos e emuladores reais; suspender e voltar |
| RetroAchievements: diz a causa de cada falha e pede para arrumar a conta | `retro-achievements.cjs` (9) | Conta do dono com a chave certa |
| Capas: nova tentativa sozinha, jogo novo na frente, um site fora não para os outros | `box-art.cjs` (18) | Conferir na biblioteca do dono |
| Cores do tema claro | `contrast-ui.cjs` | Olhar na TV |

**O que estava errado**
- Na 1.8.8 e na 1.8.9, com o emulador portátil em disco desligado e outra instalação no PC, a pasta da outra podia entrar no lugar da certa. Agora, sem o programa no lugar, nenhuma pasta é procurada nem trocada.
- A chave do RetroAchievements salva era curta demais, e o launcher não dizia. Agora ela nem é enviada, porque pode ser a senha.

**Decisões**
- Uma pasta ligada à nuvem nunca é trocada sozinha. A nuvem para, avisa, e só a pessoa liga de novo. Trocar por conta própria podia enviar um save velho por cima do bom.
- Emulador só vem do projeto original ou do site oficial, nunca de cópia. Por isso o de Switch fica de fora. BIOS e sistema dos consoles também.
- Das capas, 232 de 5.947 jogos ficaram sem nenhuma candidata.

## v1.8.1

**Publicada em 24/12/2026.** Nome e troca da pasta da nuvem, família Steam na Biblioteca e conquistas de toda a conta do RetroAchievements. A troca foi testada com o GameModeSync 0.16.2 de verdade, com saves e nuvem de mentira.

**Testes físicos pendentes da v1.8.1**

- Conquistas com uma conta real do RetroAchievements.
- Trocar a pasta da nuvem no Google Drive real, inclusive numa pasta cuidada pelo GameModeSync e com o Cemu.

## v1.8

**Publicada em 24/12/2026.** Primeira versão distribuída só pelo GameModeHub. Duas telas, Menu HOME por console, botões extras, HDR por jogo, Wii U em pasta, robôs de fundos e de saves e teste de integridade da nuvem.

Testes físicos pendentes da v1.8: HDR por jogo, Wii U, 3DS e DS com uma e duas telas conferindo o save, tela apagada ou virtual acesa só durante o jogo, Moonlight, gravação no G7 real e o Ultimate 2, nunca testado em um controle de verdade.

## v1.7

Nuvem de saves e dados do launcher no Google Drive e situação da Steam Cloud em cada jogo. Testada com um Drive simulado e, nos dois sentidos, com o motor original do GameModeSync. Login no Google e dados do launcher conferidos no Drive real. Falta testar de verdade: a pasta antiga mudar para `GameModeHub/Saves`, saves pelo Drive real, partida real e ida e volta com o Steam Deck.

## v1.6

Jogos de fora da Steam, biblioteca da Epic e da GOG, "Continuar" no RetroArch e todos os saves de uma vez. Leitura da Epic nova conferida com uma conta real. Falta testar de verdade: instalar e abrir pela Epic, GOG Galaxy (só dados fictícios), `-e` no RetroArch real e um jogo que pede administrador.

## v1.5

Pasta única de saves pronta e testada com arquivos fictícios e com cópias de saves reais. Falta abrir cada emulador real depois da mudança e conferir o save dentro do jogo. A regra do Ryujinx (`bis/user/save`) não foi conferida no código oficial, que não estava acessível.

## v1.4

Avatares, ícone novo, layouts e temas por modo, jogos não instalados, revistas e guias no Museu e montagem da caixa. Lista em PLAN.md.

**Testes físicos pendentes da v1.4**

- Vitrine e modo claro na TV, com controle, em retrato e com texto ampliado.
- Instalar um jogo pela Biblioteca com a conta real. Epic e GOG não listam o que não está instalado.
- Girar a caixa com o analógico direito real. "Continuar" com save states reais de cada emulador. GameModeSync abrindo junto.
- Baixar revista, guia e manual, cancelar no meio e ler no Museu.

## v1.3

Os 19 pedidos do teste físico da v1.2.0 estão prontos (lista em PLAN.md): partida por cima da Steam e jogo congelado no menu do botão Home, Configurações em categorias, perfis por pessoa, música, acesso rápido em abas, Bluetooth, teclado no Discord, seletor e artes do Retrô e filtro de conquistas por DLC.

**Testes físicos pendentes da v1.3**

- Jogos reais: diálogo da Steam coberto, jogo vindo à frente, congelar e soltar no menu do botão Home (jogos online podem cair se ficarem parados muito tempo).
- Parear e remover um controle e um fone Bluetooth, com e sem código; desligar e ligar o rádio.
- Clicar em um campo do Discord real com o controle. Trocar de perfil com outra conta da Steam.
- Busca de artes numa biblioteca retrô grande.

## v1.1 e v1.2

C1–C7, X1 e X2 prontas: Steam silenciosa, pop-up de conquistas, Discord, atalhos só na partida, escolhas do GameModeHub, nomes GameModeSync/GameModeOn, controle na Steam e teste do Guide, som ao entrar em cada console (`consoleSounds.ts`, `renderer/lib/consoleSound.ts`) e ajuda para desligar o pop-up da Steam (`SteamPopupHelp.tsx`). Discord ligado ao app GameModeLauncher; falta só subir a arte `logo` (Rich Presence → Art Assets) para o Retrô ter imagem. Detalhes em PLAN.md.

## v1.0

O GameModeLauncher gera instalador por usuário e edição portátil. O atualizador da edição instalada baixa em segundo plano e pede confirmação com os jogos fechados. O portátil mantém o perfil em `dados` e abre a página da nova versão. A primeira distribuição está configurada sem assinatura de código.

O modo seguro abre com `--safe` ou pela consulta inicial de Shift e LB no Windows. As Configurações reúnem diagnóstico, exportação de logs redigidos e restauração com cópia anterior. A grade virtual, a estante 3D e o ciclo de vida das telas foram exercitados em perfis sintéticos.

**Validação física e de distribuição pendente**

- Instalar e desinstalar em um Windows limpo com conta padrão. Conferir o aviso do SmartScreen após um download e o perfil portátil em outra unidade.
- Publicar duas versões acessíveis para exercitar consulta, download, confirmação, reversão NSIS e aviso da edição portátil. A publicação fica a cargo do dono do projeto.
- Testar Shift e LB físicos ao abrir. Conferir teclado, mouse, Xbox, DualSense e Switch, incluindo troca de foco, vibração, Guide disputado pelo Steam Input e uso em retrato e em dois monitores.
- Validar abertura, rolagem e estante com bibliotecas reais, discos externos ou rede e emuladores reais. Conferir retorno ao fechar, F11, saves, manuais, BIOS e modelos próprios. Medir a estabilidade durante partidas reais em janela, sem borda e tela cheia exclusiva.
- Conferir resolução/HDR e reversão, planos de energia, início com o Windows, saída de áudio, Wi-Fi e Bluetooth reais. Exercitar armazenamento com arquivos descartáveis.
- Conferir Epic/GOG, integrações externas, contas opcionais, estatísticas com histórico real e backup entre computadores contendo mídias e capturas. As seções anteriores preservam os casos específicos de cada versão.

## v0.9

O modo PC inclui Epic Games e GOG opcionais, com leitura local. O Perfil exibe amigos da Steam e atividade. O centro de notificações reúne notícias de jogos favoritos e recentes. Estatísticas e retrospectivas combinam sessões datadas de PC e Retrô e exibem as horas acumuladas da Steam à parte.

Configurações exporta e importa pastas com sufixo `.launcher-backup`. A cópia inclui catálogo portátil, configurações, avatar, sons, artes do Retrô, manuais escolhidos e capturas quando solicitadas. Chaves, ROMs, BIOS e saves ficam fora. A importação exige revisão, cria um ponto de restauração em `userData/restore-points` e reinicia o launcher. Os caminhos de instalação, emuladores, saves e executáveis de integração continuam vinculados ao computador de destino.

GameModeSync e GameModeOn podem ser abertos pela página do jogo e pelo painel rápido após a seleção de um executável nas Configurações. O contrato de comunicação entre os aplicativos continua pendente.

**Testes físicos pendentes da v0.9**

- Abrir jogos reais pela Epic e GOG. Conferir detecção de sessões, F11 e retorno do foco.
- Conferir presença, lista privada e notícias com uma conta Steam real, incluindo anúncios de DLC.
- Usar controle físico e históricos extensos reais nas estatísticas e retrospectivas.
- Exportar e importar um perfil entre computadores, incluindo manual CBZ e muitas capturas. Conferir o reinício, a cópia anterior e o remapeamento de pastas locais do Retrô.
- Abrir GameModeSync e GameModeOn reais pelas páginas PC e Retrô e pelo painel durante uma partida.

## v0.8

O modo console inicia com o Windows quando ativado. Sistema e Wi-Fi e Bluetooth ficam nas Configurações e no painel rápido. Mudanças no Windows exigem confirmação inicial em Cancelar. A prévia de tela volta ao estado anterior em 15 segundos. Saída de áudio e pareamento Bluetooth usam as Configurações do Windows.

A tela Armazenamento mede os discos, separa o uso por categoria, mostra capturas e backups por jogo e ordena os instalados pelo tamanho informado pela Steam. O aviso da Home e do painel rápido usa `settings.diskWarning` (10% por padrão, 0 desliga). As limpezas dessa tela usam a Lixeira e preservam backups manuais, de pré-restauração e o automático mais recente. A desinstalação é confirmada pela Steam.

**Testes físicos pendentes da v0.8**

- Início em novo login do Windows, retorno ao encerrar um jogo e desligamento opcional pelo menu.
- Trocar monitor, resolução, taxa, HDR e plano de energia. Verificar a reversão real com e sem foco, inclusive em duas telas. Conferir saídas de áudio.
- Conectar e esquecer redes de teste, conferir WPA2/WPA3, cancelamento e falhas de permissão. Validar estado e pareamento Bluetooth com dispositivos reais.
- Usar controle físico, disco removível e unidade de rede. Conferir alerta de pouco espaço, Lixeira e recuperação com arquivos descartáveis, falha com arquivo bloqueado e confirmação de desinstalação no cliente Steam.

## v0.7

O launcher tem menu de pause e painel lateral sobre jogos em janela ou sem borda, HUD compacto, modo mouse, teclado virtual e perfis de controle. Os perfis aplicam zona morta, repetição, troca Xbox/Nintendo, remapeamento e vibração nas ações do launcher. O jogo continua recebendo o controle segundo suas próprias configurações.

**Testes físicos pendentes da v0.7**

- Guide com e sem Steam aberta, incluindo possíveis capturas pelo Steam Input. Conferir atalhos customizados e restauração de foco em vários monitores.
- Overlay em jogo em janela, sem borda e tela cheia exclusiva. Tela cheia exclusiva pode ocultar as janelas do launcher.
- Fechar um jogo travado pelo fluxo de confirmação e conferir o retorno de foco. Validar também suspender e desligar.
- Modo mouse no EA App e Ubisoft Connect. Teclado externo num campo de login de launcher e retorno da entrada ao jogo.
- DualSense e controle de Switch. Sem XInput, esses controles dependem da janela focada e da Gamepad API. Validar Steam Input ou DS4Windows para uso externo.
- Conferir P1 a P4, bateria de controle e PC, vibração real, HUD em partida, rede e discos removíveis.

## v0.6

O modo Retrô tem página por jogo, artes locais e ScreenScraper, manuais, capturas, agrupamento regional, ajustes por emulador e jogo, verificação de BIOS, backups de saves e progresso do RetroAchievements para cartuchos identificados por hash. A integração consulta o progresso. Desbloquear conquistas continua a cargo do emulador.

**Testes físicos pendentes**

- Credenciais reais do ScreenScraper e RetroAchievements, cotas, resultados e ícones reais.
- Controle físico em toda a navegação, retorno do foco após fechar emuladores e F11 durante uma partida.
- RetroArch com núcleos e shaders, saves/save states de emuladores reais, BIOS reais, manuais em PDF/CBZ e leitor padrão.
- Biblioteca grande com hashing ativo durante o uso, disco externo ou rede, modelos `.glb` e ports reais. Testar interrupção da restauração e o comportamento em retrato num monitor físico.

## v0.5

Pronto: modo Retrô base — configuração de consoles/emuladores (presets, "Detectar", argumentos, pasta de trabalho), scanner incremental com monitoramento de pastas, lançamento pelo emulador com sessão e F11, estante do Museu com ficha do jogo (jogar, abrir com, favorito, abrir pasta, ocultar), lista simples sem WebGL, modelos .glb do usuário e Ports/Recomps com revisão obrigatória.
**Teste físico pendente:** emuladores reais (e RetroArch com cores), foco ao fechar um emulador em tela cheia, fs.watch em disco externo/rede, estante com centenas de jogos (desempenho), .glb reais, analógico direito girando a caixa, ports reais; estante em retrato (a caixa na mão sai cortada à direita — layout do Museu supõe paisagem).

## v0.4

Pronto: tudo da v0.3 mais capturas no F11 com galeria, avatar próprio e painel de perfil, aba Detalhes, acessibilidade (texto, contraste, movimento, repetição), perfis de fluidez com pausa durante o jogo, escurecer/modo descanso/pixel shift, volume, sound packs (3 próprios + do usuário) e vibração do controle.
**Teste físico pendente** (usuário fora de casa): controle real, JOGAR → fechar jogo → foco volta ao launcher, histórico da partida, tela cheia real, sons, chaves reais da Steam e da SteamGridDB; F11 durante um jogo real (toast, captura preta em tela cheia exclusiva), vibração no controle, diálogos de avatar e sound pack, um site real na aba Detalhes.
