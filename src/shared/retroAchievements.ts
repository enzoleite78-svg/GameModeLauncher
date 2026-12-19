import type { Achievement } from './types';

// A interface recebe só estados de consulta, progresso e URLs do protocolo local.
export type RaResult =
  | { status: 'ok'; items: Achievement[]; hardcore?: number; stale?: boolean }
  | { status: 'no-key' | 'disc' | 'unsupported' | 'no-match' | 'missing' | 'empty' | 'error' };
