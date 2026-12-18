# Launcher (nome provisório)

Launcher de jogos em modo Big Picture para Windows, feito para ser **fluido e "crocante"** no controle,
com dois ambientes:

- **PC** — seus jogos da Steam (Epic/GOG depois), com Home, Biblioteca e Página do jogo.
- **Retrô** — estante de caixas por console, emuladores, ports e recomps *(em construção)*.

> Protótipo em desenvolvimento. Licença **GPL-3.0-or-later**.

## Rodar

Requer Node 22+ e a Steam instalada.

```bash
npm install
npm run dev        # janela (1600x900)
npm run dev:full   # tela cheia
```

## Controles

| Ação | Controle (Xbox) | Teclado |
|---|---|---|
| Navegar | D-pad / analógico | Setas |
| Abrir / Jogar | A | Enter |
| Voltar | B | Esc |
| Trocar aba (Início → Biblioteca → Retrô) | LB / RB | Q / E |
| Buscar (Biblioteca) | Y | F |
| PC ⇄ Retrô | View | M |

O mouse também funciona: mexer o mouse mostra o cursor; usar o controle ou o teclado o esconde.
Os ícones dos botões mudam sozinhos para Xbox, PlayStation, Nintendo ou teclado.

## Como funciona

- **Sem chave de API:** jogos instalados, horas jogadas e última sessão vêm dos arquivos locais da Steam
  (`libraryfolders.vdf`, `appmanifest_*.acf`, `localconfig.vdf`).
- **Artes:** capas 600×900 do CDN da Steam (guardadas em cache), herói e logo do cache local da Steam.
- **Jogar:** abre `steam://rungameid/<id>`; o launcher acompanha o jogo e, quando ele fecha, atualiza as horas
  e volta ao foco.

## Estrutura

```
src/main       processo principal (Steam, imagens, janela)
src/preload    ponte segura main ⇄ interface
src/renderer   interface React (telas, navegação, sons)
src/shared     tipos compartilhados
```

## Verificação visual

`npm run capture` abre o app fora da tela (sem roubar o foco) e salva capturas de cada tela em `.captures/`.
Passos personalizados: `CAPTURE_STEPS="home,move-right,library" npm run capture`.

## Créditos e inspiração

- [Boxshelf](https://github.com/sassiestrhihno/boxshelf-source) (GPL-3.0): referência para a estante do modo Retrô.
- [Emufii](https://github.com/jojodogm-ctrl/emufii): inspiração de ideias e visual do modo Retrô (sem uso de código).

Nenhuma ROM, BIOS ou arte de jogo é distribuída com este projeto.
