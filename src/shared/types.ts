export type GameSource = 'steam';

export interface Game {
  /** ID estável: `<fonte>:<id na fonte>` */
  id: string;
  source: GameSource;
  appId: number;
  name: string;
  installed: boolean;
  sizeBytes: number;
  /** minutos */
  playtimeMin: number;
  /** unix timestamp (segundos), 0 = nunca */
  lastPlayed: number;
  installDir?: string;
}

export interface Profile {
  name: string;
  hasAvatar: boolean;
}

export interface LibraryPayload {
  games: Game[];
  profile: Profile | null;
  steamFound: boolean;
  /** jogo que a Steam informa estar rodando agora (0 = nenhum) */
  runningAppId: number;
  error?: string;
}

export type GamePhase = 'launching' | 'running' | 'stopped';

export interface GameState {
  appId: number;
  phase: GamePhase;
}

export interface LauncherApi {
  getLibrary(): Promise<LibraryPayload>;
  refreshLibrary(): Promise<LibraryPayload>;
  launch(appId: number): Promise<void>;
  openInSteam(appId: number): Promise<void>;
  quit(): Promise<void>;
  toggleFullscreen(): Promise<void>;
  onGameState(cb: (s: GameState) => void): () => void;
  onLibraryUpdated(cb: (p: LibraryPayload) => void): () => void;
}
