import type { Organization } from './organization';
import type { Collections } from './collections';
import type { HomeSection } from './preferences';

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
  originalName?: string;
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
  hasHistory?: boolean;
  /** jogo que a Steam informa estar rodando agora (0 = nenhum) */
  runningAppId: number;
  error?: string;
}

export type GamePhase = 'launching' | 'running' | 'stopped';

export interface GameState {
  appId: number;
  phase: GamePhase;
  hoursUpdated?: boolean;
}

export type Progress = keyof typeof import('./userData').PROGRESS_LABEL;

export interface UserData {
  favorites: string[];
  progress: Record<string, Progress>;
}

export type SavedLibrary = Pick<LibraryPayload, 'games' | 'profile'>;

export type Avatar = 'steam' | 'planet' | 'bolt';

export interface CatalogSnapshot {
  organization: Organization;
  collections: Collections;
  homeSections: HomeSection[];
  onboardingDone: boolean;
  avatar: Avatar;
  library: SavedLibrary | null;
  userData: UserData;
  migrated: boolean;
  readOnly: boolean;
}

export interface Achievement {
  name: string;
  description: string;
  unlocked: boolean;
  icon: string | null;
}

export type AchievementResult =
  | { status: 'ok'; items: Achievement[]; stale?: boolean }
  | { status: 'no-key' | 'no-player' | 'private' | 'error' | 'empty' };

export interface LauncherApi {
  saveOrganization(data: Organization): Promise<void>;
  saveCollections(data: Collections): Promise<void>;
  achievements(appId: number, refresh?: boolean): Promise<AchievementResult>;
  trailer(appId: number): Promise<string | null>;
  getCatalog(): Promise<CatalogSnapshot>;
  saveUser(data: UserData, migrate?: boolean): Promise<void>;
  refreshLibrary(): Promise<LibraryPayload>;
  launch(appId: number): Promise<void>;
  openInSteam(appId: number): Promise<void>;
  quit(): Promise<void>;
  isFullscreen(): Promise<boolean>;
  toggleFullscreen(persist?: boolean): Promise<boolean>;
  saveSections(sections: HomeSection[]): Promise<void>;
  imageCacheSize(): Promise<number>;
  clearImageCache(): Promise<number>;
  completeOnboarding(avatar: Avatar): Promise<void>;
  steamKeySuffix(): Promise<string | null>;
  saveSteamKey(key: string): Promise<string>;
  onGameState(cb: (s: GameState) => void): () => void;
  onLibraryUpdated(cb: (p: LibraryPayload) => void): () => void;
}
