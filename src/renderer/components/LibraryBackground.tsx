// Fundo da Biblioteca do modo PC: a camada atrás das capas e a janela para escolher.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { backgroundColor, backgroundColors, backgroundPaper, backgroundPapers, type ColorId, type LibraryBackground as Background, type LibraryVideo, type PaperId } from '../../shared/libraryBackground';
import { options } from '../../shared/settings';
import { gamePlaying, onAppearance, reducedMotion } from '../lib/appearance';
import { paper } from '../lib/libraryPapers';
import { playLibraryVideo, videoChanged } from '../lib/libraryVideo';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { updateSettings, useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav } from './Modal';
import { Cycle, Toggle } from './SettingRows';
import './libraryBackground.css';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;

function Paper({ id, theme }: { id: PaperId; theme: 'dark' | 'light' }) {
  const p = paper(id, theme);
  return <span className="lb-paper" style={{ background: p.base }}>
    {p.layers.map((l, i) => <span key={i} className={'lb-layer is-' + l.motion} style={{ '--o': l.opacity ?? 1 } as CSSProperties}>
      <svg viewBox="0 0 1600 900" preserveAspectRatio={l.motion.startsWith('slide') ? 'none' : 'xMidYMid slice'} aria-hidden="true">{l.paths.map((s, k) => <path key={k} d={s.d} fill={s.fill} />)}</svg>
    </span>)}
  </span>;
}

// Avisos de vídeo que não abriu: um por vídeo, não um a cada visita.
const warned = new Set<string>();

/** `allowed`: nenhum jogo aberto ou abrindo e nenhuma chamada. */
export function LibraryBackground({ allowed, toast }: { allowed: boolean; toast: Toast }) {
  const { libraryBackground: chosen, libraryDim, libraryVideoVolume, libraryVideoMuted, pcTheme } = useSettings();
  const color = backgroundColor(chosen), paperId = backgroundPaper(chosen);
  const [video, setVideo] = useState<LibraryVideo | null>(null);
  const [broken, setBroken] = useState<string>();
  const [front, setFront] = useState(() => !document.hidden && document.hasFocus());
  const [still, setStill] = useState(() => reducedMotion() || gamePlaying());
  useEffect(() => onAppearance(() => setStill(reducedMotion() || gamePlaying())), []);
  useEffect(() => {
    const look = () => setFront(!document.hidden && document.hasFocus());
    window.addEventListener('focus', look); window.addEventListener('blur', look); document.addEventListener('visibilitychange', look);
    look();
    return () => { window.removeEventListener('focus', look); window.removeEventListener('blur', look); document.removeEventListener('visibilitychange', look); };
  }, []);
  const wantsVideo = chosen === 'video' && !window.api.safeMode;
  useEffect(() => {
    if (!wantsVideo) { setVideo(null); return; }
    let active = true;
    const load = () => void window.api.libraryVideo().then(v => {
      if (!active) return;
      setBroken(undefined); setVideo(v);
      if (v?.missing) warn(v, true);
    }).catch(() => {});
    load();
    window.addEventListener('library-video-changed', load);
    return () => { active = false; window.removeEventListener('library-video-changed', load); };
  }, [wantsVideo]);
  function warn(v: LibraryVideo, missing: boolean) {
    if (warned.has(v.id)) return;
    warned.add(v.id);
    toast(missing ? `Não encontrei o vídeo “${v.name}”. Se ele mudou de lugar, escolha de novo em Fundo.`
      : `O vídeo “${v.name}” não abre aqui. Use um MP4 comum, em H.264.`, 'warn');
  }
  const id = wantsVideo && video && !video.missing && broken !== video.id ? video.id : undefined;
  const host = useRef<HTMLSpanElement>(null);
  const run = allowed && front && !still;
  const now = useRef({ run, volume: 0 });
  now.current = { run, volume: libraryVideoMuted ? 0 : libraryVideoVolume / 100 };
  useLayoutEffect(() => {
    if (!id || !host.current) return;
    const current = video!;
    // No descanso de tela o som também para.
    return playLibraryVideo(host.current, id, () => document.querySelector('.idle-rest, .idle-dim') ? { run: false, volume: 0 } : now.current, () => {
      setBroken(id);
      // Pode ter sido o arquivo que sumiu no meio, e não o formato.
      void window.api.libraryVideo().then(v => warn(current, !v || v.id === id && !!v.missing), () => warn(current, false));
    });
  }, [id]);

  const on = !!(color || paperId || id);
  useLayoutEffect(() => {
    if (!on) return;
    document.documentElement.dataset.libraryBg = id ? 'video' : color ? 'color' : 'paper';
    return () => { delete document.documentElement.dataset.libraryBg; };
  }, [on, id, color]);
  if (!on) return null;
  return <div className={'library-bg' + (run ? '' : ' is-still')} aria-hidden="true">
    {color ? <span className="lb-paper" style={{ background: backgroundColors[color][pcTheme] }} /> : paperId ? <Paper key={paperId + pcTheme} id={paperId} theme={pcTheme} /> : <span key={id} className="lb-video" ref={host} />}
    {!color && <i className={'lb-veil is-' + libraryDim} />}
  </div>;
}

