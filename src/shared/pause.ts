// O menu só recebe dados de apresentação e um token descartável de confirmação.
// Caminhos, PIDs e a escolha de como encerrar ficam no processo principal.
export type PauseCommand = 'panel' | 'keyboard' | 'mouse' | 'type' | 'state' | 'resume' | 'home' | 'settings' | 'capture' |
  'lower' | 'raise' | 'mute' | 'close' | 'suspend' | 'shutdown' | 'confirm' | 'cancel';
/** Visual do Menu HOME (v1.8): um por console com desenho próprio; os outros usam o universal. */
export type PauseSkin = Exclude<import('./gameplay').ScreenKind, 'ds'> | 'nes' | 'snes' | 'n64' | 'gc' | 'gba' | 'ps1' | 'ps2' | 'ps3' | 'ps4' | 'psp' | 'vita' | 'xbox' | 'x360' | 'universal';
const own: readonly string[] = ['wiiu', 'nes', 'snes', 'n64', 'gc', 'gba', 'ps1', 'ps2', 'ps3', 'ps4', 'psp', 'vita', 'xbox', 'x360'];
export const pauseSkin = (system: string): PauseSkin => system === 'n3ds' ? '3ds' : own.includes(system) ? system as PauseSkin : 'universal';
export interface PauseInfo { title: string; cover: string; start: number; source: string;
  /** Os jogos do Retrô têm o Menu HOME, com o visual do console (v1.8). */
  home?: { kind: PauseSkin; background: string; /** Sem valor: ainda não se sabe, ou a pausa está desligada. */ paused?: boolean; /** Há um controle ligado: o rodapé já começa com os botões dele. */ pad?: boolean } }
export interface PauseReply {
  panel?: boolean;
  /** Aviso solto: o jogo parou ou voltou a rodar com o menu aberto. */ paused?: boolean;
  mode?: "keyboard" | "mouse"; title?: string; theme?: string;
  game?: PauseInfo;
  error?: string;
  prompt?: { token: string; title: string; detail: string; accept: string;
    /** O que aparece no lugar da pergunta enquanto a ação demora. */ wait?: string; waiting?: boolean };
}
