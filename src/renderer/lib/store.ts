// Dados pessoais do usuário (favoritos e progresso). Por enquanto em
// localStorage; depois migram para o banco local do processo principal.
import { useSyncExternalStore } from 'react';

export type Progress = 'none' | 'playing' | 'paused' | 'beaten' | 'completed' | 'abandoned';

export const PROGRESS_LABEL: Record<Progress, string> = {
  none: 'Não iniciado',
  playing: 'Jogando',
  paused: 'Pausado',
  beaten: 'Zerado',
  completed: '100%',
  abandoned: 'Abandonado',
};

interface UserData {
  favorites: string[];
  progress: Record<string, Progress>;
}

const KEY = 'user-data-v1';
let data: UserData = load();
const subs = new Set<() => void>();

function load(): UserData {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { favorites: raw.favorites ?? [], progress: raw.progress ?? {} };
  } catch {
    return { favorites: [], progress: {} };
  }
}

function commit(next: UserData) {
  data = next;
  localStorage.setItem(KEY, JSON.stringify(data));
  subs.forEach((s) => s());
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => subs.delete(cb);
};

export function useUserData() {
  return useSyncExternalStore(subscribe, () => data);
}

export function toggleFavorite(id: string) {
  const has = data.favorites.includes(id);
  commit({ ...data, favorites: has ? data.favorites.filter((f) => f !== id) : [...data.favorites, id] });
  return !has;
}

export function setProgress(id: string, p: Progress) {
  commit({ ...data, progress: { ...data.progress, [id]: p } });
}