/** Janela de escolha: A aplica na hora. */
export function BackgroundPicker({ close, toast }: { close: () => void; toast: Toast }) {
  const s = useSettings(), chosen = s.libraryBackground, canVideo = !window.api.safeMode;
  const [video, setVideo] = useState<LibraryVideo | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.api.libraryVideo().then(setVideo).catch(() => {}); }, []);
  async function pick(id: Background) {
    if (busy || catalogReadOnly) return;
    setBusy(true);
    try { await updateSettings({ libraryBackground: id }); }
    catch { sfx.error(); toast('Não foi possível trocar o fundo.', 'warn'); }
    finally { setBusy(false); }
  }
  async function choose() {
    if (busy || catalogReadOnly) return;
    setBusy(true);
    try {
      const next = await window.api.libraryVideoChoose();
      if (next) { setVideo(next); await updateSettings({ libraryBackground: 'video' }); videoChanged(); }
    } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível abrir o vídeo.'), 'warn'); }
    finally { setBusy(false); }
  }
  const ready = !!video && !video.missing;
  const tile = (id: Background, name: string, art: ReactNode, act = () => pick(id)) => <button key={id} {...nav('bg-' + id)} data-nav-group="bg-tiles" aria-pressed={chosen === id}
    disabled={catalogReadOnly} onClick={() => void act()}><span className="lb-thumb">{art}</span>{name}</button>;
  // A escolha feita aqui não puxa o foco de volta: ele abre onde está o fundo de agora.
  const [initial] = useState('bg-' + (chosen === 'video' && !canVideo ? 'default' : chosen));
  return <Modal initial={initial} close={close}>
    <div className="background-picker">
      <h2 id="folder-title">Fundo da Biblioteca</h2>
      <div className="lb-tiles">
        {tile('default', 'Padrão', <span className="lb-paper lb-plain" />)}
        {canVideo && tile('video', ready ? video.name : 'Meu vídeo', <span className="lb-paper lb-film"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l11-6.500z" /></svg></span>, ready ? undefined : choose)}
        {(Object.keys(backgroundPapers) as PaperId[]).map(id => tile(`papel-${id}`, backgroundPapers[id], <Paper id={id} theme={s.pcTheme} />))}
      </div>
      <div className="lb-colors">
        {(Object.keys(backgroundColors) as ColorId[]).map(id => tile(`cor-${id}`, backgroundColors[id].name, <span className="lb-paper" style={{ background: backgroundColors[id][s.pcTheme] }} />))}
      </div>
      {(chosen === 'video' || !!backgroundPaper(chosen)) && <Cycle k="libraryDim" label={s.pcTheme === 'light' ? 'Clarear o fundo' : 'Escurecer o fundo'} hint="Deixa os nomes dos jogos mais fáceis de ler."
        values={options.libraryDim} names={{ soft: 'Pouco', medium: 'Médio', strong: 'Muito' }} toast={toast} />}
      {chosen === 'video' && canVideo && <>
        <Cycle k="libraryVideoVolume" label="Volume do vídeo" values={options.libraryVideoVolume} names={Object.fromEntries(options.libraryVideoVolume.map(v => [v, v + '%']))} toast={toast} />
        <Toggle k="libraryVideoMuted" label="Vídeo sem som" hint="Com som, a música do launcher espera enquanto você está na Biblioteca." toast={toast} />
        <button className="setup-line" {...nav('bg-choose')} disabled={catalogReadOnly} onClick={() => void choose()}>Escolher outro vídeo</button>
      </>}
      {video?.missing && <p role="status">Não encontrei o vídeo “{video.name}”. Se ele mudou de lugar, escolha de novo.</p>}
      {reducedMotion() && <p role="status">O fundo fica parado, e o vídeo sem som, porque o movimento reduzido ou o modo Econômico está ligado.</p>}
      <footer><button {...nav('bg-close')} onClick={close}>Voltar</button></footer>
    </div>
  </Modal>;
}

/** Botões no alto da Biblioteca. */
export function BackgroundButtons({ open, toast }: { open: () => void; toast: Toast }) {
  const { libraryBackground, libraryVideoMuted } = useSettings();
  return <>
    {libraryBackground === 'video' && !window.api.safeMode && <button className="btn-ghost" {...nav('library-mute')} disabled={catalogReadOnly} aria-pressed={libraryVideoMuted}
      onClick={() => void updateSettings({ libraryVideoMuted: !libraryVideoMuted }).catch(() => toast('Não foi possível salvar a preferência.', 'warn'))}>{libraryVideoMuted ? 'Ligar som' : 'Tirar som'}</button>}
    <button className="btn-ghost" {...nav('library-bg')} disabled={catalogReadOnly} onClick={open}>Fundo</button>
  </>;
}
export const focusBackgroundButton = () => requestAnimationFrame(() => focusByKey('library-bg', false));
