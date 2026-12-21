export type UpdatePhase = 'unavailable' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'release' | 'error';
export type UpdateAction = 'release' | 'install' | 'rollback';
export interface UpdateState {
  phase: UpdatePhase;
  version?: string;
  previous?: string;
}
