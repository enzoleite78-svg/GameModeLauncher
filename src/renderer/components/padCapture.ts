// "Aperte o botão que ele deve imitar": usado nas configurações dos botões extras e no Menu HOME.
import { useEffect, useRef, useState } from 'react';
import type { PadTarget } from '../../shared/gameplay';
import { frontOpen, onAction, padHere, windowHere } from '../lib/input';

export const targetText: Record<PadTarget, string> = { '': 'Sem função', '?': 'Feito no programa do controle', A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', L3: 'Apertar o analógico esquerdo', R3: 'Apertar o analógico direito',
  Back: 'Selecionar', Start: 'Iniciar', Up: 'Direcional para cima', Down: 'Direcional para baixo', Left: 'Direcional para a esquerda', Right: 'Direcional para a direita' };
const byIndex: PadTarget[] = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];

/** Espera soltar tudo e pega o próximo botão. Com um aviso na frente ou sem o foco, a espera para e recomeça depois de soltar. No modo mouse o controle não é lido, mas o tempo corre: ela desiste em vez de ficar presa. Nenhum aperto chega à navegação enquanto isso, nem o B. Devolve os segundos que faltam. */
export function useNextButton(done: (t: PadTarget | null, pad?: Gamepad) => void) {
  const [left, setLeft] = useState(8);
  const finish = useRef(done);
  finish.current = done;
  useEffect(() => {
    let ready = false, hit: PadTarget | null = null, from: Gamepad | undefined, frame = 0;
    let start = performance.now(), last = start;
    const off = onAction(() => true);
    const read = () => {
      const now = performance.now(), away = frontOpen() || !windowHere(), covered = away || !padHere();
      if (away) start += now - last;
      if (covered) { ready = false; hit = null; }
      last = now;
      const held = [...navigator.getGamepads()].flatMap(p => p ? p.buttons.flatMap((b, i) => i < byIndex.length && (b.pressed || b.value > .5) ? [{ i, p }] : []) : []);
      if (covered) { /* os botões são do aviso, do jogo ou do mouse */ }
      else if (!ready) ready = !held.length;
      else if (hit === null && held.length) { hit = byIndex[held[0].i]; from = held[0].p; }
      else if (hit !== null && !held.length) { finish.current(hit, from); return; }
      const wait = 8 - (now - start) / 1000;
      setLeft(Math.max(0, Math.ceil(wait)));
      if (wait <= 0 && hit === null) { finish.current(null); return; }
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => { cancelAnimationFrame(frame); off(); };
  }, []);
  return left;
}
