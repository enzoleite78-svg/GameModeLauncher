// Modo Console: entrar no Windows direto no launcher, sem a área de trabalho. A interface recebe só nomes e tokens.
export interface ConsoleApp { id: string; name: string; chosen: boolean; suggested: boolean }
/** Medido uma vez por sessão, com o PC assentado e sem jogo aberto. Inclui o próprio launcher. */
export interface ConsoleSample { at: number; memoryMb: number; totalMb: number; processes: number }
export interface ConsoleModeState {
  supported: boolean;
  /** Por que não dá para usar, em português. */
  reason: string | null;
  /** A próxima entrada no Windows abre direto no launcher. */
  armed: boolean;
  always: boolean;
  /** O "sempre" está ligado, mas não rearma: a última entrada não terminou bem. Ligar de novo retoma. */
  paused: boolean;
  /** Esta sessão está sem a área de trabalho agora. */
  desktopless: boolean;
  /** Programas de início que podem continuar abrindo. */
  apps: ConsoleApp[];
  samples: { console: ConsoleSample | null; desktop: ConsoleSample | null };
  /** O que não deu certo nesta sessão. */
  notes: string[];
}
/** `restart` e `signout` só depois de a tela confirmar com a pessoa. */
export type ConsoleModeChange = { kind: 'restart' | 'signout' | 'cancel' | 'desktop' } | { kind: 'always'; on: boolean } | { kind: 'keep'; id: string; on: boolean };
