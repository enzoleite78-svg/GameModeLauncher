import { useLayoutEffect, useRef, type ReactNode } from 'react';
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

export { Keyboard as TextPad } from './Keyboard';
