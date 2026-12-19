// Versão do avatar próprio (nome do arquivo no catálogo): troca a URL a cada importação.
import { useSyncExternalStore } from 'react';

let version: string | null = null;
const listeners = new Set<() => void>();

export function setAvatarVersion(next: string | null) {
  if (next === version) return;
  version = next;
  listeners.forEach(l => l());
}

export function useAvatarVersion() {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
}
