// O que falta instalar nos jogos do Wii U em pasta. Um mapa só, recarregado quando o main avisa.
import { useSyncExternalStore } from 'react';
import type { WiiUStates } from '../../shared/wiiu';

let states: WiiUStates = {};
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined, started = false;
const load = () => void window.api.wiiuStates().then(next => {
  if (JSON.stringify(next) === JSON.stringify(states)) return;
  states = next;
  listeners.forEach(l => l());
}).catch(() => {});
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) { started = true; window.api.onWiiU(() => { clearTimeout(timer); timer = setTimeout(load, 120); }); load(); }
  return () => { listeners.delete(listener); };
}
export const useWiiU = () => useSyncExternalStore(subscribe, () => states);
