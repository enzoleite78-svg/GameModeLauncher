import type { UserData } from './types';

export const PROGRESS_LABEL = {
  none: 'Não iniciado',
  playing: 'Jogando',
  paused: 'Pausado',
  beaten: 'Zerado',
  completed: '100%',
  abandoned: 'Abandonado',
};

function validId(id: unknown) {
  return typeof id === 'string' && /^steam:[1-9]\d*$/.test(id);
}

export function isUserData(value: unknown): value is UserData {
  const data = value as Partial<UserData> | null;
  return Array.isArray(data?.favorites) && data.favorites.every(validId) &&
    !!data.progress && typeof data.progress === 'object' && !Array.isArray(data.progress) &&
    Object.entries(data.progress).every(([id, p]) => validId(id) && typeof p === 'string' && Object.hasOwn(PROGRESS_LABEL, p));
}
