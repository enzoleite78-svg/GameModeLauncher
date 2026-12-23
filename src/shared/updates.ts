export type UpdatePhase = 'unavailable' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'error';
export type UpdateAction = 'install' | 'rollback' | 'check';
export interface UpdateState {
  phase: UpdatePhase;
  version?: string;
  previous?: string;
}
