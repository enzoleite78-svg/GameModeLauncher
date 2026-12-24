// Saves na nuvem na página de cada console (v1.8). O launcher procura as pastas; a que faltar a pessoa mostra.
import { useCallback, useEffect, useState } from 'react';
import type { CloudPlan, CloudSlot } from '../../shared/cloud';
import { catalogReadOnly } from '../lib/store';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { focusByKey } from '../lib/nav';
import { ChooseModal, SwapModal } from './CloudSaves';
import { nav } from './Modal';

export function SystemCloud({ ids, open, toast }: { ids: string[]; open: () => void; toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void }) {
  const [plan, setPlan] = useState<CloudPlan | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [swap, setSwap] = useState<CloudPlan['done'][number] | null>(null), [conflict, setConflict] = useState<CloudSlot | null>(null);
  const back = () => { const k = swap?.key ?? conflict?.key; setSwap(null); setConflict(null); load(); requestAnimationFrame(() => focusByKey('rs-swap-' + k, false)); };
  const key = ids.join();
  const load = useCallback(() => { window.api.cloudPlan(key.split(',')).then(p => { setPlan(p); setError(''); }, err => setError(ipcMessage(err, 'Não foi possível ler a nuvem agora.'))); }, [key]);
  // Passar rápido pela lista de consoles não consulta a nuvem para cada um.
  useEffect(() => { const t = setTimeout(load, 350), off = window.api.onCloudChanged(load); return () => { clearTimeout(t); off(); }; }, [load]);
  const choose = async (emulator: string, slug: string) => {
    if (busy) return;
    setBusy(true);
    try { if (await window.api.cloudPlace(emulator, slug)) { sfx.accept(); load(); } }
    catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível usar essa pasta.'), 'warn'); }
    finally { setBusy(false); }
  };
  const name = (e: string, label: string) => ids.length > 1 ? `${e} · ${label}` : label;
  const ready = plan?.places.filter(p => !p.problem) ?? [];
  return <section aria-label="Saves na nuvem">
    <h3>Saves na nuvem</h3>
    {!plan ? <p className="rs-note" role={error ? 'alert' : 'status'}>{error || 'Procurando as pastas de saves…'}</p> : <>
      {plan.done.map((d, i) => <div key={d.key + i} className="rs-row rs-cloud"><i className="ok" aria-hidden="true">✓</i><span className="rs-plain">{name(d.emulator, d.label)} <small>· {d.by === 'sync-app' ? 'O GameModeSync já cuida' : 'Na nuvem'}</small><small className="rs-path">{d.by === 'sync-app' ? 'Pasta no GameModeSync' : 'Pasta na nuvem'}: <b>{d.name || 'ainda sem nome'}</b></small></span>
        {(d.by === 'sync-app' || plan.account.state === 'connected') && <button {...nav('rs-swap-' + d.key)} onClick={() => setSwap(d)}>Trocar</button>}</div>)}
      {plan.places.map(p => <div key={p.key} className="rs-row rs-cloud"><i className={p.problem ? 'alert' : 'wait'} aria-hidden="true">{p.problem ? '!' : '•'}</i>
        <span className="rs-plain">{name(p.emulator, p.label)} <small>· {p.problem ?? 'Pasta encontrada, ainda fora da nuvem'}</small><small className="rs-path">{p.path}</small></span></div>)}
      {plan.missing.map(m => <div key={m.id + m.slug} className="rs-row rs-cloud"><i className="alert" aria-hidden="true">!</i>
        <span className="rs-plain">{name(m.emulator, m.label)} <small>· Não achei a pasta. Mostre onde ela fica.</small></span>
        <button {...nav(`rs-place-${m.id}-${m.slug}`)} disabled={busy || catalogReadOnly} onClick={() => void choose(m.id, m.slug)}>Escolher pasta</button></div>)}
      {plan.notes.map((n, i) => <p key={i} className="rs-note">{n.text}</p>)}
      {!!ready.length && <div className="rs-actions"><button {...nav('rs-system-cloud')} disabled={busy} onClick={open}>Escolher pasta na nuvem</button></div>}
    </>}
    {swap && <SwapModal slot={swap} owner={swap.by} toast={toast} close={back} choose={r => { setConflict({ ...swap, ...r, owner: 'launcher', busy: false, at: 0 }); setSwap(null); }} />}
    {conflict && <ChooseModal slot={conflict} toast={toast} close={back} />}
  </section>;
}
