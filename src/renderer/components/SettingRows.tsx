import { useState } from 'react';
import type { Settings } from '../../shared/settings';
import { updateSettings, useSettings } from '../lib/settings';
import { catalogReadOnly } from '../lib/store';
import { hoverFocus } from './ui';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

function useSave(toast: Toast) {
  const [busy, setBusy] = useState(false);
  return async (patch: Partial<Settings>) => {
    if (busy) return;
    setBusy(true);
    try { await updateSettings(patch); }
    catch { toast('Não foi possível salvar a preferência.', 'warn'); }
    finally { setBusy(false); }
  };
}

const text = (label: string, hint?: string) => hint ? <div className="row-text">{label}<small>{hint}</small></div> : label;

/** Interruptor de uma preferência booleana (só muda após a gravação). `words` escreve o estado ao lado: [ligada, desligada]. */
export function Toggle({ k, label, hint, words, toast }: { k: BoolKey; label: string; hint?: string; words?: [string, string]; toast: Toast }) {
  const value = useSettings()[k];
  const save = useSave(toast);
  return <button data-nav disabled={catalogReadOnly} data-nav-key={'set-' + k} className="setup-line" role="switch" aria-checked={value}
    onMouseEnter={hoverFocus} onClick={() => save({ [k]: !value })}>{text(label, hint)} {words && <span className="switch-word" aria-hidden="true">{words[value ? 0 : 1]}</span>}<i /></button>;
}

/** Opção de lista: Selecionar avança para a próxima. */
export function Cycle<K extends keyof Settings>({ k, label, hint, values, names, toast }: {
  k: K; label: string; hint?: string; values: readonly Settings[K][]; names: Record<string, string>; toast: Toast;
}) {
  const value = useSettings()[k];
  const save = useSave(toast);
  const next = values[(values.indexOf(value) + 1) % values.length];
  return <button data-nav disabled={catalogReadOnly} data-nav-key={'set-' + k} className="setup-line cycle"
    onMouseEnter={hoverFocus} onClick={() => save({ [k]: next } as Partial<Settings>)}>
    {text(label, hint)} <span>‹ {names[String(value)] ?? String(value)} ›</span>
  </button>;
}
