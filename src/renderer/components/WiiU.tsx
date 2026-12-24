// Instalação de atualizações e DLCs do Wii U (v1.8): a capa em cinza que ganha cor e a parte da ficha do jogo.
import { useState } from 'react';
import type { WiiUGame } from '../../shared/wiiu';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { useWiiU } from '../lib/wiiu';
import { nav } from './Modal';

const STEPS = Array.from({ length: 41 }, (_, i) => i * 2.5);
/** Fica por cima da capa: cinza em cima, colorido embaixo, com uma onda na divisa. */
export function InstallCover({ cover, game }: { cover?: string; game: WiiUGame }) {
  const busy = game.state === 'installing', edge = 100 - game.percent;
  const wave = STEPS.map(x => [x, busy ? edge + Math.sin(x / 100 * Math.PI * 3) * 2.2 + Math.sin(x / 100 * Math.PI * 7) * .8 : 100]);
  const text = busy ? `INSTALANDO… ${game.percent}%` : game.state === 'broken' ? 'INCOMPLETO' : game.state === 'manual' ? 'INSTALAR NO CEMU' : 'INSTALAR';
  return <span className={'rp-install is-' + game.state}>
    <span className="rp-gray" style={{ clipPath: `polygon(0 0, 100% 0, ${[...wave].reverse().map(([x, y]) => `${x}% ${y.toFixed(2)}%`).join(', ')})` }}>{cover && <img src={cover} alt="" draggable={false} />}</span>
    {busy && <svg className="rp-wave" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="rp-wave"><stop offset="0" stopColor="#25d0ff" /><stop offset=".35" stopColor="#7d6bff" /><stop offset=".65" stopColor="#ff5fa8" /><stop offset="1" stopColor="#ffc24b" /></linearGradient></defs>
      <polyline points={wave.map(p => p.join()).join(' ')} fill="none" stroke="url(#rp-wave)" vectorEffect="non-scaling-stroke" /></svg>}
    <span className="rp-get"><svg viewBox="0 0 24 24" aria-hidden="true">{game.state === 'broken' ? <path d="M12 4v10M12 18.500v.5" /> : <path d="M12 3.500v11M7.500 10.500l4.500 4.500 4.500-4.500M4.500 14.500v5h15v-5" />}</svg>
      <b>{text}</b>{busy && <i><em style={{ transform: `scaleX(${game.percent / 100})` }} /></i>}</span>
  </span>;
}

export function WiiUPanel({ id, toast }: { id: string; toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void }) {
  const game = useWiiU()[id], [asking, setAsking] = useState(false);
  if (!game) return null;
  const list = game.items.map(i => i.label === 'DLC' ? 'DLC' : `Atualização (v${i.version})`).join(' e ');
  const fail = (err: unknown) => { sfx.error(); toast(ipcMessage(err, 'Não foi possível instalar.'), 'warn'); };
  const install = () => { setAsking(false); window.api.wiiuInstall(id).then(() => { sfx.accept(); toast('Instalado no Cemu.', 'ok'); }, fail); };
  return <section className="wiiu-panel" aria-label="Instalação no Cemu">
    {game.state === 'broken' ? <p role="alert">Falta o arquivo title.tik na pasta deste jogo. Sem ele, o Cemu não consegue abrir.</p>
      : game.state === 'installing' ? <><p role="status">Instalando no Cemu… {game.percent}%</p><button {...nav('wiiu-cancel')} onClick={() => void window.api.wiiuCancel()}>Cancelar</button></>
        : game.state === 'manual' ? <><p>{list}: estes arquivos estão no formato do console, que só o Cemu instala. No Cemu, use Arquivo → Instalar título e escolha esta pasta.</p>
          <button {...nav('wiiu-folder')} onClick={() => void window.api.wiiuFolder(id).catch(fail)}>Abrir a pasta</button></>
          : asking ? <><p>Os arquivos são copiados para a memória do Cemu. Os originais ficam onde estão, e uma versão anterior vai para a Lixeira.</p>
            <button {...nav('wiiu-yes')} className="folder-primary" onClick={install}>Instalar agora</button></>
            : <><p>Falta instalar no Cemu: {list}. O jogo abre sem isso, mas na versão original.</p>
              <button {...nav('wiiu-install')} disabled={window.api.safeMode} onClick={() => { setAsking(true); requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-nav-key="wiiu-yes"]')?.focus()); }}>Instalar</button></>}
  </section>;
}
