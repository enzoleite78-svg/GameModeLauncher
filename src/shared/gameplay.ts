// O que o launcher prepara em volta do jogo (v1.8): HDR, uma ou duas telas, Modo Jogo e botões extras do controle.
export type HdrChoice = 'follow' | 'on' | 'off';
export type ScreenChoice = 'one' | 'two';
/** Emuladores de consoles com duas telas. */
export type ScreenKind = 'wiiu' | '3ds' | 'ds';
export interface PlayOptions {
  hdr: HdrChoice;
  autoHdr: boolean;
  /** Só nos jogos de Wii U, 3DS e DS. */
  screens: { kind: ScreenKind; choice: 'ask' | ScreenChoice; enabled: boolean } | null;
}
export interface ScreenItem { id: string; name: string; active: boolean; primary: boolean; chosen: boolean; /** Criada por um programa, sem monitor de verdade. */ virtual: boolean }
/** O que dá para saber do Sunshine sem senha. `program` vazio = não instalado; `code` = o nome da tela escolhida para ele; `right` = já é ela que ele transmite. */
export interface StreamState { program: string; open: boolean; screen: string; code: string; right: boolean; connected: boolean }
export interface SecondScreenState { screens: ScreenItem[]; /** Acender durante o jogo se estiver apagada. */ light: boolean; stream: StreamState }
export interface ScreenAsk { /** Pode acender sozinha ao abrir o jogo. */ light: boolean; token: string; game: string; kind: ScreenKind; screens: ScreenItem[]; notice: string; /** Imagem escolhida pela pessoa; vazio = fundo desenhado. */ background: string }
/** 'same' = abrir como o emulador está, sem mudar nada. */
export interface ScreenReply { choice: ScreenChoice | 'same'; remember: boolean }

export interface ModeOption { id: string; name: string; chosen: boolean; /** Ligado, aberto ou em uso agora. */ active: boolean }
export interface PlayModeState {
  on: boolean;
  busy: boolean;
  /** Nada escolhido ainda: ligar não faria nada. */
  empty: boolean;
  hdr: boolean;
  programs: ModeOption[];
  screens: ModeOption[];
  audio: ModeOption[];
  plans: ModeOption[];
  /** O que não deu certo na última vez. */
  notes: string[];
}
export type PlayModeChange = { kind: 'program' | 'screen'; id: string } | { kind: 'audio' | 'plan'; id: string | null } | { kind: 'hdr'; on: boolean };

export const padTargets = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'L3', 'R3', 'Back', 'Start', 'Up', 'Down', 'Left', 'Right'] as const;
/** '' = sem função. '?' = algo feito no programa do fabricante, que o launcher não refaz. */
export type PadTarget = (typeof padTargets)[number] | '' | '?';
export interface ExtraButton { id: string; back: boolean; target: PadTarget; /** Escolhido no launcher; falso = o que já estava no controle. */ own: boolean }
export interface ExtraPad { id: string; name: string; battery: number | null; charging: boolean; buttons: ExtraButton[]; /** O controle está num perfil de fábrica, que não aceita mudanças. */ locked: boolean; readable: boolean }
export interface ExtrasState { enabled: boolean; playing: boolean; pads: ExtraPad[] }
