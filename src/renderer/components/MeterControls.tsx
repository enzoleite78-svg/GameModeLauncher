import { useEffect, useRef, useState } from 'react';
import { fpsText, type FpsAccessReply } from '../../shared/fps';
import { meterCorners, meterItems, meterLevels, meterSizes, meterText, shownItems, type MeterItem, type MeterLevel, type MeterSettings } from '../../shared/meter';
import type { Settings } from '../../shared/settings';
import { focusByKey } from '../lib/nav';

const next = <T extends string>(list: Record<T, string>, now: T) => { const all = Object.keys(list) as T[]; return all[(all.indexOf(now) + 1) % all.length]; };
const names = (items: readonly MeterItem[]) => items.map(id => meterItems[id][0]).join(', ');

/** Aba Desempenho do acesso rápido, no launcher e por cima do jogo. */
export function MeterControls({ settings, onSettings }: { settings: Settings; onSettings(s: Settings): void }) {
  const [access, setAccess] = useState<FpsAccessReply>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false), alive = useRef(true), refocus = useRef(false);
  // O botão apertado some quando a permissão muda: o controle não pode ficar sem foco.
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const now = document.activeElement as HTMLElement | null;
    if (!now || !now.dataset.navKey) focusByKey('meter-fps-disable', false) || focusByKey('meter-fps-enable', false) || focusByKey('meter-size', false);
  }, [waiting]);
  useEffect(() => {
    alive.current = true;
    if (!window.api.safeMode) void window.api.quick({ fps: 'state' }).then(r => { if (alive.current) setAccess(r.fpsAccess); }).catch(() => {});
    return () => { alive.current = false; };
  }, []);
  async function save(patch: Partial<MeterSettings>) {
    if (busy.current) return;
    busy.current = true; setError('');
    try { const reply = await window.api.quick({ meter: patch }); if (alive.current) { if (reply.settings) onSettings(reply.settings); setError(reply.error ?? ''); } }
    catch { if (alive.current) setError('Não foi possível salvar o medidor.'); }
    finally { busy.current = false; }
  }
  async function ask(what: 'enable' | 'disable') {
    if (busy.current) return;
    busy.current = true; setWaiting(true); setError('');
    try { const reply = await window.api.quick({ fps: what }); if (alive.current) { setAccess(reply.fpsAccess); setError(reply.error ?? ''); } }
    catch { if (alive.current) setError('Não foi possível pedir a permissão.'); }
    finally { busy.current = false; if (alive.current) { setWaiting(false); refocus.current = true; } }
  }
  if (window.api.safeMode) return <p>O medidor não abre no modo seguro.</p>;
  const level = settings.meterLevel, items = shownItems(settings), state = access?.state;
  const line = (key: string, name: string, value: string, act: () => void) =>
    <button className="system-row" data-nav data-nav-key={'meter-' + key} onClick={act}><span>{name}</span><b>{value}</b></button>;
  return <div className="meter-controls">
    <div className="quick-buttons">{(Object.keys(meterLevels) as MeterLevel[]).map(id =>
      <button key={id} data-nav data-nav-key={'meter-level-' + id} aria-pressed={level === id} onClick={() => void save({ meterLevel: id })}>
        {meterLevels[id]}{level === id && <small>Escolhido</small>}</button>)}</div>
    {level !== 'off' && (level !== 'custom' || !items.length) && <p>{items.length ? names(items) + '.' : 'Escolha pelo menos um item.'}</p>}
    {level === 'custom' && (Object.keys(meterItems) as MeterItem[]).map(id => {
      const on = settings.meterItems.includes(id);
      return <button key={id} className="system-row" role="switch" aria-checked={on} data-nav data-nav-key={'meter-item-' + id}
        onClick={() => void save({ meterItems: on ? settings.meterItems.filter(x => x !== id) : [...settings.meterItems, id] })}>
        <span>{meterItems[id][0]}</span><b>{on ? 'Ligado' : 'Desligado'}</b></button>;
    })}
    {line('corner', 'Canto da tela', meterCorners[settings.meterCorner], () => void save({ meterCorner: next(meterCorners, settings.meterCorner) }))}
    {line('size', 'Tamanho da letra', meterSizes[settings.meterSize], () => void save({ meterSize: next(meterSizes, settings.meterSize) }))}
    <p>{meterText.remembered} {meterText.exclusive}</p>
    <h3>FPS</h3>
    {!access ? <p>Conferindo a permissão…</p> : <>
      {state === 'unavailable' && <p>O Windows não deixou conferir a permissão nesta conta. Os outros itens funcionam.</p>}
      {state === 'off' && <><p>{fpsText.ask} {fpsText.scope}</p>
        <button className="system-row" data-main data-nav data-nav-key="meter-fps-enable" aria-disabled={waiting} onClick={() => void ask('enable')}><span>Ativar FPS</span></button></>}
      {state === 'relogin' && <p>Permissão dada. {fpsText.relogin}</p>}
      {state === 'leaving' && <p>Permissão removida. {fpsText.relogin}</p>}
      {state === 'ready' && <p>Permissão ativa.{access.ours && ' ' + fpsText.scope}</p>}
      {access.refused && <p role="status">Você não autorizou. Nada mudou.</p>}
      {access.ours && <button className="system-row" data-nav data-nav-key="meter-fps-disable" aria-disabled={waiting} onClick={() => void ask('disable')}><span>Remover permissão</span></button>}
    </>}
    {waiting && <p role="status">Responda ao aviso do Windows…</p>}
    {error && <p className="quick-error" role="alert">{error}</p>}
  </div>;
}
