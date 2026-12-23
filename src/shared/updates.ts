export type UpdatePhase = 'unavailable' | 'idle' | 'checking' | 'current' | 'available' | 'error';
export type UpdateAction = 'hub' | 'rollback' | 'check';
export interface UpdateState {
  phase: UpdatePhase;
  version?: string;
  previous?: string;
}
