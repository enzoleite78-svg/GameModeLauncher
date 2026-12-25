# Roadmap por versões

Divisão da [especificação](especificacao.md) em versões entregáveis. Os números entre parênteses apontam a seção da especificação.
A versão em andamento é detalhada em `PLAN.md` (arquivo local, não versionado); ao concluir uma versão, marque-a aqui como ✅. O que foi conferido em cada uma está no [histórico](historico.md).

> A ordem segue as fases da seção 6 da especificação. Única mudança: o **modo Retrô básico** foi antecipado (v0.5), porque a estante de caixas é prioridade do dono. Reordenar é decisão do usuário.

Regras que valem em **todas** as versões (seção 6, observação final): segurança, permissões, backups essenciais, arquitetura modular e desempenho desde o início, e não só no fim.

---

## O que falta (24/12/2026)

**Testar no uso real, com a 1.8.1**
- Conquistas da conta do RetroAchievements, filtro da família Steam e troca da pasta da nuvem no Google Drive.
- Fechar o jogo pelo botão Home e HDR mostrado certo em TV e monitor.
- Wii U, 3DS e DS com uma e duas telas, tela virtual e Moonlight.
- Botões extras no G7 Pro e no 8BitDo Ultimate 2.
- Saves de PS2 (cartão de memória) e ida e volta com o Steam Deck.
- Os itens mais antigos estão em cada versão do [histórico](historico.md).

**Testar o Modo Console** (sem versão; nada disso tem prova ainda)

Salve tudo e deixe um teclado por perto. Nesta ordem:
1. "Sair da conta e entrar", com o "Sempre iniciar assim" **desligado**. Conferir se o Windows 11 (26300) aceita o ajuste por usuário, a aparência da janela preta do guardião e a reação do antivírus. Depois, "Voltar à área de trabalho": a barra e os programas de início precisam voltar.
2. Entrar de novo e encerrar o launcher pelo Gerenciador de Tarefas: a área de trabalho deve voltar sozinha.
3. "Reiniciar no Modo Console". Desligar e reiniciar por dentro dele: a área de trabalho não pode abrir no caminho.
4. Suspender e retomar, com e sem jogo.
5. Só então ligar o "sempre" e reiniciar duas vezes.

Conferir também: jogos da loja da Microsoft/Xbox sem a área de trabalho, e cancelar pelo modo seguro, que usa outros comandos (`reg.exe`).

Se a tela ficar vazia:
1. Ctrl+Shift+Esc, finalizar **GameModeLauncher** e esperar. Com o launcher travado, pode levar cerca de dois minutos.
2. Se não voltar: Executar nova tarefa → `explorer`.
3. Se abrir só uma pasta: Executar nova tarefa → `cmd`, rodar o comando abaixo e reiniciar o PC.

```
reg delete "HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" /v Shell /f
```

**Testar as ROMs do Google Drive** (sem versão; até aqui, só com um Drive de mentira)
- Criar a chave seguindo o [guia](compilar-testar-publicar.md#chave-do-google-para-as-roms-do-drive), entrar com uma conta real e conferir se o login dura mais de 7 dias no modo Pessoal.
- Cota do Google com jogos grandes, velocidade e tempo mostrados, e queda da internet no meio.
- Disco interno, externo e FAT32: tirar o disco durante o download, encher o disco.
- Suspender o PC e fechar o launcher com um download pela metade.
- Desinstalar pela Lixeira de verdade, inclusive num disco externo, e instalar de novo.
- Abrir um jogo instalado em cada emulador e conferir a pausa do download durante a partida.

Limites conhecidos:
- PS3 e Xbox 360 em pasta aparecem com aviso e não são instalados.
- Drives compartilhados de empresa não aparecem na escolha; só "Meu Drive" e "Compartilhados comigo".
- O Museu 3D mostra só jogos instalados.
- Jogo de vários discos em `.cue`, sem um `.m3u`, é baixado junto, mas vira dois jogos na biblioteca. É a regra antiga do scanner.
- `neogeo.zip` é tratado como BIOS e fica fora da lista.

Ao publicar: levar o guia da chave para o README e corrigir a frase dele que diz que o launcher não baixa ROMs.

**Pequenas pendências**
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

## v1.x — Extensibilidade (Fase 6)
- API e gerenciador de extensões: temas, Sound Packs, Animation Packs, lojas e emuladores (4.23).
- Avaliar compatibilidade com temas e plugins do Playnite, sem prometer compatibilidade universal.
- Refinamento contínuo de desempenho e UX.
