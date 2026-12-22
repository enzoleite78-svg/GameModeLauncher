import { useEffect, useState } from 'react';
import type { DiscordState } from '../../shared/types';

const closed: DiscordState = { phase: 'closed', focused: false, typing: false, call: false, background: false, title: '' };

/** Estado da aba Discord (v1.2), atualizado pelo processo principal. */
export function useDiscordState() {
  const [state, setState] = useState(closed);
  useEffect(() => {
    let alive = true;
    void window.api.discordState().then(s => { if (alive) setState(s); }).catch(() => {});
    const off = window.api.onDiscordState(setState);
    return () => { alive = false; off(); };
  }, []);
  return state;
}
