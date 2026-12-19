// O menu só recebe dados de apresentação e um token descartável de confirmação.
// Caminhos, PIDs e a escolha de como encerrar ficam no processo principal.
export type PauseCommand = 'state' | 'resume' | 'home' | 'settings' | 'capture' |
  'lower' | 'raise' | 'mute' | 'close' | 'suspend' | 'shutdown' | 'confirm' | 'cancel';
export interface PauseInfo { title: string; cover: string; start: number; source: string }
export interface PauseReply {
  game?: PauseInfo;
  error?: string;
  prompt?: { token: string; title: string; detail: string; accept: string };
}
