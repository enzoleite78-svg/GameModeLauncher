import { useSyncExternalStore } from 'react';
import type { Progress, UserData } from '../../shared/types';
import { isUserData } from '../../shared/userData';

export type { Progress } from '../../shared/types';
export { PROGRESS_LABEL } from '../../shared/userData';

const KEY = 'user-data-v1';
let data: UserData = { favorites: [], progress: {} };
let warn: (message: string) => void;
const subs = new Set<() => void>();

export async function loadCatalog(onWarning: typeof warn) {
  warn = onWarning;
  const saved = await window.api.getCatalog();
  data = saved.userData;
  if (saved.readOnly) {
    warn('Catálogo inválido ou inacessível. Alterações não serão salvas.');
  } else {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw !== null && !saved.migrated) {
        const legacy = JSON.parse(raw);
        if (!isUserData(legacy)) throw new Error('Formato inválido');
        await window.api.saveUser(legacy, true);
        data = (await window.api.getCatalog()).userData;
        localStorage.removeItem(KEY);
      }
    } catch {
      warn('Falha ao migrar favoritos e progresso. Dados antigos preservados.');
    }
  }
  return saved.library;
}

function commit(next: UserData) {
  data = next;
  void window.api.saveUser(next).catch(() => warn('Não foi possível salvar favoritos e progresso.'));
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
