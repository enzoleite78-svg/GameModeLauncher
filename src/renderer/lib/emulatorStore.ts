// Downloads de emuladores na interface: a cópia do andamento que o processo principal manda, igual à do Google Drive.
import { useSyncExternalStore } from 'react';
import type { StoreJob, StoreView } from '../../shared/emulatorStore';
import { size } from '../components/CloudSaves';

let jobs: StoreJob[] = [], started = false;
const all = new Set<() => void>();
function set(next: StoreJob[]) { jobs = next; all.forEach(l => l()); }
/** Também devolve a lista de "Baixar emulador". */
export async function readStore(): Promise<StoreView> { const view = await window.api.emulatorStore(); set(view.jobs); return view; }
export function onStoreJobs(l: () => void) {
  all.add(l);
  if (!started && !window.api.safeMode) {
    started = true;
    window.api.onEmulatorStore(set);
    void readStore().catch(() => {});
  }
  return () => { all.delete(l); };
}
export const storeJobs = () => jobs;
export const useStoreJobs = () => useSyncExternalStore(onStoreJobs, storeJobs);
export const storeLive = (j: StoreJob) => j.phase !== 'done' && j.phase !== 'error';
/** O download de um emulador que ainda está andando. */
export const storeJobOf = (preset: string) => jobs.find(j => j.preset === preset && storeLive(j));

const percent = (j: StoreJob) => j.total ? Math.min(100, Math.floor(j.received / j.total * 100)) : 0;
export const storeMeasured = (j: StoreJob) => j.phase === 'downloading' || j.phase === 'extracting';
/** O andamento em poucas palavras. */
export function storeDoing(j: StoreJob) {
  switch (j.phase) {
    case 'queued': return 'Na fila';
    case 'checking': return 'Falando com o site oficial';
    case 'downloading': return `Baixando ${percent(j)}%`;
    case 'waiting': return 'Esperando para tentar de novo';
    case 'playing': return 'Esperando você fechar o jogo';
    case 'extracting': return `Descompactando ${percent(j)}%`;
    case 'finishing': return 'Quase pronto';
    case 'done': return 'Pronto para usar';
    default: return 'Parou';
  }
}
export const storeAmount = (j: StoreJob) => j.phase !== 'downloading' ? '' : `${size(j.received)} de ${size(j.total)}${j.speed ? ` · ${size(j.speed)}/s` : ''}`;
