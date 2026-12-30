# Compilar, testar e publicar

## Compilar
Requer Node.js 22.12 ou mais recente. Rode tudo na raiz do repositório.

```sh
npm install
npm run dev        # janela 1600x900
npm run dev:full   # tela cheia
npm run build      # dist/
npx tsc -p .       # confere os tipos
npm run capture    # telas em .captures/, sem aparecer no monitor
npm run dist       # instalador em release/
```

- `npm run capture` aceita `CAPTURE_STEPS=home,library,game,retro,move-down-right` e `CAPTURE_PORTRAIT=1` (1080×1920).
- A captura usa um perfil temporário, mas mostra os **jogos reais da Steam deste PC**. Para imagem pública, use sempre `CAPTURE_LARGE=1` (ou `CAPTURE_PC_COUNT`), que põe jogos fictícios. `CAPTURE_REAL=1` abre o perfil verdadeiro: não use em testes.
- `npm run dist` aceita `LAUNCHER_SAIDA` (muda a pasta) e exige `LAUNCHER_GOOGLE_KEY` com o caminho da chave do Google. `npm run dist -- --sem-chave` gera sem ela, só para teste: a versão publicada sempre leva a chave. O arquivo fica fora do repositório; nunca mostre nem copie o conteúdo.
- `build/console.ico` é o ícone "Modo Console" da área de trabalho. `scripts/distribution.mjs` o põe ao lado do programa instalado, fora do pacote, porque o Windows precisa ler o arquivo.
- Instalador de teste local, com o `npm run build` já feito: `LAUNCHER_SAIDA=release/teste-<nome> node scripts/distribution.mjs --sem-chave`. Ele empacota o `dist/` que está pronto, então compile antes. Sem a chave, tanto a nuvem dos saves quanto as ROMs do Drive pedem um arquivo de chave da pessoa.

## Testar
- `tests/` — `node --test --test-concurrency=1 tests/*.cjs` (tudo, inclusive interface; em paralelo os testes de interface disputam a instância única). O `*.cjs` também pega os arquivos de apoio, que não têm testes: não conte esses como testes; a lista está mais abaixo, em "Testes sem interface". Após o build, `node tests/instance.cjs` e os testes de interface `node tests/<nome>-ui.cjs` (Electron com perfil temporário e controle simulado; suporte em `tests/electron-ui.cjs`).
- `tests/secondary-monitor.cjs` — com `UI_SECONDARY=1`, limita os testes de interface ao segundo monitor e emula o foco. As capturas continuam fora da tela.
- Testes da nuvem: `tests/cloud.cjs` e `tests/cloud-ui.cjs` (`tests/cloud-kit.cjs` é apoio). Com `SAVE_HOME_SANDBOX` a nuvem é uma pasta do perfil temporário, sem internet. Isso não isola a Steam: os testes de tela abrem o launcher inteiro, que lê a biblioteca instalada e a conta deste PC. Para não tocar nesses dados, rode só o `tests/cloud.cjs`. O teste "sorteio" joga em dois PCs de mentira, com quedas, Steam atrasada e contas trocadas, e confere a cada passo se algum progresso se perdeu.
- Testes do Modo Console: `tests/console-mode.cjs`, `tests/console-mode-ui.cjs` e `tests/console-ask-ui.cjs` (a pergunta do ícone, com o launcher fechado, aberto e já no modo). O Windows é de mentira: nada reinicia. Rode `console-ask-ui` **sem** `UI_SECONDARY=1`: com ela falha, porque `secondary-monitor.cjs` usa `showInactive()`, que não mostra janela modal. Esse teste simula o foco, então não prova que a pergunta recebe o foco real do Windows. Os testes do guardião rodam o roteiro de verdade, com programas falsos, e podem demorar bastante com o PC ocupado (o limite é de 10 minutos por execução). O teste da desinstalação precisa do NSIS do electron-builder e é pulado sem ele.
- Testes das ROMs do Google Drive: `tests/drive-roms.cjs`, `tests/drive-packs.cjs` (jogos em pasta e compactados) e `tests/drive-roms-ui.cjs`. `tests/google-tab-ui.cjs` mostra a aba "Nuvem e Google Drive" como na versão publicada, com uma chave de mentira. São apoio, não testes: `drive-kit.cjs` (um Drive de mentira num servidor deste PC), `drive-launcher.cjs` (um launcher sem interface) e `archive-kit.cjs` (compactados montados byte a byte). Nunca usam conta nem chave de verdade.
- Testes do medidor e do FPS: `tests/performance-monitor.cjs` (sensores), `tests/hud.cjs`, `tests/fps.cjs` e `tests/meter-ui.cjs`. Leituras, eventos e permissão são inventados: nada pede administrador nem muda grupo do Windows.
- Testes das franquias: `tests/franchises.cjs` e `tests/franchises-ui.cjs`, com dados da Steam inventados. `franchises-kit.cjs` é apoio, não teste. O de tela leva uns 5 minutos: não é travamento.
- Testes dos emuladores: `tests/emulator-pads.cjs` e `emulator-pads-ui.cjs` (controles), `tests/emulator-download.cjs` e `emulator-store-ui.cjs` (baixar), `tests/emulator-folders.cjs` e `emulator-folders-ui.cjs` (pastas de saves) e `tests/vita3k.cjs`. Os sites, os programas e as pastas são de mentira: nenhum emulador de verdade é baixado, lido nem aberto.
- `tests/retro-filters-ui.cjs` anda por todos os filtros do Retrô. `tests/contrast-ui.cjs` mede se dá para ler cada tela, no claro e no escuro, e também com a arte do jogo toda branca e toda preta; `CONTRAST_ONLY=controles,perfil` roda só essas telas.
- `tests/steam-attention-ui.cjs` e `tests/steam-popup-help-ui.cjs`: o aviso "A Steam precisa da sua atenção", na frente das outras janelas e sumindo quando o jogo abre. Nenhuma Steam é aberta. O teclado da tela fica em `tests/keyboard-ui.cjs`.
- Testes da aparência: `tests/library-background.cjs` e `tests/library-background-ui.cjs` (fundos e vídeo), `tests/retro-shelf.cjs` e `tests/retro-shelf-ui.cjs` (Últimos jogados e perfil pelo controle). Pausa e fechar o jogo ficam em `tests/pause.cjs`.
- `src/main/captureLibrary.ts`, `capturePerformance.ts` e `tests/performance.cjs` — bibliotecas em perfil descartável, medições de abertura e navegação e ciclos de telas e janelas. `CAPTURE_PC_COUNT=50`, `2000` ou `10000` seleciona o volume de PC. `CAPTURE_RETRO_COUNT=5000` adiciona as entradas fictícias do Retrô. Para o ensaio completo, compile e rode `node --test tests/performance.cjs` com `PERF_VALIDATION=1`.

