import { useEffect, useState } from 'react';
import { options, type MusicTrack } from '../../shared/settings';
import { focusByKey } from '../lib/nav';
import { musicChanged } from '../lib/music';
import { catalogReadOnly } from '../lib/store';
import { Cycle, Toggle } from './SettingRows';
import { hoverFocus, type ToastMsg } from './ui';

export function MusicSettings({ toast }: { toast: (text: string, tone?: ToastMsg['tone']) => void }) {
  const [track, setTrack] = useState<MusicTrack | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.api.music().then(setTrack).catch(() => {}); }, []);
  async function run(remove: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      if (remove) { await window.api.removeMusic(); setTrack(null); requestAnimationFrame(() => focusByKey('music-choose', false)); }
      else {
        const next = await window.api.importMusic();
        if (next) { setTrack(next); toast(`Tocando “${next.name}”.`, 'ok'); }
      }
      musicChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
      toast(/60 MB|válido|comum/.test(message) ? message : 'Não foi possível trocar a música.', 'warn');
    } finally { setBusy(false); }
  }
  return <>
    <button className="setup-line" data-nav data-nav-key="music-choose" disabled={catalogReadOnly} onMouseEnter={hoverFocus} onClick={() => run(false)}>
      Escolher música <span className="row-file">{busy ? 'Abrindo…' : track ? track.name : 'MP3, OGG ou WAV'}</span></button>
    {track && <>
      <Toggle k="music" label="Tocar no modo PC" hint="Para ao iniciar um jogo e no modo Retrô." toast={toast} />
      <Cycle k="musicVolume" label="Volume da música" values={options.musicVolume}
        names={Object.fromEntries(options.musicVolume.map(v => [v, v ? v + '%' : 'Mudo']))} toast={toast} />
      <button className="setup-line" data-nav data-nav-key="music-remove" disabled={catalogReadOnly} onMouseEnter={hoverFocus} onClick={() => run(true)}>Remover música</button>
    </>}
  </>;
}
