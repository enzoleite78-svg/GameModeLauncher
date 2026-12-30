// Estado do modo Retrô na interface (v0.5).
// Fonte da verdade = catálogo no processo principal. Aqui só guardamos a última cópia recebida
// (de uma resposta de IPC ou do evento `retro:changed`, enviado pelo main após qualquer mudança/scan).
import { useEffect, useState } from 'react';
import type { RetroState } from '../../shared/types';

let current: RetroState | null = null;
const listeners = new Set<(s: RetroState) => void>();

export function setRetroState(s: RetroState | null) {
  if (!s) return;
  current = s;
  for (const l of listeners) l(s);
}

/** A última cópia recebida, fora do React. */
export const retroNow = () => current;

let loading: Promise<void> | null = null;
let invalidated = false;
/** Pede o estado ao main (agrupa pedidos simultâneos). */
export function refreshRetro() {
  loading ??= window.api.retroState().then(setRetroState).catch(() => {}).finally(() => {
    loading = null;
    if (invalidated && listeners.size) {
      invalidated = false;
      void refreshRetro();
    }
  });
  return loading;
}

let unsubscribe: (() => void) | undefined;
/** Hook: estado retrô atual (null até a primeira resposta). */
export function useRetro() {
  const [state, setState] = useState(current);
  useEffect(() => {
    listeners.add(setState);
    if (!unsubscribe) {
      // Nenhuma transferência de catálogo em segundo plano fora das telas que o usam.
      unsubscribe = window.api.onRetroChanged(() => {
        if (loading) invalidated = true;
        else void refreshRetro();
      });
      invalidated = !!loading;
      void refreshRetro();
    }
    if (current) setState(current);
    return () => {
      listeners.delete(setState);
      if (listeners.size) return;
      unsubscribe?.();
      unsubscribe = undefined;
      invalidated = false;
    };
  }, []);
  return state;
}

/** Mensagem de erro do IPC sem o prefixo técnico do Electron. */
export function ipcMessage(err: unknown, fallback: string) {
  const m = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
  return m || fallback;
}

export const STATE_LABEL = { none: 'Não configurado', partial: 'Configurado', missing: 'Caminho não encontrado', ready: 'Pronto para jogar' } as const;
