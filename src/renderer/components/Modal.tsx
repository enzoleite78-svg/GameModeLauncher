import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { hoverFocus } from './ui';

export const nav = (key: string) => ({ 'data-nav': '', 'data-nav-key': key, onMouseEnter: hoverFocus });

export function Modal({ children, close, initial, className = 'folder-dialog' }: { children: ReactNode; close: () => void; initial: string; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => { focusByKey(initial, false); }, [initial]);
  // Registrado uma vez: refazer a cada desenho passaria este diálogo à frente de outro aberto por cima dele.
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => onAction(action => {
    if (action === 'back') latest.current();
    return ['back', 'lb', 'rb', 'select', 'y', 'x', 'start'].includes(action);
  }), []);
  return <dialog ref={ref} data-nav-layer className={className} aria-labelledby="folder-title"
    onCancel={e => { e.preventDefault(); close(); }}>{children}</dialog>;
}

export { Keyboard as TextPad } from './Keyboard';
