import { useEffect, useState } from 'react';
import { graphPath, meterFont, type MeterFrame } from '../../shared/meter';
import './meter.css';

/** Janelinha por cima do jogo. Só desenha o que o processo principal mandou, uma vez por segundo. */
export function MeterView() {
  const [frame, setFrame] = useState<MeterFrame>();
  useEffect(() => {
    const off = window.api.onHud(setFrame);
    void window.api.hudState().then(first => { if (first) setFrame(now => now ?? first); }).catch(() => {});
    return off;
  }, []);
  return frame ? <Meter frame={frame}/> : null;
}
export function Meter({ frame }: { frame: MeterFrame }) {
  return <aside className="meter" data-corner={frame.corner}
    style={{ fontSize: meterFont[frame.size] }} aria-label="Medidor de desempenho">
    {frame.rows.map(r => <div key={r.id} data-item={r.id}><span>{r.name}</span><b>{r.value}</b></div>)}
    {frame.graph && <svg viewBox="0 0 200 50" preserveAspectRatio="none" aria-hidden="true"><path d={graphPath(frame.graph, 200, 50)}/></svg>}
  </aside>;
}
