// Selos da nuvem nas capas (v1.7). Um mapa só, recarregado quando o main avisa.
import { useSyncExternalStore } from 'react';
import type { CloudBadge } from '../../shared/cloud';

let badges: Record<string, CloudBadge> = {};
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined, started = false;
function load() {
  void window.api.cloudBadges().then(next => {
    if (JSON.stringify(next) === JSON.stringify(badges)) return;
    badges = next;
    listeners.forEach(l => l());
  }).catch(() => {});
}
/** Junta avisos seguidos num pedido só. */
export function refreshBadges() { clearTimeout(timer); timer = setTimeout(load, 250); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) { started = true; window.api.onCloudChanged(refreshBadges); load(); }
  return () => { listeners.delete(listener); };
}
export const useCloudBadge = (id: string) => useSyncExternalStore(subscribe, () => badges[id]);
export const badgeText: Record<CloudBadge, string> = { steam: 'Nuvem da Steam', synced: 'Na nuvem', alert: 'A nuvem precisa de você', off: 'Nuvem desligada', waiting: 'Ainda não foi para a nuvem' };