Variáveis só de teste, sempre com perfil temporário:

| Variável | Para quê |
| :--- | :--- |
| `UI_SECONDARY=1` | Testes de interface no segundo monitor |
| `UI_PROFILE`, `UI_PAD_CLICK` | Perfil temporário e clique simulado; o apoio dos testes preenche |
| `SAVE_HOME_SANDBOX` | Saves, nuvem e lojas numa pasta de mentira |
| `CLOUD_FIXTURE`, `BOXART_FIXTURE`, `FACTS_FIXTURE`, `READING_FIXTURE`, `RETRO_ART_TEST_FILE` | Respostas prontas no lugar da internet ou de arquivos escolhidos |
| `CONSOLE_FIXTURE=1` | Telas como se a entrada fosse pelo Modo Console, sem mexer no Windows |
| `DRIVE_ROMS_FIXTURE` | Endereço do Google Drive de mentira das ROMs. Só vale com `SAVE_HOME_SANDBOX` e em `http://127.0.0.1`; sem ele não há rede |
| `DRIVE_ROMS_KEY` | Arquivo de chave fictício, no lugar da janela de escolher arquivo |
| `GOOGLE_KEY_FIXTURE` | Arquivo com uma chave do Google de mentira, no lugar da que vem na versão publicada. Só vale com `SAVE_HOME_SANDBOX`, em que a verdadeira nunca é usada |
| `FRANCHISES_FIXTURE` | Pasta com `steam` e `jogos.json` inventados, no lugar da biblioteca. Sem ela, o robô das franquias não roda nos testes |
| `EMULATOR_FOLDERS_DEMO=1` | Pastas de saves dos emuladores de mentira |
| `SAVES_SHUFFLE` | `início,quantidade,passos` do sorteio dos saves: `11,40,60` roda 40 sorteios de 60 passos, a partir do 11. Sem ela, só alguns escolhidos |
| `SECOND_FIXTURE` | Segunda tela de mentira |
| `RETRO_STABLE_MS` | Encurta a espera por arquivo ainda sendo copiado |
| `CAPTURE_STORES`, `CAPTURE_SOCIAL`, `CAPTURE_STATS`, `CAPTURE_SS`, `CAPTURE_RA`, `CAPTURE_BACKUP`, `CAPTURE_GRID` (com `=1`) | Dados de demonstração nas capturas. `STORES`, `STATS` e `BACKUP` só valem junto com `CAPTURE_LARGE=1` ou `CAPTURE_PC_COUNT` |

