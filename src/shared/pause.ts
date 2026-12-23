// O menu só recebe dados de apresentação e um token descartável de confirmação.
// Caminhos, PIDs e a escolha de como encerrar ficam no processo principal.
export type PauseCommand = 'panel' | 'keyboard' | 'mouse' | 'type' | 'state' | 'resume' | 'home' | 'settings' | 'capture' |
  'lower' | 'raise' | 'mute' | 'close' | 'suspend' | 'shutdown' | 'confirm' | 'cancel';
export interface PauseInfo { title: string; cover: string; start: number; source: string;
  /** Wii U e 3DS têm o próprio Menu HOME (v1.8). */
  home?: { kind: import('./gameplay').ScreenKind; id: string; background: string; paused: boolean; /** Há um controle ligado: o rodapé já começa com os botões dele. */ pad?: boolean } }
export interface PauseReply {
  panel?: boolean;
  mode?: "keyboard" | "mouse"; title?: string; theme?: string;
  game?: PauseInfo;
  error?: string;
  prompt?: { token: string; title: string; detail: string; accept: string };
}
