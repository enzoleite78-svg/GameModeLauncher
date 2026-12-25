// ROMs do Google Drive na interface: uma cópia do que o main conhece, em dois ritmos. A lista só muda quando algo muda;
// o andamento (até duas vezes por segundo) fica à parte, para uma barra não redesenhar milhares de caixas.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { PACK_CODES, type DriveJob, type DriveRom, type DriveRomsView } from '../../shared/driveRoms';
import { focusables, focusByKey, focusEl } from './nav';
import { ipcMessage } from './retro';
import { sfx } from './sound';

/** O que o main manda, com a lista sempre presente. */
type DriveView = Omit<DriveRomsView, 'roms'> & { roms: DriveRom[] };
export interface DriveState { view: DriveView | null; /** Por que não há nada para mostrar. */ error: string }
let state: DriveState = { view: null, error: window.api.safeMode ? 'Os jogos do Google Drive ficam desligados no modo seguro.' : '' };
let jobs: DriveJob[] = [];
/** Jogos que vieram compactados. A lista perde essa marca assim que o jogo entra na biblioteca, antes de o pedido terminar. */
const packs = new Set<string>();
const lists = new Set<() => void>(), moves = new Set<() => void>();
const tell = (all: Set<() => void>) => all.forEach(l => l());

function setJobs(next: DriveJob[]) {
  // O pedido que não mudou continua sendo o mesmo objeto: só o cartão dele deixa de redesenhar.
  const old = new Map(jobs.map(j => [j.id, j])), same = next.map(j => { const o = old.get(j.id); return o && JSON.stringify(o) === JSON.stringify(j) ? o : j; });
  if (same.length === jobs.length && same.every((j, i) => j === jobs[i])) return;
  jobs = same;
  tell(moves);
}
let running: Promise<void> | undefined, again = false;
export function refreshDrive(): Promise<void> {
  if (window.api.safeMode) return Promise.resolve();
  if (running) { again = true; return running; }
  // A lista pode ter milhares de jogos: só vem de novo quando mudou.
  running = window.api.driveRoms(state.view?.version).then(view => {
    state = { view: { ...view, roms: view.roms ?? state.view?.roms ?? [] }, error: '' };
    for (const r of view.roms ?? []) if (r.packed) packs.add(r.id);
    setJobs(view.jobs);
  }, err => { state = { ...state, error: ipcMessage(err, 'Não foi possível ler os jogos do Google Drive.') }; }).then(() => {
    tell(lists);
    running = undefined;
    if (again) { again = false; return refreshDrive(); }
  });
  return running;
}
let started = false;
function start() {
  if (started || window.api.safeMode) return;
  started = true;
  window.api.onDriveRoms(() => void refreshDrive());
  window.api.onDriveRomsProgress(setJobs);
  // "Já tenho" e "possível repetido" dependem da biblioteca, que muda sem o Drive saber.
  let wait: ReturnType<typeof setTimeout> | undefined;
  window.api.onRetroChanged(() => { clearTimeout(wait); wait = setTimeout(() => void refreshDrive(), 400); });
  void refreshDrive();
}
const follow = (all: Set<() => void>) => (l: () => void) => { all.add(l); start(); return () => { all.delete(l); }; };
const onLists = follow(lists), onMoves = follow(moves);
export const useDrive = () => useSyncExternalStore(onLists, () => state);
export const useDriveJobs = () => useSyncExternalStore(onMoves, () => jobs);
/** Download em andamento de um jogo. */
export const useDriveJob = (rom: string) => useSyncExternalStore(onMoves, () => jobs.find(j => j.rom === rom && j.phase !== 'done'));
export const driveJobs = () => jobs;
export const onDriveJobs = onMoves;
/** A página de downloads está na tela: o que acontece com eles já está à vista. */
export const watchingDownloads = () => !!document.querySelector('.drive-downloads') && jobs.some(j => j.phase !== 'done');

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
/** Um pedido por vez. O botão continua com o foco enquanto espera. */
export function useDriveAct(toast: Toast) {
  const [busy, setBusy] = useState('');
  const act = async (name: string, work: () => Promise<unknown>, done?: string) => {
    if (busy) return false;
    setBusy(name);
    try {
      const answer = await work();
      if (answer === null) return false;
      if (done) { sfx.accept(); toast(done, 'ok'); }
      return true;
    } catch (err) {
      const text = ipcMessage(err, 'Não foi possível concluir.');
      if (text !== 'Login cancelado.') { sfx.error(); toast(text, 'warn'); }
      return false;
    } finally { setBusy(''); }
  };
  return { busy, act };
}