Na prática:
1. `npx tsc -p .`.
2. Testes sem interface: todos os `tests/*.cjs`, menos os `*-ui.cjs`, os de apoio (`electron-ui`, `cloud-kit`, `drive-kit`, `drive-launcher`, `archive-kit`, `franchises-kit`, `secondary-monitor`) e os que precisam de preparo (`instance`, `performance`, `distribution`). Podem ser divididos em duas metades rodando juntas.
3. `npm run build` e os testes de interface das telas mexidas, **um de cada vez**: `node tests/<nome>-ui.cjs`, com `UI_SECONDARY=1` para ficar no segundo monitor (sem um segundo monitor ligado, e sempre no `console-ask-ui`, rode sem a variável). Precisam da Steam instalada com pelo menos um jogo. Mudou foco, cor ou botão? Rode também `focus-ui`. Mudou cor? Rode o `contrast-ui`.

Nenhum teste pode mexer nos saves, telas, HDR, som, energia, controles, Bluetooth ou programas reais do dono. Para testar junto com o GameModeSync, use o .exe dele com `GMS_DADOS` apontando para uma pasta temporária e `GMS_RUN_TESTE=1`, numa cópia com outro nome.

## Chave do Google para as ROMs do Drive
**Quase ninguém precisa disto.** A versão publicada já traz a chave do launcher (`LAUNCHER_GOOGLE_KEY`), que serve para os saves e para as ROMs: a pessoa só entra na conta. O guia abaixo é para uma cópia sem chave, como a gerada com `--sem-chave`. Um resumo está no launcher, em **Como criar essa chave**: mudou um, mude o outro. A chave própria é grátis e fica só no PC da pessoa.

