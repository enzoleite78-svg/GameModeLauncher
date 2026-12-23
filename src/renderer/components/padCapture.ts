// "Aperte o botão que ele deve imitar": usado nas configurações dos botões extras e no Menu HOME.
import { useEffect, useRef, useState } from 'react';
import type { PadTarget } from '../../shared/gameplay';
import { onAction } from '../lib/input';

export const targetText: Record<PadTarget, string> = { '': 'Sem função', '?': 'Feito no programa do controle', A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', L3: 'Apertar o analógico esquerdo', R3: 'Apertar o analógico direito',
  Back: 'Selecionar', Start: 'Iniciar', Up: 'Direcional para cima', Down: 'Direcional para baixo', Left: 'Direcional para a esquerda', Right: 'Direcional para a direita' };
const byIndex: PadTarget[] = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];

/** Espera soltar tudo e pega o próximo botão. Nenhum aperto chega à navegação enquanto isso, nem o B. Devolve os segundos que faltam. */
export function useNextButton(done: (t: PadTarget | null) => void) {
  const [left, setLeft] = useState(8);
  const finish = useRef(done);
  finish.current = done;
  useEffect(() => {
    let ready = false, hit: PadTarget | null = null, frame = 0;
    const start = performance.now(), off = onAction(() => true);
    const read = () => {
      const held = [...navigator.getGamepads()].flatMap(p => p ? p.buttons.flatMap((b, i) => i < byIndex.length && (b.pressed || b.value > .5) ? [i] : []) : []);
      if (!ready) ready = !held.length;
      else if (hit === null && held.length) hit = byIndex[held[0]];
      else if (hit !== null && !held.length) { finish.current(hit); return; }
      const wait = 8 - (performance.now() - start) / 1000;
      setLeft(Math.max(0, Math.ceil(wait)));
      if (wait <= 0 && hit === null) { finish.current(null); return; }
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => { cancelAnimationFrame(frame); off(); };
  }, []);
  return left;
}
