import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { hoverFocus } from './ui';

export const nav = (key: string) => ({ 'data-nav': '', 'data-nav-key': key, onMouseEnter: hoverFocus });

export function Modal({ children, close, initial }: { children: ReactNode; close: () => void; initial: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => { focusByKey(initial, false); }, [initial]);
  useLayoutEffect(() => onAction(action => {
    if (action === 'back') close();
    return ['back', 'lb', 'rb', 'select', 'y', 'x', 'start'].includes(action);
  }), [close]);
  return <dialog ref={ref} data-nav-layer className="folder-dialog" aria-labelledby="folder-title"
    onCancel={e => { e.preventDefault(); close(); }}>{children}</dialog>;
}

export function TextPad({ value, change, cancel, pad = 'name', masked = false }: {
  value: string; change: (value: string) => void; cancel: () => void; pad?: 'name' | 'hex' | 'note' | 'url' | 'args' | 'secret'; masked?: boolean;
}) {
  const [upper, setUpper] = useState(pad !== 'url' && pad !== 'args' && pad !== 'secret');
  const extra = pad === 'secret' ? '!@#$%^&*()+=[]{};:\"\'\\|,<>/?~`' : pad === 'args' ? '{}"-=:/\\.,' : pad === 'url' ? ':/?#&=%+@!~$,;()*' : pad === 'note' ? ',:;!?/()@#%+&' : '';
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÁÀÂÃÉÊÍÓÔÕÚÜÇ';
  return <>
      <p className="pad-display" ref={el => { if (el) el.scrollTop = el.scrollHeight; }}>{pad === 'hex' ? '#' : ''}{(masked ? '•'.repeat(value.length) : value) || (pad === 'name' ? 'Digite o nome' : 'Digite o texto')}</p>
      <div className="folder-keys">
        {[...(pad === 'hex' ? '0123456789ABCDEF' : (upper ? letters : letters.toLowerCase()) + '0123456789-_.' + extra)].map((c, i) =>
          <button key={i} {...nav('key-' + i)} onClick={() => change(value + c)}>{c}</button>)}
      </div>
      <footer>
        {pad !== 'hex' && <><button {...nav('shift')} onClick={() => setUpper(!upper)}>Aa</button>
          {pad !== 'url' && <button {...nav('space')} onClick={() => change(value + ' ')}>Espaço</button>}</>}
        <button {...nav('erase')} onClick={() => change([...value].slice(0, -1).join(''))}>Apagar</button>
        <button {...nav('clear')} onClick={() => change('')}>Limpar</button>
        <button {...nav('done')} className="folder-primary" onClick={cancel}>Pronto</button>
      </footer>
  </>;
}