/** Segundos entre as tentativas de uma capa. Depois da última, só quando a caixa voltar à tela. */
const COVER_WAITS = [5, 15, 30, 60];
/** A capa de um jogo do Drive, só depois de pronta. Sem internet ou com a fila cheia (503), tenta de novo; se não existe (404), para. */
export function useDriveCover(url?: string) {
  const [ready, setReady] = useState('');
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (n: number) => {
      const status = await fetch(url, { signal: stop.signal }).then(r => { void r.body?.cancel(); return r.status; }, () => 503);
      if (stop.signal.aborted) return;
      if (status === 200) setReady(url); else if (status !== 404 && n < COVER_WAITS.length) timer = setTimeout(() => void ask(n + 1), COVER_WAITS[n] * 1000);
    };
    void ask(0);
    return () => { stop.abort(); clearTimeout(timer); };
  }, [url]);
  return url && ready === url ? url : undefined;
}

/** Quando o item focado some da tela, o foco vai para o que ficou no lugar dele. */
export function useFocusKeeper(root: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    let last = '', at = 0;
    const mark = (e: FocusEvent) => {
      const item = e.target as HTMLElement;
      if (!item.dataset.navKey || item.closest('dialog')) return;
      last = item.dataset.navKey; at = focusables(el).indexOf(item);
    };
    const check = new MutationObserver(() => {
      if (!last || document.activeElement !== document.body || document.querySelector('dialog[open]')) return;
      if (focusByKey(last, false)) return;
      const list = focusables(el);
      focusEl(list[Math.min(Math.max(at, 0), list.length - 1)], false);
    });
    el.addEventListener('focusin', mark);
    check.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => { check.disconnect(); el.removeEventListener('focusin', mark); };
  }, []);
}

/** Relógio de um segundo, só enquanto alguém precisa dele. */
export function useTick(on: boolean) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => set(n => n + 1), 1000); return () => clearInterval(t); }, [on]);
}

/** Pronto para instalar e com console certo: é o que aparece junto dos jogos. */
export const toInstall = (r: DriveRom) => r.status === 'new' && !!r.system;
export const percent = (j: DriveJob) => j.total ? Math.min(100, Math.floor(j.received / j.total * 100)) : 0;
export const count = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
export function duration(seconds: number) {
  if (seconds < 60) return 'menos de 1 min';
  const min = Math.round(seconds / 60);
  return min < 60 ? `cerca de ${min} min` : `cerca de ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}
export const SHORT: Record<DriveJob['phase'], string> = { queued: 'Na fila', checking: 'Conferindo', downloading: 'Baixando', waiting: 'Esperando', playing: 'Esperando o jogo', extracting: 'Descompactando', finishing: 'Conferindo',
  paused: 'Em pausa', question: 'Precisa de você', error: 'Parou', done: 'Pronto para jogar' };
/** O andamento em uma palavra, com a porcentagem quando ela diz alguma coisa. */
export const doing = (j: DriveJob) => (j.phase === 'checking' && !downloaded(j) ? 'Preparando' : SHORT[j.phase]) + (j.phase === 'downloading' || j.phase === 'extracting' ? ` ${percent(j)}%` : '');

/** As etapas de uma instalação, na ordem em que acontecem. Só um compactado passa por `unpack`. */
export type DriveStep = 'get' | 'unpack' | 'check' | 'ready';
const downloaded = (j: DriveJob) => j.total > 0 && j.received >= j.total;
/** Etapa de agora, ou aquela em que o pedido parou. Conferir antes de baixar ainda faz parte do download. */
export function stepOf(j: DriveJob, packed: boolean): DriveStep {
  if (j.phase === 'done') return 'ready';
  if (j.phase === 'extracting') return 'unpack';
  if (j.phase === 'finishing' || j.placed || j.code === 'library' || j.code === 'exists') return 'check';
  if (j.phase === 'downloading' || !downloaded(j)) return 'get';
  return packed && j.phase !== 'checking' ? 'unpack' : 'check';
}
export const isPacked = (j: DriveJob) => packs.has(j.rom) || j.phase === 'extracting' || !!j.code && PACK_CODES.includes(j.code);
