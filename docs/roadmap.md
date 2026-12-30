# Roadmap por versões

Divisão da [especificação](especificacao.md) em versões entregáveis. Os números entre parênteses apontam a seção da especificação.
A versão em andamento é detalhada em `PLAN.md` (arquivo local, não versionado); ao concluir uma versão, marque-a aqui como ✅. O que foi conferido em cada uma está no [histórico](historico.md).

> A ordem segue as fases da seção 6 da especificação. Única mudança: o **modo Retrô básico** foi antecipado (v0.5), porque a estante de caixas é prioridade do dono. Reordenar é decisão do usuário.

Regras que valem em **todas** as versões (seção 6, observação final): segurança, permissões, backups essenciais, arquitetura modular e desempenho desde o início, e não só no fim.

---

## O que falta

**A 1.9.0 foi publicada em 30/12/2026.** O dono usou a versão de teste 1.8.10 e escreveu "tudo funcionando". Depois disse que testou o Modo Console e gostou. Não há registro de cada passo. Por isso as listas abaixo continuam: marque só o que for conferido de verdade.

**A 1.9.1 foi publicada em 30/12/2026.** São dois consertos, descritos no [histórico](historico.md#v191). Falta conferir no uso real: com a espera de "aperte o botão" aberta, ir para um jogo, apertar botões e voltar; nada pode ter mudado.

**Testar no uso real, da 1.8.1 e de antes**
- Conquistas da conta do RetroAchievements, filtro da família Steam e troca da pasta da nuvem no Google Drive.
- Fechar o jogo pelo botão Home e HDR mostrado certo em TV e monitor.
- Wii U, 3DS e DS com uma e duas telas, tela virtual e Moonlight.
- Botões extras no G7 Pro e no 8BitDo Ultimate 2.
- Saves de PS2 (cartão de memória) e ida e volta com o Steam Deck.
- Os itens mais antigos estão em cada versão do [histórico](historico.md).

**Roteiro de teste do Modo Console e das ROMs do Drive** (entraram na 1.9.0; nenhum passo foi conferido um a um)

A 1.8.1 não tem estas funções: use a 1.9.0.

**Antes:** salve tudo, deixe um teclado por perto e tire uma foto desta parte com o celular.

Se a tela ficar vazia no Modo Console:
1. Ctrl+Shift+Esc, escolha **GameModeLauncher** e **Finalizar tarefa**. A área de trabalho volta em segundos. Só esperar também funciona, mas pode levar até 2 minutos.
2. **Não feche a janela preta "Modo Console"**: é ela que traz a área de trabalho de volta.
3. Não voltou? Na mesma janela, **Executar nova tarefa** → `explorer`.
4. Abriu só uma pasta? **Executar nova tarefa** de novo, com a linha abaixo inteira. Uma janela pisca e fecha: é normal. Depois reinicie o PC por Ctrl+Alt+Del, no botão de energia.
5. **Sem teclado:** segure o botão de ligar até o PC desligar. Se o modo foi usado uma vez só, a próxima entrada é a normal. Se a escolha ao ligar o PC é "Modo Console", pode ser preciso desligar assim duas vezes.

```
reg delete "HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" /v Shell /f
```

**Parte 1: Modo Console**, com "Quando eu ligar o PC, abrir" em **Área de trabalho normal** até o passo 8
1. **Sair da conta e entrar.** O launcher abre sozinho? Se o Windows 11 (26300) não aceitar o ajuste, abre a área de trabalho normal. Repare na janela preta e em algum aviso do antivírus.
2. **Voltar à área de trabalho.** A barra e os programas de início precisam voltar.
3. Entrar de novo e finalizar o launcher pelo Ctrl+Shift+Esc. A área de trabalho deve voltar sozinha.
4. **Reiniciar no Modo Console.** Depois, desligar por dentro do launcher: a área de trabalho não pode abrir no caminho.
5. Abrir um jogo da Steam, um emulador e um jogo da loja da Microsoft/Xbox, que pode não abrir sem a área de trabalho.
6. Suspender e retomar, com e sem jogo.
7. **Ícone na área de trabalho.** Salve tudo antes.
   - Ligar o ícone na página e ver se ele aparece, também se a área de trabalho estiver no OneDrive.
   - Dois cliques, com o launcher fechado e depois aberto: a pergunta aparece e nada reinicia. Cancelar.
   - Dois cliques e **Reiniciar agora**: o PC entra no Modo Console. Voltar e reiniciar: a entrada deve ser normal.
   - Com o launcher minimizado, e depois com um jogo aberto (a pergunta deve avisar): responder direto pelo controle, sem clicar na pergunta antes.
   - Apagar o ícone à mão: a página deve mostrar desligado, e ele não pode voltar sozinho.
8. Só então escolher **Modo Console** em "Quando eu ligar o PC, abrir" e reiniciar duas vezes: uma pelo launcher e outra pelo Ctrl+Alt+Del. Depois escolher **Área de trabalho normal** e reiniciar: a entrada deve ser normal.
9. Por último, escolher **Modo Console** e voltar para **Área de trabalho normal** com o launcher aberto em modo seguro, que usa outros comandos (`reg.exe`). A entrada seguinte deve ser normal.

Limites do ícone: fechar com Alt+F4 a janela "O Windows está reiniciando…" deixa o modo armado; use **Cancelar**. Um ícone com o nome trocado aparece desligado na página e fica na área de trabalho depois de desinstalar. Apague à mão.

Antes de voltar para a 1.8.1, escolha **Área de trabalho normal**, cancele o modo e desligue o ícone. Ela não conhece o Modo Console: com ele armado, a área de trabalho só volta depois de cerca de 90 segundos.

**Parte 2: ROMs do Google Drive**
1. Em **Configurações → Nuvem e Google Drive**, na parte **2. Jogos**, entrar com a conta real. O instalador precisa ter sido feito com a chave do launcher. Anote o que o Google mostrar de diferente do aviso na tela. Depois, conferir que a nuvem dos saves continua ligada.
2. Escolher uma pasta pequena. Conferir consoles, capas, "Qual é o console?" e "Com aviso".
3. Instalar um jogo pequeno e abrir no emulador. Depois, um de vários discos ou arquivos.
4. **Jogos em pasta**, preparados como no [guia](compilar-testar-publicar.md#como-preparar-os-jogos-no-drive): um de PS3 e um de Xbox 360 em `.zip` feito pelo Windows, e um `.rar` feito no WinRAR. Se tiver, um de Wii U. Conferir as etapas na tela, se o zip baixado sumiu de `GameModeLauncher\baixando` e se o jogo abre no RPCS3, no Xenia e no Cemu.
5. Instalar um jogo grande: velocidade, tempo que falta e limite do Google. No meio, desligar a internet e ligar de novo.
6. Com um download pela metade, e depois com um jogo descompactando: fechar e abrir o launcher, suspender o PC e abrir um jogo (ele deve pausar).
7. Desinstalar e ver os arquivos na Lixeira. Instalar de novo.
8. **Dois pendrives de verdade**, sem nada importante neles: instalar no primeiro, trocar pelo segundo na mesma letra (nada pode ser gravado nele) e voltar ao primeiro. Tirar o pendrive no meio de um download. Tentar um jogo de 4 GB ou mais num FAT32. Desinstalar no pendrive, que pode não ter Lixeira: aí nada é apagado.
9. Depois de 7 dias, conferir se o login continua valendo.

**Parte 3: novidades de 28/12/2026.** O passo a passo está no [guia de novidades](guia-novidades.md).
1. Pausa: cobre a tela toda, inclusive a barra do Windows. Fechar um jogo de PC, um **RetroArch** e um **port** de verdade. Conferir o save, se tudo o que eles abriram fechou e se nada seu fechou junto.
2. Teclado da tela: só abre com A ou clique.
3. Retrô: "Últimos jogados", texto sem cobrir a caixa e perfil pelo controle.
4. Fundos da Biblioteca: um papel, uma foto (Preencher e Mostrar inteira), um vídeo com e sem som e a música do launcher voltando depois. Trocar de janela com o launcher à vista: só o vídeo para.
5. Medidor em um jogo de PC e um emulador, comparando com o Gerenciador de Tarefas. Conferir se o jogo não perde fluidez.
6. FPS: responder Não, depois Sim, sair da conta, medir e remover.
7. Franquias: ler o aviso, desfazer, e ver se nada volta sozinho.
8. Saves, **primeiro num jogo sem importância**:
   - Ligar um jogo com nuvem da Steam, jogar, fechar e ver a cópia no Drive.
   - Repetir em outro PC e conferir que a Steam traz o save e o Drive não atrapalha.
   - Provocar a pergunta "Qual save fica?", usar "Decidir depois" e ver que nada foi enviado. Depois escolher e voltar uma versão. Conferir a cópia local antes e depois da volta.
   - Conflito real da Steam: com ele aberto, nada pode ir ao Drive. Depois de escolher lá, ver se a cópia volta a funcionar, e se é preciso fechar e abrir a Steam.
   - Trocar de conta da Steam. Ligar um jogo sem nuvem da Steam.
   - Conferir se o jogo aparece no GameModeSync de verdade.
   - Só então ligar um jogo importante.

**Parte 4: pedidos para a 1.9.** O passo a passo também está no [guia de novidades](guia-novidades.md).
1. Filtros do Retrô com o controle, na biblioteca real: ir até o fim e voltar.
2. Nomes e capas dos jogos do Drive, principalmente Game Boy e Game Boy Color.
3. Tela cheia no Dolphin, RPCS3, Flycast e Vita3K.
4. **Controle nos emuladores**, com cada emulador de verdade:
   - Dolphin (GameCube e Wii), Azahar, Cemu, PCSX2, DuckStation e RPCS3: botões, analógicos, gatilhos e vibração.
   - Trocar de controle entre uma abertura e outra, e jogar com dois.
   - DualSense, Switch Pro e 8BitDo, por cabo e Bluetooth, com e sem Steam Input ou DS4Windows.
   - Emulador já configurado à mão: a pergunta, **Deixar como está** e **Desfazer**.
   - Junto com duas telas no Cemu e no Azahar: as duas configurações precisam voltar.
   - Depois, abrir a tela de controles do próprio emulador e ver se ele aceita o que foi gravado.
5. Vita3K: abrir um jogo já instalado e conferir que nada foi apagado; instalar um novo pela primeira vez.
6. **Pastas de saves**, com jogo sem importância: Arrumar tudo, Escolher pasta, Ligar de novo e um emulador em disco externo desligado.
7. **Baixar emuladores:** baixar, abrir e jogar em cada um dos 16. Nos testes do projeto, nenhum foi aberto de verdade. Conferir também o antivírus e o SmartScreen.
8. **Menu Home:** suspender e voltar com jogo aberto; jogo de PC e emulador parando e voltando a rodar.
9. **RetroAchievements** com a Web API Key do dono: a que estava salva era curta demais.
10. Tema claro na TV: Controles, Conquistas, página do jogo (também a do Retrô, com a estante 3D) e as outras telas.
11. **Depois da 1.8.10:** teclado da tela (Espaço e "Enter · Pronto") e o aviso "A Steam precisa da sua atenção", na frente de outra janela e sumindo quando o jogo abre.

Limites conhecidos das ROMs do Drive:
- Compactado com senha ou dividido em partes não instala. `.rar` e `.7z` com nomes em japonês também não: refaça em `.zip`.
- `.rar` comprimido de verdade ainda sem prova.
- Dois `.cue` de PS2 em compactados separados viram dois jogos.
- Jogo de Xbox 360 no formato do console (GOD) solto no Drive não é reconhecido: use compactado ou copie à mão.
- Drives compartilhados de empresa não aparecem na escolha; só "Meu Drive" e "Compartilhados comigo".
- O Museu 3D mostra só jogos instalados.
- Jogo de vários discos em `.cue` solto (sem compactar) e sem um `.m3u` é baixado junto, mas vira dois jogos na biblioteca. É a regra antiga do scanner.
- Hacks, protótipos e minis de PSP seguem sem capa.
- `neogeo.zip` é tratado como BIOS e fica fora da lista.
- Pendrive que volta com outra letra: os jogos dele continuam como "em um disco que não está ligado".
- Disco que trocou de número e ainda tem os jogos: abrir o Desinstalar pela primeira vez demora em jogo grande, porque o launcher confere o conteúdo inteiro.

**Pendente com o dono:** conferir no site do Google, em Google Auth Platform → Público, se o projeto está **Em produção**. Em "Teste", só entra no Google quem está na lista de testadores. O resto da lista está em [Publicar](compilar-testar-publicar.md#publicar).

**Decidir antes de publicar a 1.9:** o GameTDB, o LaunchBox e o libretro-thumbnails, de onde vêm as capas, não têm uma permissão escrita clara para esse uso. Já era assim na 1.8.1. A decisão é do dono.

**Pequenas pendências**
- 232 de 5.947 jogos não têm nenhuma capa candidata nas fontes atuais.
- O launcher não atualiza os emuladores que baixou.
- **Controle no Ryujinx, melonDS e Snes9x:** o launcher não configura. Eles guardam o controle por um código ou número que muda de um aparelho para outro.
- **Vita3K antigo:** só obedece à tela cheia nas versões de 30/10/2026 em diante.
- Alguns `.rar` do Drive que são só pacotes aparecem na lista como se fossem um jogo.
- **Verificação do app no Google**, para tirar o aviso e o limite de 100 pessoas. Depende de um site com política de privacidade em domínio próprio. Os saves usam uma permissão pequena, e neles falta só confirmar a marca do app. Os jogos do Drive usam uma permissão restrita, que o Google só libera para certos tipos de app: pode não ser aceita. Veja [Publicar](compilar-testar-publicar.md#publicar).
- **Proteção dos saves:** dois pontos de `cloudSync.ts`, a conta trocada e a dúvida, não têm teste que acuse se alguém os quebrar.
- **Jogo congelado no menu Home:** o código está pronto na 1.9. O launcher confere se o jogo voltou a rodar antes de fechar, suspender ou desligar, e só congela o emulador que ele mesmo abriu. Falta o teste com jogos e emuladores reais.
- **Esperando o dono:** o texto sobre jogos online, que podem cair se ficarem congelados, e a opção "nunca congelar" por jogo.
- **Segunda tela com um aparelho conectado:** ela apaga ao fechar o jogo. Está consertado só no ramo da 2.0; falta trazer para cá.
- **Espera do botão no controle dos emuladores:** com o launcher atrás de outra janela, os segundos param, mas a barra continua esvaziando. É só visual.
- A cópia dos saves começa quando o emulador sai, mesmo com um programa filho aberto. Se esse programa ainda gravar, a mudança só vai na cópia seguinte.
- Vitrine com o texto em 130%: o título fica atrás do seletor PC/Retrô. Já era assim antes destas funções.
- Consertar `tests/secondary-monitor.cjs` para janelas modais: hoje `console-ask-ui` não roda com `UI_SECONDARY=1`.
- Enviar a imagem `logo` no painel do Discord (Rich Presence → Art Assets) para o Retrô ter imagem.
- Conferir a regra de pasta do Ryujinx (`bis/user/save`) no código oficial.
- O RetroAchievements não tem 3DS nem Wii U: não há o que buscar.

**Ideias maiores:** ver "v1.x — Extensibilidade" no fim. Nada disso está decidido.

---

## ✅ v0.1 — Protótipo do modo PC
- Steam lida localmente, sem chave de API: jogos, horas jogadas, última sessão, perfil e avatar.
- Home: hero, fila de recentes e card "Todos os Jogos". Biblioteca com filtros, ordenação e busca. Página do jogo com favorito e progresso.
- Navegação espacial com memória de foco, input híbrido, glyphs dinâmicos, sons de UI e brilho na cor da capa.
- Lançamento via Steam, detecção do jogo rodando e retorno do foco ao fechar.
- Prévia visual do modo Retrô.

## ✅ v0.2 — MVP PC completo (Fase 1) — código concluído; teste físico com controle pendente
- Validar com controle real: lançamento, retorno do jogo, tela cheia e sons (4.11, 4.19).
- Catálogo local persistente com IDs estáveis e funcionamento offline (2, 4.22).
- Configurações básicas e onboarding em 3 passos: Avatar → Contas → Jogar (4.14, 5.5).
- Chave da Steam Web API informada pelo usuário e guardada com proteção do sistema, nunca em texto puro (4.23).
- Página do jogo: conquistas (resumo e lista) e trailer mudo com opção de áudio (4.3).
- Home personalizável básica: seções Continuar Jogando, Favoritos, Recentes e Nunca Jogados (4.2).
- Cache de imagens com limite e limpeza; virtualização da grade da biblioteca (4.22).

## ✅ v0.3 — Organização (Fase 2)
- Coleções em pasta: cor, vidro, opacidade e prévia 2x2. Smart Collections (4.6).
- Franquias, ocultar jogos, correção manual de título e arte, layouts alternativos da grade (4.6).
- SteamGridDB com chave do usuário: capas, heroes e logos uniformes (5.1).
- Backlog completo: notas, avaliação, histórico de sessões, guias e links (4.3, 4.16).
- Roleta "O que jogar hoje?" e preview Ken Burns na Home (5.3, 5.4).

## ✅ v0.4 — Capturas e identidade (Fase 2)
- Capturas no F11 com pasta por jogo, toast e galeria na página do jogo (4.4).
- Perfil com avatar customizado (PNG, JPG, WEBP, GIF) e painel de perfil (4.1, 4.8).
- Aba Detalhes com o site pessoal em WebView isolada (4.5, 2).
- Acessibilidade, movimento reduzido, perfis de fluidez e proteção OLED (4.22).
- Sound Packs e haptics opcionais (3).

## ✅ v0.5 — Retrô base (Fase 5, antecipada) — código concluído; teste físico pendente
- Configurações "Consoles, Emuladores e Jogos": várias pastas por console e emulador padrão/alternativo, com os estados Não configurado / Configurado / Caminho não encontrado / Pronto (4.17).
- Scanner inicial e incremental, monitoramento de pastas e "Escanear agora" (4.17).
- Estante estilo BoxShelf com caixas no plástico e área própria por console (identidade por console) (4.17).
- **Estante = o Museu do BoxShelf adaptado** (`src/renderer/public/museum/`, three.js, GPL-3.0, com crédito): estante de madeira com uma prateleira por console, jogos de lombada, placa com nome e contagem, zoom na prateleira, caixa que sai e vira de frente com a ficha do jogo.
- **Consoles 3D próprios** no lugar do console genérico do Museu: `retro3d/consoleModels.js` (26 modelos procedurais sem logos — PS1 ao PS5, PSP, Vita, Xbox ao Series X/S, NES ao Switch 2, Game Boy ao 3DS) e 19 controles. Galeria de conferência em `retro3d/gallery.html`.
- **Modelos .glb do usuário** têm prioridade sobre os procedurais (`ConsoleModels.loadGLB`: ajusta ao tamanho real, apoia na base, `girar`/`escala` por `<id>.json`). No launcher, a pasta é `userData/modelos/` (`<id>.glb`, `<id>-controle.glb`, `<id>.json`), com importar/girar/remover no detalhe de cada console. Esses arquivos nunca vão para o repositório (podem ter logos).
- Lançamento via emulador com retorno ao launcher.
- Ports e Recomps: seção própria, sempre no Retrô, nunca no PC (4.17), com revisão obrigatória dos .exe encontrados.
- Ficou para a v0.6: botão "ver recém-adicionados" no aviso do scanner, galeria das capturas retrô e escolher o emulador por jogo na ficha (o canal `retro:gameEmulator` já existe).

## ✅ v0.6 — Retrô completo (Fase 5) — validação física pendente
- Artes completas: capa, contracapa, lombada, cartucho/disco e caixa 3D; visualizador e edição manual (4.17).
- Metadados por fontes autorizadas (ScreenScraper com chave do usuário) e agrupamento de regiões, discos e duplicatas (4.17).
- RetroAchievements para cartuchos com hash compatível, backups de saves/save states, referência a pastas de texturas, shaders do RetroArch, manuais e verificação local de BIOS (4.17).

## ✅ v0.7 — Experiência console (Fase 3) — concluída, validação física pendente
- Menu de pause e overlay pelo botão Home/Guide (4.11).
- Painel lateral de acesso rápido: sensores, bateria, FPS, rede, armazenamento e ajustes (4.15).
- Teclado virtual widescreen com presets de cores e modo mouse de resgate (4.12, 4.13).
- Controles avançados: remapeamento, perfis, testador, zona morta, P1–P4 e vibração (4.19).
- [Testes físicos pendentes da v0.7](historico.md#v07).

## ✅ v0.8 — Sistema e armazenamento (Fase 3) — concluída, validação física pendente
- Modo console (hoje "Início e saída"; não é o Modo Console novo): iniciar com o Windows e central de Wi-Fi, Bluetooth, resolução, HDR, áudio e energia (4.18).
- Discos, alerta configurável, jogos Steam por tamanho e limpeza pela Lixeira de cache, miniaturas, capturas e backups automáticos antigos (4.21).
- [Testes físicos pendentes da v0.8](historico.md#v08).

## ✅ v0.9 — Ecossistema (Fase 4) — concluída, validação física pendente
- Epic e GOG opcionais (4.7).
- Amigos, atividade e notificações de updates e DLCs com filtros (4.8, 4.9).
- Estatísticas e retrospectivas mensais e anuais (4.16).
- Atalhos para GameModeSync e GameModeOn (4.20). A conversa com o GameModeSync veio na v1.7 e na v1.8.1.
- Backups, exportação/importação e portabilidade (4.23).
- [Testes físicos pendentes da v0.9](historico.md#v09).

## ✅ v1.0 — Primeira versão publicada — validação física pendente
- Instalador e versão portátil; releases no GitHub com auto-update e opção de reverter (4.23). Desde a v1.8, só pelo GameModeHub e sem portátil.
- Modo seguro, logs sem segredos, diagnóstico e restauração de padrões (4.23).
- Medição com bibliotecas sintéticas de 50, 2.000 e 10.000 jogos de PC e 5.000 entradas Retrô, além de ciclos de abertura e fechamento (6, 7).
- [Validação física e de distribuição](historico.md#v10).

## ✅ v1.1 a v1.3 — Conquistas, Discord e perfis
- Pop-up e estante de conquistas (Steam, RetroAchievements e PS3), aba do Discord e Steam silenciosa.
- DualSense e Switch Pro lidos direto, ajustes de controle por jogo.
- Perfis por pessoa, Configurações em categorias, Bluetooth e jogo congelado no menu Home.

## ✅ v1.4 — Visual e caixas
- Vitrine e modo claro, caixas em 3D no Retrô, "Montar a caixa", avatares, revistas e manuais, "Continuar" pelo save state.

## ✅ v1.5 — Pasta única de saves

## ✅ v1.6 — Jogos de fora da Steam
- Jogos adicionados à mão, biblioteca da Epic e da GOG e "Continuar" no RetroArch.

## ✅ v1.7 — Nuvem
- Saves e dados do launcher no Google Drive, no mesmo formato do GameModeSync.

## ✅ v1.8 — GameModeHub e preparo do jogo
- Instalação só pelo Hub, duas telas, Menu HOME por console, botões extras, HDR por jogo, Wii U em pasta e robôs de fundos e de saves.

## ✅ v1.8.1 — Família Steam, conquistas da conta e troca da pasta da nuvem

## ✅ v1.9.0 — Drive, emuladores e Modo Console — publicada em 30/12/2026
- ROMs do Google Drive, baixar emuladores, controle nos emuladores, Modo Console, medidor e FPS, cópia dos saves com a Steam, pastas de saves, franquias e fundos da Biblioteca. Detalhes no [histórico](historico.md#v190).

## ✅ v1.9.1 — Correções — publicada em 30/12/2026
- "Aperte o botão" só vale com o launcher na frente, e botões visíveis em Mídias na estante clara.

## v1.x — Extensibilidade (Fase 6)
- API e gerenciador de extensões: temas, Sound Packs, Animation Packs, lojas e emuladores (4.23).
- Avaliar compatibilidade com temas e plugins do Playnite, sem prometer compatibilidade universal.
- Refinamento contínuo de desempenho e UX.
