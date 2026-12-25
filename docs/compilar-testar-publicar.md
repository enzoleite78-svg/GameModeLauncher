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

## Testar
- `tests/` — `node --test --test-concurrency=1 tests/*.cjs` (tudo, inclusive interface; em paralelo os testes de interface disputam a instância única); após o build, `node tests/instance.cjs` e os testes de interface `node tests/<nome>-ui.cjs` (Electron com perfil temporário e controle simulado; suporte em `tests/electron-ui.cjs`).
- `tests/secondary-monitor.cjs` — com `UI_SECONDARY=1`, limita os testes de interface ao segundo monitor e emula o foco. As capturas continuam fora da tela.
- Testes da nuvem: `tests/cloud.cjs` e `tests/cloud-ui.cjs` (`tests/cloud-kit.cjs` é apoio). Com `SAVE_HOME_SANDBOX` a nuvem é uma pasta do perfil temporário, sem internet.
- `src/main/captureLibrary.ts`, `capturePerformance.ts` e `tests/performance.cjs` — bibliotecas em perfil descartável, medições de abertura e navegação e ciclos de telas e janelas. `CAPTURE_PC_COUNT=50`, `2000` ou `10000` seleciona o volume de PC. `CAPTURE_RETRO_COUNT=5000` adiciona as entradas fictícias do Retrô. Para o ensaio completo, compile e rode `node --test tests/performance.cjs` com `PERF_VALIDATION=1`.

Variáveis só de teste, sempre com perfil temporário:

| Variável | Para quê |
| :--- | :--- |
| `UI_SECONDARY=1` | Testes de interface no segundo monitor |
| `UI_PROFILE`, `UI_PAD_CLICK` | Perfil temporário e clique simulado; o apoio dos testes preenche |
| `SAVE_HOME_SANDBOX` | Saves, nuvem e lojas numa pasta de mentira |
| `CLOUD_FIXTURE`, `BOXART_FIXTURE`, `FACTS_FIXTURE`, `READING_FIXTURE`, `RETRO_ART_TEST_FILE` | Respostas prontas no lugar da internet ou de arquivos escolhidos |
| `CONSOLE_FIXTURE=1` | Telas como se a entrada fosse pelo Modo Console, sem mexer no Windows |
| `SECOND_FIXTURE` | Segunda tela de mentira |
| `RETRO_STABLE_MS` | Encurta a espera por arquivo ainda sendo copiado |
| `CAPTURE_STORES`, `CAPTURE_SOCIAL`, `CAPTURE_STATS`, `CAPTURE_SS`, `CAPTURE_RA`, `CAPTURE_BACKUP`, `CAPTURE_GRID` (com `=1`) | Dados de demonstração nas capturas. `STORES`, `STATS` e `BACKUP` só valem junto com `CAPTURE_LARGE=1` ou `CAPTURE_PC_COUNT` |

Na prática:
1. `npx tsc -p .`.
2. Testes sem interface: todos os `tests/*.cjs`, menos os `*-ui.cjs`, os de apoio (`electron-ui`, `cloud-kit`, `secondary-monitor`) e os que precisam de preparo (`instance`, `performance`, `distribution`). Podem ser divididos em duas metades rodando juntas.
3. `npm run build` e os testes de interface das telas mexidas, **um de cada vez**: `node tests/<nome>-ui.cjs`, com `UI_SECONDARY=1` para ficar no segundo monitor (sem um segundo monitor ligado, rode sem a variável). Precisam da Steam instalada com pelo menos um jogo. Mudou foco, cor ou botão? Rode também `focus-ui`.

Nenhum teste pode mexer nos saves, telas, HDR, som, energia, controles, Bluetooth ou programas reais do dono. Para testar junto com o GameModeSync, use o .exe dele com `GMS_DADOS` apontando para uma pasta temporária e `GMS_RUN_TESTE=1`, numa cópia com outro nome.

## Publicar
Só com a autorização do dono, dada para aquela versão. O launcher é instalado e atualizado **só pelo GameModeHub**.

1. Suba a versão em `package.json` e `package-lock.json` e escreva o CHANGELOG no `README.md`, em linguagem de quem usa. Atualize também o [histórico](historico.md) e o [roadmap](roadmap.md).
2. Rode os testes acima.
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
