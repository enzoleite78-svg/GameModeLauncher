# Especificação completa do launcher (v2.1)

> Cópia do documento original de ideias do projeto (`txtr ideias/especificacao_completa_do_launcher_de_jogos_v2.txt`, 17/12/2026), mantida sem alterações.
>
> **Notas de leitura (estado real do código):**
> - A seção 2 deixava a arquitetura em aberto. A decisão tomada foi a **Opção B, sem Playnite**: frontend próprio em Electron + React, lendo a Steam direto dos arquivos locais. Ver `CLAUDE.md`.
> - Onde este documento divergir do `CLAUDE.md`, vale o `CLAUDE.md`.

```text
================================================================================
ESPECIFICAÇÃO COMPLETA - GAME LAUNCHER BIG PICTURE (BASE PLAYNITE)
VERSÃO CONSOLIDADA 2.1 | 17/12/2026
================================================================================

1. VISÃO GERAL DO PROJETO
--------------------------------------------------------------------------------
- Objetivo: Criar um launcher de jogos exclusivamente em modo Big Picture (tela
  cheia focada em controle), combinando a fluidez tátil ("crocante") e limpeza
  visual do Nintendo Switch, o poder de integração do Playnite e a completude do
  Steam Big Picture (com acabamento visual superior).
- Identidade própria: usar esses produtos como referências de experiência,
  sem reproduzir literalmente seus designs, recursos visuais ou interfaces.
- Visão de longo prazo: transformar o PC em uma experiência de console, com
  biblioteca unificada de PC e retrô, ferramentas de controle, gerenciamento
  e integrações modulares com o ecossistema de aplicativos do usuário.
- Regra de organização: recompilações (recomps) de jogos originalmente lançados
  para outros videogames pertencem EXCLUSIVAMENTE ao ambiente RETRÔ, mesmo
  quando executadas nativamente no PC. Não devem entrar na biblioteca PC.
- Escopo de Interface: Apenas modo Big Picture / Fullscreen (não há necessidade
  de desenvolver modo Desktop).
- Input Híbrido: Projetado prioritariamente para controle (Xbox, DualSense,
  Switch Pro, etc.), mas com suporte total e fluido para mouse e teclado.
- Troca silenciosa de input: Mexer o mouse exibe o cursor e ativa hover; apertar
  qualquer botão do controle oculta o cursor e assume navegação espacial.
- Glyphs dinâmicos: Ícones dos botões na UI se adaptam automaticamente ao
  controle conectado (Xbox / PlayStation / Nintendo / Teclado).


2. DECISÃO DE ARQUITETURA (PARA ANÁLISE DOS AGENTES)
--------------------------------------------------------------------------------
Base sugerida: Playnite (open-source). Avaliar entre:
  [Opção A] Tema Fullscreen Customizado + Plugins em C# (WPF nativo do Playnite)
            - Prós: Integrações prontas (bibliotecas, tracking de horas, etc.).
            - Contras: Mais difícil atingir 60-120fps com glassmorphism pesado e
              animações com física de mola.
  [Opção B] Frontend Moderno (React/Tauri/WebView2 ou Avalonia) + Bridge/Core do
            Playnite
            - Prós: Liberdade total de UI, animações fluidas, CSS backdrop-filter
              e facilidade para separar 100% o visual do Modo PC vs. Modo Retrô,
              além de facilitar a incorporação nativa do site na aba "Detalhes".
            - Contras: Requer camada de comunicação local (API/IPC) com o backend.

Diretrizes de arquitetura:
- A arquitetura definitiva ainda deve ser avaliada por protótipos, com foco em
  latência, fluidez, consumo de RAM/GPU, integração e estabilidade.
- Separar apresentação, navegação/input, catálogo e metadados, integrações de
  lojas, execução de jogos, emulação, capturas, telemetria e sincronização.
- Avaliar reaproveitamento do código aberto do BoxShelf e de outro frontend/
  gerenciador de emulação (a definir), para construir um sistema retrô PRÓPRIO,
  nativo e integrado ao launcher. Não criar uma ponte que dependa de manter o
  BoxShelf instalado ou aberto. Não simplesmente juntar interfaces prontas.
- Verificar licenças, dependências, compatibilidade e obrigações de atribuição
  antes de incorporar código de cada projeto; manter componentes próprios
  quando reaproveitar código diretamente não for viável.
- A compatibilidade com plugins e temas do Playnite será estudada, não assumida.
  Se necessário, criar adaptadores e APIs próprias e documentar limitações.
- Manter IDs estáveis de jogos, versões, plataformas e coleções, evitando
  duplicação de registros e preservando metadados, progresso e configurações.
- Usar APIs oficiais ou conectores autorizados quando disponíveis; prever
  indisponibilidade de serviços, autenticação e comportamento offline.
- A integração do site pessoal deve permanecer isolada dos componentes
  privilegiados do launcher, com comunicação e permissões explícitas.


3. DIREÇÃO DE ARTE & IDENTIDADE VISUAL
--------------------------------------------------------------------------------
- Estética: Console-grade Modern Dark UI.
- Fundo dinâmico: Arte do jogo focado em blur suave + gradiente escuro.
- Superfícies: Cards matte dark + glassmorphism (vidro translúcido com borda 1px).
- Foco tátil ("crocante"): Item selecionado cresce levemente (scale ~1.06), ganha
  borda luminosa que extrai a cor dominante da capa do jogo e sombra suave.
- Sound Design: Micro-efeitos sonoros táteis na navegação, abertura de pastas,
  início de jogos, captura de tela e troca de modo (PC <-> Retrô), com suporte
  a Sound Packs.
- Footer fixo: Atalhos minimalistas com ícones do controle (A Abrir/Jogar,
  Y Buscar, X Opções, LB/RB Alternar Abas / PC <-> Retrô).
- Identidade visual e sonora própria, com animações consistentes e haptics
  opcionais. Referências de consoles servem à direção de experiência, não como
  instruções para cópia visual exata.
- Transições interrompíveis e responsivas: uma nova entrada não deve esperar o
  término da animação anterior. Não sacrificar legibilidade por efeitos.


4. TELAS E FUNCIONALIDADES PRINCIPAIS
--------------------------------------------------------------------------------

4.1. BARRA SUPERIOR (HEADER) E NAVEGAÇÃO PRINCIPAL
- Canto superior esquerdo: Bolinha de Perfil (avatar circular customizável com
  importação de qualquer imagem local: PNG, JPG, WEBP ou GIF).
- Centro (Abas Principais + Ambiente):
  * Abas de navegação: [ Home | Detalhes ] + Seletor de Ambiente [ PC | RETRÔ ].
  * A aba "Detalhes" fica acessível diretamente no menu principal junto à Home.
- Direita: Ícone de Notificações (com badge de contagem), Configurações, Relógio
  e indicador de bateria do controle.

4.2. TELA HOME (MODO PC)
- Exibe os últimos jogos jogados em fila horizontal (ordenados por LastPlayed).
- Primeira abertura (sem histórico): Exibe uma seleção aleatória de jogos do
  usuário (priorizando Steam / jogos instalados).
- Hero Banner no topo mostrando arte do jogo selecionado, logo transparente,
  tempo jogado e badge da loja.
- Ao clicar em um jogo na Home, o usuário entra na **Página do Jogo** (item 4.3).
- Acesso à Biblioteca (estilo Nintendo Switch): O último card fixo no extremo
  direito da fila leva diretamente para a Biblioteca completa.
- Home personalizável: escolher seções, ordem e quantidade de jogos exibidos.
  Permitir fixar jogos, coleções e franquias, além de criar atalhos rápidos.
- Seções configuráveis: Continuar Jogando (jogos iniciados e não terminados),
  Favoritos, Recentes, Novos na Biblioteca, Nunca Jogados e Coleções.
- O atalho Continuar Jogando abre a página do jogo ou inicia o título
  normalmente; retomar um estado de execução anterior depende de suporte real
  do jogo/emulador. Não prometer Quick Resume universal.

4.3. PÁGINA DO JOGO (AO CLICAR NO JOGO NA HOME OU BIBLIOTECA)
- Tela dedicada com visão completa do jogo antes de iniciar:
  * Botão principal de Jogar / Instalar + informações básicas (loja, tamanho).
  * Tempo total jogado (horas e última vez jogado).
  * Resumo de conquistas (barra de progresso / porcentagem) + **Lista completa
    de conquistas** (desbloqueadas e bloqueadas, com ícone e descrição).
  * **Trailer do jogo** reproduzido automaticamente **sem som (mudo)**, com
    opção caso o usuário queira ativar o áudio ou expandir.
  * **Galeria de Capturas de Tela** exibindo as screenshots tiradas naquele jogo
    (com visualização em tela cheia).
  * Progresso pessoal: Não iniciado, Jogando, Pausado, Zerado, 100% e Abandonado.
  * Tempo estimado para zerar: campanha e conclusão completa, com fonte quando
    disponível e possibilidade de correção manual.
  * DLCs: expansões disponíveis/adquiridas, quando os dados da loja permitirem.
  * Compatibilidade: suporte a controle, multiplayer local/online e informações
    adicionais confiáveis; campos desconhecidos devem ser indicados como tal.
  * Avaliação pessoal, favoritos, anotações de onde parou e próximos objetivos.
  * Guias: anexar ou vincular detonados, checklists e links personalizados.
  * Histórico de sessões, datas, duração e estatísticas daquele jogo.
  * Atalho opcional para a trilha sonora em serviços compatíveis.
  * Configurações individuais: argumentos de inicialização, executável, perfil
    de controle, desempenho, resolução, áudio e outras preferências suportadas.
  * Agrupamento de edições comerciais relacionadas (original, remake,
    remaster, edição completa) dentro do ambiente adequado. A regra dos
    recomps permanece exclusiva do RETRÔ; NÃO agrupá-los na biblioteca PC.
  * Indicadores opcionais de mods ativos, sincronização e espaço instalado.
  * Oferecer controles para desativar reprodução automática de vídeos.

4.4. SISTEMA DE CAPTURA DE TELA E CLIPES (SCREENSHOTS - TECLA F11)
- Atalho global: Apertar **F11** durante um jogo compatível captura a tela
  com feedback visual/sonoro discreto (toast estilo console no canto).
- Organização automática por jogo: Cada jogo possui sua própria **pasta de
  capturas específica** (ex: `/Screenshots/<Nome_do_Jogo>/`), facilitando a
  organização e o carregamento direto na galeria da Página do Jogo.
- Opção de acionar captura também via atalho no controle ou pelo Menu de Pause.
- Galeria global de mídias com filtros por jogo, data e tipo de captura,
  mantendo pastas específicas de cada jogo.
- Gravação opcional de clipes, com atalho próprio, controle de qualidade,
  limite de espaço, feedback de gravação, pasta por jogo e galeria.
- Avaliar mecanismos compatíveis de captura com baixo impacto; jogos
  protegidos ou em tela cheia exclusiva podem exigir soluções específicas.
  Não contornar anti-cheat ou proteções de captura.

4.5. ABA "DETALHES" (INTEGRAÇÃO DO SITE DO USUÁRIO)
- Tela dedicada localizada no menu principal (ao lado da Home).
- Objetivo: Portar/incorporar o site pessoal do usuário diretamente dentro do
  launcher (via WebView integrada / container nativo estilizado), exibindo todo
  o conteúdo detalhado do site sem precisar sair do modo Big Picture.
- Suporte a navegação com controle (scroll pelo analógico, cursor virtual e
  voltar com botão B) além de mouse e teclado.

4.6. BIBLIOTECA E COLEÇÕES (PASTAS CUSTOMIZÁVEIS)
- Grade completa dos jogos com busca e filtros.
- Sistema de Coleções em formato de Pasta (card quadrado):
  * Ao clicar no quadrado da pasta, ela abre exibindo os jogos lá dentro.
  * Customização de cada pasta:
    - Nome livre.
    - Cor de fundo (cores sólidas ou cores coloridas meio transparentes com
      efeito vidro translúcido / controle de opacidade).
    - Prévia visual (ex: mini-grade 2x2 das capas dos primeiros jogos da pasta).
- Sugestão extra: Pastas Dinâmicas (Smart Collections), ex: "Instalados",
  "Nunca Jogados", "Menos de 2h", "Multiplayer Local".
- Organizar por franquias de forma automática/editável: sequência recomendada,
  ordem de lançamento, remakes e remasters. Não misturar os ambientes PC/RETRÔ.
- Layouts alternativos: capas verticais, horizontais, quadradas e lista.
- Busca, ordenação e filtros combináveis: gênero, loja, console, franquia,
  status, progresso, tempo jogado, instalação, multiplayer e favoritos.
- Ocultar jogos sem removê-los do catálogo, agrupar duplicatas e permitir
  correções manuais de título, arte e dados.
- Personalizar imagens de coleções e franquias e fixá-las na Home.
- A seleção, as posições de scroll e os filtros devem ser lembrados ao voltar.

4.7. SISTEMA DE LOGIN E INTEGRAÇÃO DE LOJAS
- Steam (principal): Importação de biblioteca, tempo jogado, conquistas, status
  de instalação e dados sociais (amigos e atividade recente), nos limites
  de dados/permissões dos conectores e serviços.
- Epic Games e GOG (opcionais): O usuário decide no onboarding ou nas
  Configurações se deseja logar. Se não conectar, o app permanece limpo sem
  referências desnecessárias a essas lojas.

4.8. PERFIL & AMIGOS (CLICANDO NA BOLINHA DO PERFIL)
- Abre painel lateral/modal exibindo:
  * Avatar customizado do usuário (com opção de trocar imagem).
  * Destaque das horas jogadas no último jogo jogado.
  * Histórico dos últimos jogos jogados pelo usuário.
  * Lista de amigos com status e últimos jogos jogados por cada amigo.

4.9. SISTEMA DE NOTIFICAÇÕES
- Feed lateral/painel com alertas de:
  * Últimas atualizações (patch notes / updates) dos jogos da biblioteca.
  * Lançamentos de novas DLCs dos jogos que o usuário possui.
- Opção nas configurações para filtrar notificações (ex: apenas instalados,
  favoritos ou todos os jogos) para evitar spam.

4.10. ALTERNÂNCIA DE AMBIENTE: MODO PC <-> MODO RETRÔ
- Botão/aba no menu principal que funciona como troca de perfil/ambiente.
- Modo PC: Jogos de PC (Steam, Epic, GOG, etc.) com UI moderna.
- Modo Retrô: Muda toda a UI e interface focada exclusivamente em jogos retrô
  (as telas específicas do Modo Retrô serão desenvolvidas em fase posterior,
  conforme o roteiro de implementação, mas a arquitetura já deve nascer
  preparada com estado global `mode: "pc" | "retro"`).
- Modo Retrô inclui TODOS os recomps de jogos de videogames, independentemente
  de utilizarem emulador ou executável nativo. O modo PC não os incluirá.
- Os ambientes compartilham componentes de base, configurações comuns,
  execução, telemetria e integrações de ecossistema quando apropriado, mas
  terão bibliotecas, navegação, organização e identidades visuais próprias.
- Detalhamento do sistema retrô integrado: seção 4.17.

4.11. MENU DE PAUSE / OVERLAY (BOTÃO HOME DO CONTROLE)
- Acionado ao apertar o botão Home/Guide do controle (ou atalho no teclado),
  funcionando sobreposto ao launcher e a jogos em execução (estilo Steam).
- Ações rápidas:
  * Continuar jogo / Fechar jogo atual.
  * Tirar Captura de Tela (mesma função do F11).
  * Controle de Volume do Windows e troca rápida de saída de áudio (ex: Fone / TV).
  * Acesso rápido ao Teclado Virtual e Modo Mouse pelo Controle.
  * Atalhos para Home, Detalhes, Amigos, Notificações, Configurações e Desligar/Suspender.
  * Gravar clipe, visualizar o tempo da sessão, gerenciar saves e sincronização.
  * Controle de volume por aplicativo e ajuste rápido do controle.
  * Monitoramento de FPS e temperatura, quando disponível.
  * Encerrar jogo travado mediante confirmação e retornar ao launcher.
  * O menu de pause é distinto do painel lateral de acesso rápido (4.15).
- Quando o jogo terminar, retornar à tela anterior do launcher com o controle
  e o foco restaurados. Detectar, quando possível, o processo real do jogo,
  não apenas um launcher secundário.
- A abertura do overlay não garante que jogos externos estejam pausados.
  Suporte sobre jogos externos, tela cheia exclusiva e anti-cheat depende
  de testes. Usar métodos compatíveis e evitar interferências não autorizadas.

4.12. CONTROLE DE MOUSE E TECLADO VIA GAMEPAD (MODO FALLBACK / RESGATE)
- Objetivo: Permitir controlar mouse e teclado usando o próprio controle caso
  algum jogo trave, abra um launcher secundário (EA App, Ubisoft, Rockstar),
  mostre um pop-up do Windows ou exija clique/digitação.
- Modo Mouse pelo Controle (Desktop/Fallback Chord):
  * Ativável via combinação de botões (ex: Segurar Home + Analógico Direito) ou
    por toggle rápido no Menu de Pause.
  * Analógico move o cursor do mouse com curva de aceleração suave.
  * Gatilhos/Botões simulam Clique Esquerdo, Clique Direito e Scroll.
  * Permite navegar e fechar janelas problemáticas sem levantar do sofá.

4.13. TECLADO VIRTUAL ESTILO STEAM (ON-SCREEN KEYBOARD - OSK)
- Formato: Teclado virtual comprido/largo (widescreen, estilo Steam Big Picture /
  Steam Deck), otimizado para digitação rápida com controle (D-pad, analógicos
  ou trackpad/gatilhos) e também clicável com mouse.
- Acionamento: Automático ao focar campos de texto no launcher e manual a
  qualquer momento via atalho do controle ou Menu de Pause (para digitar dentro
  de jogos ou launchers externos).
- Temas de Cores Pré-setadas (Presets):
  * O usuário pode escolher entre várias paletas de cores pré-definidas nas
    configurações (ex: Dark Glass Padrão, Neon Cyberpunk, Retrô Clássico,
    Pastel Translúcido, Azul Console, Roxo Vapor, etc.), mantendo consistência
    com o estilo visual translúcido do launcher.

4.14. CONFIGURAÇÕES DO APLICATIVO
- Sistema: Iniciar junto com o Windows (já em tela cheia), minimizar para bandeja.
- Contas: Gerenciar login/desconexão da Steam, Epic e GOG.
- Capturas de Tela: Definir pasta raiz das capturas (onde ficam as subpastas de
  cada jogo) e confirmar/personalizar atalho (padrão F11).
- Aba Detalhes: Configurar URL/caminho local do site portado para a aba Detalhes.
- Aparência: Intensidade de blur/transparência, cor de destaque, temas de cores
  do Teclado Virtual.
- Controle & Input: Configurar atalho do Modo Mouse via Controle, sensibilidade
  do cursor virtual, sensibilidade de navegação e calibração.
- Áudio: Volume dos efeitos sonoros da UI, escolha de Sound Pack, silenciar UI.
- Editor de aparência: tamanho e formato das capas, espaçamento, fontes,
  bordas, sombras, transparência, cor de destaque, duração/intensidade das
  animações, presets e restauração do padrão.
- Modo descanso com artes da biblioteca, tela de inicialização animada com
  logotipo próprio, prevenção de elementos estáticos (seção 4.22).
- Acessibilidade: tamanho do texto, contraste, reduzir movimentos/animações,
  desativar efeitos de áudio/haptics e ajustar tempos de navegação.
- Controle de recursos: qualidade de imagens/trailers, taxa de atualização
  da UI, cache, limites de armazenamento e consumo energético.
- Atalhos: remapear individualmente menu de pause, painel rápido, captura,
  gravação, teclado, modo mouse e demais ações; detectar conflitos.
- Contas e privacidade: logout, permissões, dados sincronizados, telemetria
  opcional e exportação de dados pessoais.
- Manutenção: atualização, backups, importação/exportação, restauração e
  diagnóstico, conforme seção 4.23.
- Configurações RETRÔ: catálogo de consoles/emuladores, caminhos de
  emuladores e jogos (múltiplas pastas por plataforma), BIOS, saves,
  monitoramento automático, opções de metadados e artes físicas, e
  configurações próprias para Ports e Recomps; detalhamento na seção 4.17.

4.15. PAINEL LATERAL DE ACESSO RÁPIDO (NOVO)
- Objetivo: disponibilizar informações e ajustes essenciais sem sair do jogo
  ou navegar até as configurações. Independente do menu principal de pause.
- Acionamento por atalho dedicado e personalizável no controle (exemplo:
  combinação de botões ou botão extra, se disponível) e atalho de teclado.
  Evitar conflitos com o botão Home/Guide, reservado inicialmente ao pause.
- Comportamento: painel sobreposto que desliza da borda direita para a
  esquerda ao abrir e recolhe para a direita ao fechar. Interface original,
  compacta, organizada em módulos e totalmente navegável por controle,
  mouse e teclado. Inspirada no conceito de acesso rápido de portáteis,
  sem copiar literalmente a interface do Steam Deck.
- Manter o contexto do jogo visível ao fundo, com escurecimento opcional;
  restaurar foco ao fechar. Não pausar automaticamente o jogo se não houver
  suporte, nem capturar comandos destinados ao jogo fora da interação com
  o painel. Exibir claramente o contexto e estados indisponíveis.
- Página principal/resumo:
  * Relógio, data e jogo atual, tempo de sessão e indicador de gravação.
  * Temperaturas da CPU e GPU, uso de CPU/GPU, velocidade/consumo quando
    expostos pelo hardware, uso de RAM e VRAM.
  * FPS e frametime do jogo quando compatível; opção de gráfico simplificado.
  * Indicadores de bateria dos controles conectados, identificação de P1/P2/
    P3/P4, nível e carregamento quando o dispositivo fornece os dados.
  * Bateria do computador (se houver), percentual e estado de carregamento.
  * Rede: Wi-Fi/Ethernet, estado da conexão, velocidade/latência quando
    disponível e atividade de download.
  * Armazenamento: espaço livre dos discos selecionados, espaço de capturas
    e backups, com avisos configuráveis de pouco espaço.
  * Sincronização de saves: estado, última sincronização, pendências e
    conflitos (quando o Game Mod Sync estiver integrado).
- Ajustes e ações rápidas em módulos próprios:
  * Volume do sistema/jogo, mudo, microfone, saída de áudio.
  * Brilho (se o hardware permitir), HDR, resolução e taxa de atualização.
  * Wi-Fi, Bluetooth e controles conectados.
  * Perfil de desempenho/energia, limite de FPS ou monitor de métricas
    somente quando houver mecanismo compatível e autorizado.
  * Capturar tela, iniciar/parar gravação, teclado virtual, modo mouse,
    bloquear tela, retornar ao launcher e acesso a configurações.
  * Notificações recentes e modo não perturbe.
- Personalização: escolher módulos, ordem, métricas visíveis, unidades,
  frequência de atualização, valores de alerta e transparência do painel.
- Modo compacto opcional de telemetria, com poucas métricas sobre o jogo
  (FPS e temperaturas, por exemplo), independente do painel expandido.
- Consumo e segurança: sensores consultados de forma eficiente; reduzir ou
  interromper consultas quando o painel estiver fechado e não houver HUD;
  sem prometer sensores, métricas ou controles não suportados. Respeitar
  permissões do Windows, drivers, anti-cheat e limitações de overlays.
- Alterações críticas (encerrar jogo, suspender, desligar etc.) exigem
  confirmação; configurações gráficas com risco de perda de imagem devem
  oferecer confirmação e reversão automática quando implementável.

4.16. SISTEMA DE BACKLOG E ESTATÍSTICAS PESSOAIS
- Status de progresso por jogo: Não iniciado/A jogar, Jogando, Pausado,
  Zerado, Completado 100%, Abandonado. Favorito é uma marcação independente.
- Listas de desejos, jogos fixados e organização pessoal por franquia.
- Registro manual de jogos e conclusão anteriores ao uso do launcher.
- Meta anual de jogos zerados, calendário de conclusões, ranking pessoal,
  avaliações, anotações e histórico de sessões.
- Retrospectiva mensal e anual com horas jogadas, jogos iniciados/zerados,
  favoritos, plataformas, gêneros, franquias e desenvolvedoras.
- Estatísticas por jogo e por ambiente, incluindo visão geral combinada
  opcional, sem misturar os catálogos PC e RETRÔ.
- Exportação dos dados e opção de editar sessões e status manualmente, para
  corrigir detecções incorretas. Integração futura com o site pessoal.

4.17. MODO RETRÔ - SISTEMA PRÓPRIO INTEGRADO
- Criar um frontend/gerenciador retrô nativo dentro do launcher, com seus
  próprios componentes de UI, dados, navegação e execução.
- Reaproveitar seletivamente componentes de código aberto do BoxShelf e de
  outro programa que será avaliado e escolhido durante a pesquisa técnica.
  Avaliar licenças, atribuição e compatibilidade de componentes; aproveitar
  lógica útil, sem depender do aplicativo BoxShelf em funcionamento e sem
  copiar literalmente sua interface. Não se trata de integração ou ponte
  com um frontend externo.
- Home, biblioteca e navegação por console: NES, SNES, GB, GBC, GBA, N64,
  GameCube, DS, 3DS, Wii, Wii U, Switch e demais sistemas configuráveis.
- Identidade por console/geração: cores, animações, sons, categorias,
  heróis e capas próprias, respeitando a identidade original do launcher.
- Gerenciador de emuladores: adicionar, detectar, configurar e selecionar
  emuladores padrão por sistema, substituindo o padrão por jogo.
- Perfis de execução por emulador e jogo: parâmetros, caminhos,
  configurações de entrada, resolução, shaders, filtros CRT e texturas,
  quando suportados; gerenciar perfis sem sobrescrever configs do usuário
  sem consentimento.
- Scanner automático de pastas monitoradas, identificação de novos jogos,
  detecção de registros ausentes, agrupamento de versões regionais,
  múltiplos discos e duplicatas, com correções manuais.
- Metadados, capas, logos, heróis e imagens via fontes autorizadas ou
  arquivos locais; editor de metadados/artes.
- Categorias para ROM hacks, mods, versões regionais, recompilações (recomps)
  e ports de jogos originalmente lançados para videogames.

CONFIGURAÇÕES RETRÔ - CONSOLES, EMULADORES E CAMINHOS
- Criar uma seção própria nas Configurações do ambiente RETRÔ, acessível pelo
  controle, mouse e teclado, chamada "Consoles, Emuladores e Jogos".
- Exibir um catálogo amplo de plataformas e dos emuladores correspondentes,
  com perfis pré-cadastrados para os principais emuladores de cada sistema e
  suporte extensível a outros emuladores e consoles adicionados pelo usuário.
  Incluir consoles Nintendo (NES, SNES, GB, GBC, GBA, N64, GameCube, DS, 3DS,
  Wii, Wii U, Switch e demais sistemas), PlayStation, Sega, Xbox, portáteis,
  arcade e outras plataformas emuláveis. A lista será validada e ampliada
  durante o desenvolvimento, sem prometer compatibilidade universal.
- Para cada console, o usuário poderá configurar:
  * Pasta(s) de instalação dos emuladores, em qualquer disco.
  * Executável de cada emulador (detectado na pasta ou escolhido manualmente),
    versão, parâmetros, diretório de trabalho e estado da configuração.
  * Uma ou mais pastas que contêm os jogos daquele console, incluindo
    subpastas opcionais e bibliotecas em discos distintos.
  * Emulador padrão e emulador alternativo, com substituição por jogo.
  * Pastas de saves, save states, BIOS (quando necessários e suportados),
    configurações, texturas e artes locais, quando aplicável.
  * Extensões e formatos aceitos, opções de scanner, filtros de arquivos,
    importação automática e preferências de identificação/metadados.
- Permitir vários emuladores por console, um emulador com suporte a vários
  consoles, instalações portáteis e perfis separados do mesmo emulador.
  Não exigir instalação de todos os emuladores: configurar apenas os usados.
- Exibir estados "Não configurado", "Configurado", "Caminho não encontrado"
  e "Pronto para jogar", com opção de validar caminhos e testar lançamento.
  Não baixar automaticamente emuladores, ROMs ou BIOS sem decisão do usuário.
- Exemplo conceitual de organização (caminhos meramente ilustrativos):
  * Nintendo 3DS: Emuladores = D:/Emuladores/3DS/
                   Jogos = E:/Jogos/3DS/ e F:/Biblioteca/3DS/
  * Nintendo Wii: Emuladores = D:/Emuladores/Wii/
                  Jogos = E:/Jogos/Wii/
  * Ports: Pasta de executáveis/projetos = E:/Jogos/Ports/
- Permitir adicionar, alterar, excluir APENAS referências de pastas e
  reconfigurar caminhos sem apagar arquivos reais, perder histórico,
  progresso ou artes já importadas.

LEITURA E IMPORTAÇÃO AUTOMÁTICA DE NOVOS JOGOS
- Após configurar as pastas, o launcher realizará uma leitura inicial dos
  diretórios cadastrados, identificará jogos e montará a biblioteca do
  console correspondente, sem precisar cadastrar cada jogo manualmente.
- Monitorar as pastas configuradas continuamente enquanto o launcher
  estiver em execução: ao adicionar um novo jogo, detectar o arquivo,
  identificar o título/console, criar seu registro, buscar metadados e
  artes e atualizar a biblioteca automaticamente.
- Executar leitura incremental ao iniciar e quando um disco for
  reconectado, para detectar também jogos adicionados com o launcher
  fechado. Oferecer botão "Escanear agora" por console e globalmente.
- Permitir monitoramento de subpastas, múltiplos caminhos e atualização
  seletiva. Esperar uma cópia/download terminar antes de catalogar,
  agrupando múltiplos discos e evitando arquivos auxiliares e duplicatas.
- Reconhecer títulos via nome, identificadores, hash ou fontes de metadados
  compatíveis; quando houver resultado ambíguo, solicitar revisão e nunca
  vincular silenciosamente a arte de outro jogo.
- Caso um arquivo seja movido, renomeado ou um disco seja desconectado,
  preservar o registro, progresso, artes e configurações; permitir
  relocalizar o arquivo e indicar indisponibilidade temporária.
- Notificar discretamente novos jogos importados, com opção de ver os
  recém-adicionados. Processar em segundo plano sem prejudicar a fluidez
  e evitar leituras completas repetidas desnecessariamente.

ARTES COMPLETAS, MÍDIAS FÍSICAS E PERSONALIZAÇÃO
- Após identificar um jogo, buscar e importar automaticamente, conforme
  disponibilidade nas fontes autorizadas e preferências do usuário:
  * Capa frontal da caixa.
  * Verso/contracapa da caixa.
  * Lombada/lateral e capa completa (frente, lombada e verso), se disponível.
  * Cartucho: frente e verso, quando houver imagens separadas.
  * Disco: face impressa, outras faces quando disponíveis e discos
    individuais de jogos com múltiplos discos.
  * Arte transparente do cartucho/disco, caixa 3D e mockup de mídia,
    quando houver versão disponível.
  * Logos transparentes, arte de fundo/heróis, screenshots e metadados.
  * Manual digital fornecido pelo usuário ou vinculado/licenciado.
- Suportar bibliotecas de arte local e provedores autorizados; permitir
  preferências de fonte, região, idioma, resolução e formato de imagem.
- Adicionar, substituir ou remover arte manualmente por categoria, inclusive
  quando não houver resultados automáticos; escolher arquivos locais para
  capa, contracapa, lombada, cartucho, disco, caixa e outros.
- Oferecer visualizador de mídias na página do jogo: miniaturas,
  alternância frente/verso, ampliação e visualização em tela cheia,
  com navegação fluida por controle e mouse.
- Manter mídias específicas de cada plataforma, edição e região, evitando
  associar imagens incorretas; reaproveitar artes aprovadas sem rebaixar
  sua qualidade ou sobrescrever personalizações manuais na próxima leitura.
- Se determinada arte não existir ou não for disponibilizada pela fonte,
  manter um placeholder discreto e indicar a opção de adicionar manualmente.
  Não inventar capas, cartuchos ou discos oficiais nem exigir todos os
  tipos de mídia para cada jogo, pois plataformas e edições diferem.
- Integrar gerenciamento de cache de artes, reconsulta individual,
  identificação de pendências e opção de importar artes em lote.

PORTS E RECOMPS: CONFIGURAÇÃO, IMPORTAÇÃO E ARTES
- Ports de jogos de videogames e recomps permanecem no ambiente RETRÔ,
  mesmo que rodem nativamente no Windows; organizar por console de origem
  e permitir identificação por tipo (emulado, port, recomp).
- Criar uma seção própria "Ports e Recomps" dentro das Configurações RETRÔ,
  além das entradas por console, para cadastrar pastas de ports/recomps.
- Permitir cadastrar um ou mais diretórios a monitorar, executável,
  diretório de trabalho, argumentos, launcher/engine utilizado, pasta
  de dados e saves, quando necessários. Aceitar perfis e manifests
  específicos de cada port, além de cadastro manual.
- Detectar novos ports e recomps nas pastas configuradas e oferecer
  identificação/revisão quando não houver um perfil confiável; não
  executar automaticamente arquivos desconhecidos durante a varredura.
- Não exigir que ports possuam ROM ou emulador. Preservar seu tipo de
  execução nativo, mas associar ao console/jogo original para metadados.
- Ports e recomps terão o MESMO suporte de artes da biblioteca retrô:
  capa frontal, contracapa, lombada, cartucho/disco frente/verso quando
  aplicável, caixa completa, logos e artes de fundo.
- Buscar, quando apropriado, as artes do lançamento original do jogo e
  permitir artes específicas/personalizadas do port ou recomp, inclusive
  projetos que não possuam mídia física própria. Diferenciar claramente
  arte do título original de arte específica da versão portada.
- Permitir que o usuário complete manualmente todas as artes, mesmo que o
  scanner não reconheça sozinho o port/recomp; não migrar esses jogos para
  o ambiente PC.
- RECOMPS: pertencem exclusivamente à aba RETRÔ, mesmo que sejam executáveis
  nativos no PC. Classificar pelo console de origem e pelo tipo de execução,
  com perfil de inicialização próprio. Não os mostrar na biblioteca PC.
- RetroAchievements: integração opcional em emuladores/jogos compatíveis.
- Gerenciamento de saves, save states, backup, restauração e histórico,
  respeitando os formatos e a compatibilidade de cada emulador.
- Manuais digitais fornecidos pelo usuário e links de guias/checklists.
- Gerenciamento de Texture Packs e perfis gráficos por emulador/jogo.
- Verificação de arquivos de BIOS necessários e aviso de pendências, sem
  fornecer ou baixar conteúdo protegido automaticamente.
- Suporte a controle, menu de pause, capturas, painel rápido e sincronização
  nos casos compatíveis; testar individualmente os emuladores.
- Utilizar apenas jogos, BIOS, mídias e recursos que o usuário tenha direito
  de usar. Não incluir conteúdo proprietário de terceiros no launcher.

4.18. MODO CONSOLE E CONTROLE DO SISTEMA
- Opção de iniciar com o Windows e abrir diretamente em tela cheia; fornecer
  uma forma segura de retornar ao desktop sem alterar o shell por padrão.
- Central de Wi-Fi, Bluetooth, resolução, taxa de atualização e HDR;
  seleção de monitor/TV, áudio e brilho quando suportado pelo equipamento.
- Configurações de energia/desligar/suspender/reiniciar com confirmação.
- Informação e reconexão de controles quando os dispositivos permitirem.
- Perfis de desempenho globais e por jogo, respeitando as APIs do sistema
  e as preferências existentes.
- Após o jogo fechar, detectar encerramento e devolver foco à mesma tela.
- Manter o modo de resgate com mouse/cursor virtual e teclado para janelas
  inesperadas, erros e launchers secundários.
- Configurações rápidas acessíveis tanto pelo pause quanto pelo painel
  lateral, sem duplicar a lógica de gerenciamento do sistema.

4.19. SISTEMA AVANÇADO DE CONTROLES
- Remapeamento de botões e atalhos por jogo e globalmente, quando suportado.
- Perfis por modelo/controle, alternância de padrão de confirmação/
  cancelamento Xbox/Nintendo, e atualização dos glyphs dinamicamente.
- Testador de botões/analógicos, calibração, ajuste de deadzone, sensibilidade,
  velocidade de repetição e curvas do cursor virtual.
- Suporte a múltiplos controles, indicadores P1-P4, prioridade do controle
  ativo e reconexão; vibração ajustável na navegação e ações, opcional.
- Feedback visual e sonoro sincronizado com input; nenhum feedback deve
  bloquear a ação, e desligá-lo não pode prejudicar a navegação.
- Navegação espacial determinística, foco inicial previsível, memória de
  foco e scroll por tela, tratamento de grids/painéis modais e foco restaurado
  quando voltamos de outra tela, sempre evitando becos sem saída.
- Bloquear entradas duplicadas entre a UI e jogos enquanto um overlay
  estiver ativo, apenas por métodos compatíveis.
- Teclado virtual e modo mouse com atalhos editáveis, suporte a controle,
  mouse e teclado e indicação clara do modo ativo.

4.20. INTEGRAÇÕES COM O ECOSSISTEMA DO USUÁRIO
- Central de integração modular: o launcher será o ponto de acesso, mas
  Game Mod Sync e Game Mod Hub poderão continuar como projetos independentes.
  Definir contratos de comunicação locais, tratamento de erros e permissões.
- Game Mod Sync:
  * Sincronizar saves antes/depois da sessão quando configurado (PC e RETRÔ
    nos cenários compatíveis); indicador na página do jogo e painel rápido.
  * Histórico e backups versionados, restauração, aviso de conflitos,
    estado offline e fila de pendências. Proteger saves contra substituição
    destrutiva; pedir decisão ao usuário em conflito não resolvido.
  * Exibir localização do save e acesso ao painel de sincronização.
- Game Mod Hub:
  * Visualizar mods instalados, habilitar/desabilitar com segurança e criar
    perfis diferentes; iniciar jogos com ou sem mods quando compatível.
  * Indicadores de perfil ativo e configuração por jogo, evitando mudanças
    irreversíveis sem backup e confirmação.
- Site pessoal:
  * Manter aba Detalhes, conteúdo de organização de franquias e acompanhamento
    do usuário. Estudar integração de dados do backlog, progresso e histórico
    com o site, quando houver API/estrutura adequada.
- BoxShelf NÃO será um aplicativo externo integrado por ponte. Seu código
  aberto poderá servir de base parcial para o sistema retrô próprio (4.17).
  Outro projeto de código aberto será avaliado e escolhido posteriormente.
- As integrações devem ser opcionais: o launcher funciona sem instalar
  módulos adicionais, sem poluir a UI de quem não os utiliza.

4.21. GERENCIAMENTO DE ARMAZENAMENTO
- Tela com discos/pastas e indicadores de espaço usado e disponível,
  separados por biblioteca, mods, mídia, backups e cache, quando mensuráveis.
- Identificar jogos que ocupam mais espaço, jogos instalados nunca jogados,
  instalações ausentes e jogos movidos para outro disco.
- Gerenciar pastas de bibliotecas e localizar novamente executáveis/ROMs
  sem perder histórico nem metadados.
- Mover instalações entre discos apenas por métodos suportados, com
  validação de espaço, backup/recuperação quando necessário e confirmação.
- Configurar limites e limpeza de cache, screenshots, clipes e backups
  sem remover arquivos importantes ou saves sem confirmação.
- Espaço livre dos discos e alertas rápidos no painel lateral (4.15).

4.22. DESEMPENHO, FLUIDEZ, ACESSIBILIDADE E PROTEÇÃO OLED
- Meta: navegação estável a 60 FPS e modos de alta taxa de atualização
  (120/144 FPS ou mais, dependendo do hardware e monitor), configuráveis.
  Medir com protótipos e benchmarks, não prometer números antes dos testes.
- Aceleração gráfica apropriada à tecnologia, animações leves e
  interrompíveis, virtualização de listas e grids, carregamento sob demanda
  e pré-carregamento inteligente de capas próximas ao foco.
- Cache de imagens e metadados com limites, invalidação e limpeza;
  evitar milhares de imagens, vídeos, processos e consultas simultâneas.
- Reduzir ou suspender renderização e tarefas dispensáveis enquanto um
  jogo estiver em execução; manter apenas monitoramento/integrações
  necessários. Permitir perfis Econômico, Equilibrado e Desempenho.
- Inicialização rápida; funcionamento offline do catálogo, histórico e
  lançamento de jogos que suportem este fluxo, sem depender das lojas
  para cada ação da UI.
- Testar latência de input, tempo de abertura, FPS/frametime da interface,
  uso de CPU/GPU/RAM e comportamento com bibliotecas grandes, em configurações
  diferentes. Definir metas mensuráveis antes de fechar a arquitetura.
- Acessibilidade: tamanho de texto, contraste, opções de movimento reduzido,
  áudio/haptics independentes, navegação totalmente acessível por controle.
- Proteção para telas OLED:
  * Escurecimento por inatividade, modo descanso com imagens animadas/
    alternadas e suspensão da reprodução automática de vídeos.
  * Ocultação configurável de elementos estáticos (relógio, indicadores
    e elementos HUD), intensidade de brilho visual e transparência ajustáveis.
  * Avaliar deslocamento sutil de elementos estáticos (pixel shifting da UI)
    sem prejudicar precisão do foco, legibilidade ou capturas.
  * Recursos ajudam a reduzir exposição estática, sem eliminar risco
    de burn-in. Não interferir nos mecanismos de proteção do monitor.
- Manter boa aparência e usabilidade com efeitos desabilitados.

4.23. EXTENSÕES, PORTABILIDADE, SEGURANÇA E MANUTENÇÃO
- API modular de extensões: lojas, emuladores, metadados, sincronização,
  estatísticas, temas, Sound Packs e Animation Packs; versionar contratos
  e documentar o desenvolvimento de plugins.
- Gerenciador de extensões com instalação, ativação/desativação, versão,
  compatibilidade, permissões e resolução de conflitos. Estudar eventual
  camada de compatibilidade com extensões/temas do Playnite; não prometer
  compatibilidade universal.
- Versão instalável e opcionalmente portátil; identificar dependências
  do Windows, drivers e emuladores que ainda exigem instalação.
- Exportar/importar biblioteca, configurações e dados pessoais; backup
  automático, migração entre computadores e restauração de versões.
  Preservar caminhos relativos quando possível, detectar unidades alteradas.
- Atualizações automáticas opcionais, estáveis, com opção de reverter
  quando suportado; migrar bancos mantendo dados pessoais e backups.
- Modo seguro que desabilita plugins/temas opcionais, logs de erros
  (sem senhas, tokens ou dados sensíveis), diagnóstico, restauração de
  padrões e limpeza controlada de cache.
- Credenciais protegidas por mecanismo apropriado do sistema, sem
  armazenar senhas em texto puro. WebViews, plugins e integrações devem
  ter permissões mínimas, e logs não podem revelar segredos.
- Confirmar ações destrutivas (apagar dados, fechar jogos, mover arquivos,
  desligar), validar caminhos e permitir recuperação quando possível.
- Priorizar confiabilidade: falha de integração, rede, emulador ou plugin
  isolado não deve impedir abertura e uso do launcher.


5. IDEIAS EXTRAS DE POLIMENTO (BACKLOG DE VALOR)
--------------------------------------------------------------------------------
1. SteamGridDB integrado: Download automático de capas verticais padronizadas,
   heroes e logos PNG transparentes para deixar todos os jogos uniformes.
2. Extração automática de cor dominante da capa focada para iluminar bordas e
   botões em tempo real.
3. Botão "Roleta / O que jogar hoje?": Sorteia um jogo aleatório da biblioteca
   com animação rápida (com filtros de "Instalados" ou "Nunca jogados").
4. Preview animado ao repousar o foco na Home (2s parado): Efeito Ken Burns
   suave no fundo (opcional nas configs).
5. Onboarding estilo console na 1ª abertura (3 passos: Avatar -> Contas -> Jogar).

6. ORDEM SUGERIDA DE IMPLEMENTAÇÃO (PARA OS AGENTES)
--------------------------------------------------------------------------------
- Fase 0 (Pesquisa e Prova de Conceito):
  * Avaliar as opções A/B da seção 2, APIs/plugins do Playnite, licença e
    viabilidade do BoxShelf e de outro projeto retrô a definir.
  * Prototipar navegação por controle, foco, carrossel, animações e medir
    desempenho. Definir arquitetura, contratos internos, armazenamento,
    identificadores e separação PC/RETRÔ antes de ampliar o código.
  * Prototipar overlay/painel lateral, telemetria e limites de compatibilidade
    sem comprometer jogos protegidos ou a estabilidade do Windows.

- Fase 1 (MVP Navegável e Fundação):
  * Base arquitetural, catálogo local, integração Steam, Home, Página do Jogo
    (tempo, conquistas, trailer mudo), Biblioteca, controle/mouse híbridos,
    lançamento real de jogos, retorno ao launcher e configurações básicas.
  * Home personalizável básica, cache de imagens, navegação consistente,
    identidade própria e funcionamento sem rede quando aplicável.

- Fase 2 (Identidade, Organização e Capturas):
  * Capturas F11 com pastas, galeria, clips em cenários compatíveis,
    coleções coloridas/dinâmicas, franquias, personalização, perfil/avatar,
    Backlog, notas, guias, status de progresso e histórico de sessões.
  * Aba Detalhes com site incorporado, SteamGridDB/edição de arte,
    sons, haptics, acessibilidade, perfis de fluidez e proteção OLED.

- Fase 3 (Experiência Console e Painéis):
  * Menu de Pause, painel lateral direito de acesso rápido (sensores, bateria,
    FPS, rede, armazenamento e ajustes), teclado virtual, presets,
    modo mouse de resgate, perfis e calibração de controle.
  * Configurações do Windows e periféricos compatíveis, modo console,
    telemetria eficiente, armazenamento e testes de compatibilidade de overlay.

- Fase 4 (Ecossistema e Serviços):
  * Lojas Epic/GOG opcionais, perfil social, amigos, atividade, notificações
    de Updates/DLCs, retrospectivas, estatísticas, início com Windows,
    integração Game Mod Sync, Game Mod Hub e evolução do site pessoal.
  * Backups, importação/exportação, portabilidade e diagnóstico robusto.

- Fase 5 (Expansão Retrô Própria):
  * Desenvolver a biblioteca e o frontend retrô integrados ao launcher,
    reaproveitando componentes autorizados do BoxShelf e de outro projeto
    aberto após pesquisa. Não depender de aplicativo externo.
  * Consoles, catálogo de emuladores e definições de múltiplos caminhos
    por console, scanner inicial/incremental e monitoramento automático
    das pastas, identificação de jogos novos, metadados, agrupamentos,
    ROM hacks, ports e recomps EXCLUSIVAMENTE no RETRÔ.
  * Importação e edição de artes completas por jogo/versão (capa e
    contracapa, lombada, cartucho/disco frente e verso, caixas, logos
    etc.), inclusive para ports/recomps; visualizador de mídias.
  * Conquistas, saves, perfis, Texture Packs, filtros, manuais e integração
    de recursos comuns.
  * Ajustar o menu de pause e o painel rápido a emuladores compatíveis.

- Fase 6 (Extensibilidade e Refinamento):
  * API e gerenciador de extensões, compatibilidade avaliada com Playnite,
    temas, Sound Packs/Animation Packs, atualizações e reversão, modo seguro,
    migração, manutenção e refinamento contínuo de desempenho e UX.
  * Validar a experiência completa com bibliotecas pequenas e grandes,
    diferentes controles, monitores, jogos, lojas e emuladores.

Observação: as fases são sugestões de prioridade, não compromissos rígidos.
Segurança, permissões, backups essenciais, arquitetura modular e desempenho
devem ser considerados desde a Fase 0/1, e não adiados para o final.


7. CRITÉRIOS DE ACEITAÇÃO E DECISÕES PENDENTES
--------------------------------------------------------------------------------
Critérios principais:
- O aplicativo é utilizável em tela cheia sem mouse/teclado para os fluxos
  principais, mas mantém suporte híbrido completo.
- O foco não se perde durante navegação, retorno de jogos, troca de ambiente,
  modais ou mudança de dispositivo de entrada; a UI responde imediatamente.
- Biblioteca PC não contém recomps de videogames; todos são classificados
  na biblioteca RETRÔ, inclusive quando executam sem emulador.
- Modo RETRÔ é parte do launcher, com catálogo, execução e gerenciamento
  próprios. Não requer o BoxShelf instalado para funcionar.
- Em Configurações RETRÔ, é possível indicar os caminhos dos emuladores e
  das pastas de jogos por console, configurar múltiplas pastas e escolher
  emuladores padrão/alternativos. O aplicativo detecta e importa novos
  jogos automaticamente, inclusive após reinicializar/reconectar o disco.
- A biblioteca RETRÔ oferece artes de caixa, frente/verso, lombada e
  cartucho/disco quando disponíveis, com edição manual e visualizador.
  Ports/recomps são monitorados, catalogados e recebem as mesmas artes,
  sem serem direcionados à biblioteca PC.
- Menu de Pause e painel lateral direito são ações distintas, configuráveis,
  com foco restaurado ao fechar e estados indisponíveis tratados claramente.
- Métricas e ajustes somente aparecem como disponíveis quando houver suporte
  real do jogo, hardware, dispositivo, drivers e permissões.
- O launcher não acessa, altera ou exclui dados de jogo sem autorização
  adequada; preserva saves, configurações, biblioteca e histórico.
- Testar tempos de inicialização, latência de input, estabilidade de frames,
  pressão de memória, bibliotecas extensas e consumo durante jogos.

Decisões técnicas ainda pendentes (não começar assumindo soluções):
- Escolha de arquitetura/frontend e forma de reutilizar o Playnite.
- Seleção do outro programa aberto para complementar BoxShelf, avaliação
  das respectivas licenças e dos componentes com valor real.
- Formato do banco, contratos de plugins, IPC/API e compatibilidade com
  extensões e temas do Playnite.
- Forma de captura de tela/clipes, overlay, monitoramento de hardware e
  configuração do sistema com compatibilidade comprovada e segurança.
- Definição final de atalho do painel lateral, mapeamentos por controle,
  presets visuais e módulos padrão.
- Fontes de metadados, arte, duração de jogos, conquistas, notícias, DLCs e
  estatísticas; permissões, limites, autenticação e condições de uso.
- Profundidade das integrações Game Mod Sync, Game Mod Hub e site pessoal,
  conforme seus contratos e a evolução dos projetos.
- Nome, logotipo, identidade visual final e metas quantitativas de desempenho.

================================================================================
FIM DA ESPECIFICAÇÃO CONSOLIDADA
================================================================================

```