1. Entre no [Google Cloud](https://console.cloud.google.com/) com a conta que tem as ROMs e crie um **projeto novo**, só para isto.
2. Em **APIs e serviços → Biblioteca**, procure **Google Drive API** e clique em **Ativar**.
3. Em **Google Auth Platform**, clique em começar e preencha o nome do app e o seu e-mail. No público, escolha **Pessoal** (Personal): só a sua conta entra, e o login não vence toda semana.
4. Em **Clientes → Criar cliente**, escolha o tipo **App para computador** (Desktop app) e crie.
5. **Baixe o arquivo JSON na hora.** Depois o Google não mostra mais o segredo inteiro. Se perder, crie outro cliente.
6. No launcher, abra **Configurações → Nuvem e Google Drive**, vá em **2. Jogos**, escolha o arquivo, entre no Google e marque a permissão do Drive. Depois, escolha as pastas dos jogos.

Bom saber:
- O Google descreve a permissão como ver e baixar **todos** os arquivos do Drive, porque não existe uma só para algumas pastas. O launcher lista as pastas para você escolher e só procura jogos nas escolhidas. Ele não muda nem apaga nada lá.
- Com o público **Externo** em **Teste**, é preciso pôr o seu e-mail em "Usuários de teste", e o login [vence a cada 7 dias](https://support.google.com/cloud/answer/15549945). Aí é só entrar de novo: os downloads continuam. Para não vencer, use **Publicar app**. O Google pode mostrar o aviso de app não verificado, esperado num app que você mesmo criou.
- "Pessoal" só pode ser escolhido na criação: um projeto Externo não vira Pessoal.
- Nunca mande esse arquivo para ninguém.

Conferido nas páginas do Google em 25/12/2026: [público e prazo do login](https://support.google.com/cloud/answer/15549945), [cliente e segredo](https://support.google.com/cloud/answer/15549257), [quando não precisa de verificação](https://support.google.com/cloud/answer/13464323), [permissões do Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) e [ativar a API](https://developers.google.com/workspace/guides/enable-apis). **Falta confirmar** numa conta real: os nomes dos botões em português, o arquivo baixado vir em JSON (as páginas só falam em baixar o segredo) e o modo Pessoal funcionando com esta permissão.

## Como preparar os jogos no Drive
Guia para quem usa. O mesmo texto está no [README](../README.md#como-preparar-os-jogos-no-drive): mudou um, mude o outro.

1. Faça **uma pasta por console**, com o nome dele: `PS3`, `Xbox 360`, `Wii U`, `PS1`.
2. Jogo que é uma pasta (PS3, Xbox 360, Wii U): compacte a pasta inteira, **um compactado por jogo**, com o nome do jogo. No Windows: botão direito na pasta, compactar em **.zip**.
3. Prefira **.zip**. Também servem .rar e .7z, desde que os nomes de dentro não estejam em japonês ou outro alfabeto.
4. **Sem senha e sem dividir em partes.**
5. Jogo de vários discos: um compactado por disco, com o mesmo nome e `(Disc 1)`, `(Disc 2)` no final.
6. Arcade: deixe o `.zip` como está. Ele não é aberto.

O launcher baixa, descompacta, confere e apaga a cópia baixada. O arquivo do Drive não muda. Durante a instalação, o disco precisa caber o compactado **e** o jogo aberto.

## Publicar
Só com a autorização do dono, dada para aquela versão. O launcher é instalado e atualizado **só pelo GameModeHub**.

**Antes da primeira versão com as ROMs do Drive**, no projeto do Google da chave do launcher:
- **Google Drive API** ativada.
- Permissão `drive.readonly` incluída na tela de consentimento, ao lado da `drive.file` dos saves.
- App em produção. Em teste, só entra quem está na lista de testadores, e o login vence em 7 dias.
- O Google mostra o aviso de **app não verificado** e aceita no máximo **100 pessoas novas** por essa tela. O limite vale para a vida toda do projeto e não pode ser zerado. Depois dele, aparece "Acesso bloqueado".
- Para tirar o aviso e o limite é preciso a verificação do Google. O `drive.readonly` é do grupo mais restrito, que só aceita alguns tipos de app (cópia e sincronização, produtividade e educação, relatórios e segurança). Pode ser que um launcher não se encaixe.
- Entrar com uma conta que não seja a dona do projeto e conferir as duas ligações.

Conferido nas páginas do Google em 28/12/2026: [limite e estado do app](https://support.google.com/cloud/answer/15549945), [app não verificado](https://support.google.com/cloud/answer/7454865) e [permissões do Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth). O estado do projeto do launcher não foi conferido.

1. Suba a versão em `package.json` e `package-lock.json` e escreva o CHANGELOG no `README.md`, em linguagem de quem usa. Atualize também o [histórico](historico.md) e o [roadmap](roadmap.md).
2. Rode os testes acima e a rodada longa dos saves: `SAVES_SHUFFLE=11,40,60 node --test tests/cloud.cjs`.
3. Gere o instalador: `LAUNCHER_SAIDA=release/vX.Y.Z LAUNCHER_GOOGLE_KEY=<arquivo> npm run dist`.
4. Confira o que foi gerado, com a mesma pasta: `LAUNCHER_SAIDA=release/vX.Y.Z TEST_DISTRIBUTION=1 node --test tests/distribution.cjs`.
5. Commit `vX.Y.Z: versão e CHANGELOG`, tag anotada `vX.Y.Z` e envio da `main` e da tag.
6. No depósito `GameModeLauncher-Arquivos`, crie a release `vX.Y.Z` como rascunho, só com `GameModeLauncher-X.Y.Z-Instalador.exe`. Confira tamanho e SHA-256 e só então publique como a mais recente: é a que o Hub baixa.
7. Na página `GameModeLauncher`, crie a release `vX.Y.Z` sem nenhum arquivo: no topo, o [link direto do GameModeHub.exe](https://github.com/enzoleite78-svg/GameModeHub/releases/latest/download/GameModeHub.exe); depois, as novidades.
8. Baixe o instalador de volta e compare o SHA-256 com o testado.

Os comandos `VARIAVEL=valor comando` são do Git Bash. No PowerShell, use `$env:VARIAVEL = 'valor'` antes, em outra linha.

Cuidados:
- Não mude o `appId`: a atualização deixaria de reconhecer a instalação e os dados.
- O botão Desinstalar do Hub (1.4) roda `Uninstall GameModeLauncher.exe` com `/currentuser /S`. Se mudar o nome, os parâmetros ou o `appId`, avise o projeto do Hub.
- Campo novo em `hub-setup.json` também precisa mudar no Hub (`Escolhas.cs`).
- Instalador ou Hub aberto pelas ferramentas do Claude pode gravar o registro e pastas novas do AppData numa área que só o Claude vê. Para instalar de verdade, o dono abre, ou use o terminal dele e confira por lá.
- O instalador não tem assinatura de código e o Windows pode mostrar o SmartScreen. Nunca desative nem contorne essa proteção.
