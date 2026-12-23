// Saída de som do Windows (v1.8): mostra a atual e, ao abrir, as outras ligadas neste PC.
import { useCallback, useEffect, useState } from 'react';
import type { AudioChoice } from '../../shared/quickPanel';
import { focusByKey } from '../lib/nav';
import { sfx } from '../lib/sound';
import { ipcMessage } from '../lib/retro';
import { nav } from './Modal';
import './audioOutputs.css';

/** "Fones de ouvido (2- A50 Game)" → nome do aparelho e o tipo embaixo. */
function split(name: string): [string, string] {
  const m = /^(.+?) \((.+)\)$/.exec(name);
  if (!m) return [name, ''];
  const device = m[2].replace(/^\d+- /, '');
  // Em monitores e TVs o nome útil vem antes do nome da placa.
  return /^(NVIDIA|AMD|Intel|Realtek)|High Definition Audio/i.test(device) ? [m[1], device] : [device, m[1]];
}

export function AudioOutputs({ scope, open: always = false }: { scope: string; open?: boolean }) {
  const [list, setList] = useState<AudioChoice[]>();
  const [open, setOpen] = useState(always);
  const [error, setError] = useState('');
  const load = useCallback(() => { void window.api.audioOutputs().then(setList).catch(() => setList([])); }, []);
  // Fone ligado ou TV desligada com o painel aberto.
  useEffect(() => { load(); const timer = setInterval(load, 4000); return () => clearInterval(timer); }, [load]);
  const current = list?.find(o => o.active);
  async function choose(id: string) {
    setError('');
    try {
      setList(await window.api.chooseAudio(id));
      sfx.accept();
      if (!always) { setOpen(false); focusByKey(`${scope}-audio`, false); }
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível trocar a saída de som.')); load(); }
  }
  return <div className="audio-outputs">
    {!always && <button className="audio-current" {...nav(`${scope}-audio`)} aria-expanded={open} disabled={!list?.length} onClick={() => setOpen(!open)}>
      <span>Saída de som<b>{current ? split(current.name)[0] : list ? 'Nenhuma saída ligada' : 'Consultando…'}</b></span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} /></svg></button>}
    {open && list?.map((o, i) => { const [name, kind] = split(o.name); return <button key={o.id} className="audio-choice" {...nav(`${scope}-audio-${i}`)} aria-pressed={o.active} onClick={() => void choose(o.id)}>
      <span>{name}{kind && <small>{kind}</small>}</span>{o.active && <b>Em uso</b>}</button>; })}
    {always && list?.length === 0 && <p>Nenhuma saída de som ligada.</p>}
    {error && <p className="quick-error" role="alert">{error}</p>}
  </div>;
}
