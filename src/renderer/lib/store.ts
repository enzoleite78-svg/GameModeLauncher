import { useSyncExternalStore } from 'react';
import type { Progress, UserData } from '../../shared/types';
import { isUserData } from '../../shared/userData';

export type { Progress } from '../../shared/types';
export { PROGRESS_LABEL } from '../../shared/userData';

const KEY = 'user-data-v1';
// O catálogo é aberto uma vez antes de montar as telas.
export let catalogReadOnly = true;
let pending = Promise.resolve();
let data: UserData = { favorites: [], progress: {} };
let warn: (message: string) => void;
const subs = new Set<() => void>();

export async function loadCatalog(onWarning: typeof warn) {
  warn = onWarning;
  const saved = await window.api.getCatalog();
  data = saved.userData;
  catalogReadOnly = saved.readOnly;
  if (saved.readOnly) {
    warn('Catálogo inválido ou inacessível. Alterações não serão salvas.');
  } else {
    try {
      const key = 'home-ken-burns';
      const previous = localStorage.getItem(key);
      if (saved.homeMotion === undefined) {
        saved.homeMotion = previous !== 'off';
        saved.homeMotion = await window.api.saveHomeMotion(saved.homeMotion, true);
      }
      if (previous !== null) localStorage.removeItem(key);
    } catch {
      warn('Não foi possível migrar o movimento do Início. A preferência antiga foi preservada.');
    }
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
  subs.forEach(cb => cb());
  return saved;
}

// Aplicar cada ação ao último estado confirmado, mesmo com cliques rápidos.
function commit(change: (current: UserData) => UserData) {
  const write = pending.then(async () => {
    if (catalogReadOnly) return;
    const next = change(data);
    await window.api.saveUser(next);
    data = next;
    subs.forEach(cb => cb());
    return next;
  }).catch(() => {
    warn('Não foi possível salvar favoritos e progresso.');
    return undefined;
  });
  pending = write.then(() => {});
  return write;
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => subs.delete(cb);
};

export function useUserData() {
  return useSyncExternalStore(subscribe, () => data);
}

export async function toggleFavorite(id: string) {
  const saved = await commit(current => ({ ...current, favorites: current.favorites.includes(id)
    ? current.favorites.filter(f => f !== id) : [...current.favorites, id] }));
  return saved?.favorites.includes(id);
}

export function setProgress(id: string, p: Progress) {
  return commit(current => ({ ...current, progress: { ...current.progress, [id]: p } }));
}
