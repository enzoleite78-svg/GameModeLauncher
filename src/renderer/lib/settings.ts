// Preferências da v0.4 na interface: só mudam depois que o catálogo confirma a gravação.
import { useSyncExternalStore } from 'react';
import { defaultSettings, type Settings } from '../../shared/settings';

let current: Settings = defaultSettings;
const listeners = new Set<(s: Settings) => void>();

export function getSettings() {
  return current;
}

export function initSettings(s: Settings) {
  current = s;
  listeners.forEach(l => l(s));
}

export function onSettings(cb: (s: Settings) => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function useSettings() {
  return useSyncExternalStore(cb => onSettings(cb), () => current);
}

let pending: Promise<unknown> = Promise.resolve();

/** Grava em fila; rejeita se o catálogo não confirmar (a interface fica como estava). */
export function updateSettings(patch: Partial<Settings>, migrate = false) {
  const run = pending.then(async () => {
    const saved = await window.api.saveSettings(patch, migrate);
    initSettings(saved);
    return saved;
  });
  pending = run.catch(() => {});
  return run;
}
