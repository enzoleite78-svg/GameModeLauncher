// Fundo da Biblioteca do modo PC: a camada atrás das capas e a janela para escolher.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { backgroundColor, backgroundColors, backgroundPaper, backgroundPapers, type ColorId, type LibraryBackground as Background, type LibraryFile, type PaperId } from '../../shared/libraryBackground';
import { options } from '../../shared/settings';
import { gamePlaying, onAppearance, reducedMotion } from '../lib/appearance';
import { paper } from '../lib/libraryPapers';
import { libraryPhoto, photoChanged } from '../lib/libraryPhoto';
import { playLibraryVideo, videoChanged } from '../lib/libraryVideo';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { updateSettings, useSettings } from '../lib/settings';
import { sfx } from '../lib/sound';
import { catalogReadOnly } from '../lib/store';
import { Modal, nav } from './Modal';
import { Cycle } from './SettingRows';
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

/** O arquivo da pessoa, lido de novo quando ela escolhe outro. */
function useOwnFile(kind: 'video' | 'photo', on: boolean, found?: (f: LibraryFile | null) => void) {
  const [file, setFile] = useState<LibraryFile | null>(null);
  useEffect(() => {
    if (!on) { setFile(null); return; }
    let active = true;
    const load = () => void (kind === 'video' ? window.api.libraryVideo() : window.api.libraryPhoto()).then(f => {
      if (!active) return;
      setFile(f); found?.(f);
    }).catch(() => {});
    load();
    window.addEventListener(`library-${kind}-changed`, load);
    return () => { active = false; window.removeEventListener(`library-${kind}-changed`, load); };
  }, [kind, on]);
  return file;
}

// Avisos de vídeo ou foto que não abriu: um por arquivo, não um a cada visita.
const warned = new Set<string>();

/** `allowed`: nenhum jogo aberto ou abrindo e nenhuma chamada. */
export function LibraryBackground({ allowed, toast }: { allowed: boolean; toast: Toast }) {
  const { libraryBackground: chosen, libraryDim, libraryVideoVolume, libraryVideoMuted, libraryPhotoFit, pcTheme } = useSettings();
  const color = backgroundColor(chosen), paperId = backgroundPaper(chosen);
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
  const own = !window.api.safeMode;
  const video = useOwnFile('video', own && chosen === 'video', v => { setBroken(undefined); if (v?.missing) warn(v, true); });
  const photo = useOwnFile('photo', own && chosen === 'photo', p => { setBroken(undefined); if (p?.missing) warn(p, true, true); });
  function warn(v: LibraryFile, missing: boolean, still = false) {
    if (warned.has(v.id)) return;
    warned.add(v.id);
    toast(still ? missing ? `Não encontrei a foto “${v.name}”. Se ela mudou de lugar, escolha de novo em Fundo.`
      : `A foto “${v.name}” não abre aqui. Escolha outra em Fundo.` : missing ? `Não encontrei o vídeo “${v.name}”. Se ele mudou de lugar, escolha de novo em Fundo.`
      : `O vídeo “${v.name}” não abre aqui. Use um MP4 comum, em H.264.`, 'warn');
  }
  const id = video && !video.missing && broken !== video.id ? video.id : undefined;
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

  // A foto só entra pronta, já do tamanho da tela. Até lá, vale o fundo padrão.
  const [shown, setShown] = useState<{ id: string; canvas: HTMLCanvasElement }>();
  const photoId = photo && !photo.missing ? photo.id : undefined;
  useEffect(() => {
    if (!photoId) { setShown(undefined); return; }
    let active = true;
    libraryPhoto(photoId).then(canvas => { if (active) setShown({ id: photoId, canvas }); }, () => {
      if (!active) return;
      setShown(undefined);
      void window.api.libraryPhoto().then(p => warn(photo!, !p || p.id === photoId && !!p.missing, true), () => warn(photo!, false, true));
    });
    return () => { active = false; };
  }, [photoId]);
  const canvas = photoId ? shown?.canvas : undefined;
  const frame = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => { if (canvas) frame.current?.replaceChildren(canvas); }, [canvas]);

  const on = !!(color || paperId || id || canvas);
  useLayoutEffect(() => {
    if (!on) return;
    document.documentElement.dataset.libraryBg = id ? 'video' : canvas ? 'photo' : color ? 'color' : 'paper';
    return () => { delete document.documentElement.dataset.libraryBg; };
  }, [on, id, canvas, color]);
  if (!on) return null;
  return <div className={'library-bg' + (run ? '' : ' is-still')} aria-hidden="true">
    {color ? <span className="lb-paper" style={{ background: backgroundColors[color][pcTheme] }} /> : paperId ? <Paper key={paperId + pcTheme} id={paperId} theme={pcTheme} /> : canvas ? <span key="photo" className={'lb-own lb-photo is-' + libraryPhotoFit} ref={frame} /> : <span key={id} className="lb-own lb-video" ref={host} />}
    {!color && <i className={'lb-veil is-' + libraryDim} />}
  </div>;
}

/** Miniatura da foto escolhida, tirada da imagem que já está pronta. */
function PhotoThumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    libraryPhoto(id).then(source => {
      const c = ref.current;
      if (!active || !c) return;
      c.width = 384; c.height = 216;
      const scale = Math.max(c.width / source.width, c.height / source.height), w = source.width * scale, h = source.height * scale;
      c.getContext('2d')!.drawImage(source, (c.width - w) / 2, (c.height - h) / 2, w, h);
    }, () => {});
    return () => { active = false; };
  }, [id]);
  return <canvas ref={ref} />;
}

/** Antes de aplicar um vídeo: com ou sem som. */
function SoundChoice({ muted, answer, close }: { muted: boolean; answer: (muted: boolean) => void; close: () => void }) {
  const option = (value: boolean, name: string, hint: string, d: string) => <button {...nav(value ? 'bg-sound-off' : 'bg-sound-on')} onClick={() => answer(value)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4.500V4.500L7 9z" /><path className="lb-waves" d={d} /></svg><b>{name}</b><small>{hint}</small></button>;
  return <Modal initial={muted ? 'bg-sound-off' : 'bg-sound-on'} close={close} className="folder-dialog lb-sound">
    <h2 id="folder-title">O vídeo vai com som?</h2>
    <div className="lb-sound-options">
      {option(false, 'Com som', 'A música do launcher espera enquanto você está na Biblioteca.', 'M15.500 8.500a5 5 0 0 1 0 7M18 6a8.500 8.500 0 0 1 0 12')}
      {option(true, 'Sem som', 'Só a imagem. A música do launcher continua tocando.', 'M16 9.500l5 5M21 9.500l-5 5')}
    </div>
    <p>Dá para mudar depois, aqui em Fundo.</p>
    <footer><button {...nav('bg-sound-close')} onClick={close}>Voltar</button></footer>
  </Modal>;
}

/** Janela de escolha: A aplica na hora. */
export function BackgroundPicker({ close, toast }: { close: () => void; toast: Toast }) {
  const s = useSettings(), chosen = s.libraryBackground, canOwn = !window.api.safeMode;
  const [video, setVideo] = useState<LibraryFile | null>(null);
  const [photo, setPhoto] = useState<LibraryFile | null>(null);
  // Esperando a resposta sobre o som: do vídeo já escolhido ou de um que ainda vai ser aberto.
  const [asking, setAsking] = useState<{ file: boolean; back: string }>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.api.libraryVideo().then(setVideo).catch(() => {}); void window.api.libraryPhoto().then(setPhoto).catch(() => {}); }, []);
  async function pick(id: Background) {
    if (busy || catalogReadOnly) return;
    setBusy(true);
    try { await updateSettings({ libraryBackground: id }); }
    catch { sfx.error(); toast('Não foi possível trocar o fundo.', 'warn'); }
    finally { setBusy(false); }
  }
  const endAsking = () => { const back = asking!.back; setAsking(undefined); requestAnimationFrame(() => focusByKey(back, false)); };
  async function withSound(muted: boolean) {
    const { file } = asking!;
    endAsking();
    if (file) return chooseVideo(muted);
    if (busy || catalogReadOnly) return;
    setBusy(true);
    try { await updateSettings({ libraryBackground: 'video', libraryVideoMuted: muted }); }
    catch { sfx.error(); toast('Não foi possível trocar o fundo.', 'warn'); }
    finally { setBusy(false); }
  }
  async function choosePhoto() {
    if (busy || catalogReadOnly) return;
    setBusy(true);
    try {
      const next = await window.api.libraryPhotoChoose();
      if (next) { setPhoto(next); await updateSettings({ libraryBackground: 'photo' }); photoChanged(); }
    } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível abrir a foto.'), 'warn'); }
    finally { setBusy(false); }
  }
  async function chooseVideo(muted: boolean) {
    if (busy || catalogReadOnly) return;
    setBusy(true);
    try {
      const next = await window.api.libraryVideoChoose();
      if (next) { setVideo(next); await updateSettings({ libraryBackground: 'video', libraryVideoMuted: muted }); videoChanged(); }
    } catch (err) { sfx.error(); toast(ipcMessage(err, 'Não foi possível abrir o vídeo.'), 'warn'); }
    finally { setBusy(false); }
  }
  const ready = !!video && !video.missing, photoReady = !!photo && !photo.missing;
  const tile = (id: Background, name: string, art: ReactNode, act: () => unknown = () => pick(id)) => <button key={id} {...nav('bg-' + id)} data-nav-group="bg-tiles" aria-pressed={chosen === id}
    disabled={catalogReadOnly} onClick={() => void act()}><span className="lb-thumb">{art}</span>{name}</button>;
  // A escolha feita aqui não puxa o foco de volta: ele abre onde está o fundo de agora.
  const [initial] = useState('bg-' + ((chosen === 'video' || chosen === 'photo') && !canOwn ? 'default' : chosen));
  return <><Modal initial={initial} close={close}>
    <div className="background-picker">
      <h2 id="folder-title">Fundo da Biblioteca</h2>
      <div className="lb-tiles">
        {tile('default', 'Padrão', <span className="lb-paper lb-plain" />)}
        {canOwn && tile('video', ready ? video.name : 'Meu vídeo', <span className="lb-paper lb-film"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l11-6.500z" /></svg></span>, ready && chosen === 'video' ? () => {} : () => setAsking({ file: !ready, back: 'bg-video' }))}
        {canOwn && tile('photo', photoReady ? photo.name : 'Minha foto', <span className="lb-paper lb-film is-photo">{photoReady ? <PhotoThumb key={photo.id} id={photo.id} />
          : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3zM5 17h14l-4.500-6-3.500 4.500-2.500-3zM8 10.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3" fillRule="evenodd" /></svg>}</span>, photoReady ? undefined : choosePhoto)}
        {(Object.keys(backgroundPapers) as PaperId[]).map(id => tile(`papel-${id}`, backgroundPapers[id], <Paper id={id} theme={s.pcTheme} />))}
      </div>
      <div className="lb-colors">
        {(Object.keys(backgroundColors) as ColorId[]).map(id => tile(`cor-${id}`, backgroundColors[id].name, <span className="lb-paper" style={{ background: backgroundColors[id][s.pcTheme] }} />))}
      </div>
      {(chosen === 'video' || chosen === 'photo' || !!backgroundPaper(chosen)) && <Cycle k="libraryDim" label={s.pcTheme === 'light' ? 'Clarear o fundo' : 'Escurecer o fundo'} hint="Deixa os nomes dos jogos mais fáceis de ler."
        values={options.libraryDim} names={{ soft: 'Pouco', medium: 'Médio', strong: 'Muito' }} toast={toast} />}
      {chosen === 'video' && canOwn && <>
        <Cycle k="libraryVideoMuted" label="Som do vídeo" hint={s.libraryVideoMuted ? 'Sem som, a música do launcher continua tocando.' : 'Com som, a música do launcher espera enquanto você está na Biblioteca.'}
          values={[false, true]} names={{ false: 'Com som', true: 'Sem som' }} toast={toast} />
        {!s.libraryVideoMuted && <Cycle k="libraryVideoVolume" label="Volume do vídeo" values={options.libraryVideoVolume} names={Object.fromEntries(options.libraryVideoVolume.map(v => [v, v + '%']))} toast={toast} />}
        <button className="setup-line" {...nav('bg-choose')} disabled={catalogReadOnly} onClick={() => setAsking({ file: true, back: 'bg-choose' })}>Escolher outro vídeo</button>
      </>}
      {chosen === 'photo' && canOwn && <>
        <Cycle k="libraryPhotoFit" label="Tamanho da foto" hint="Preencher corta o que sobra. Inteira pode deixar faixas nos lados." values={options.libraryPhotoFit} names={{ cover: 'Preencher', contain: 'Mostrar inteira' }} toast={toast} />
        <button className="setup-line" {...nav('bg-choose-photo')} disabled={catalogReadOnly} onClick={() => void choosePhoto()}>Escolher outra foto</button>
      </>}
      {chosen === 'video' && video?.missing && <p role="status">Não encontrei o vídeo “{video.name}”. Se ele mudou de lugar, escolha de novo.</p>}
      {chosen === 'photo' && photo?.missing && <p role="status">Não encontrei a foto “{photo.name}”. Se ela mudou de lugar, escolha de novo.</p>}
      {reducedMotion() && chosen !== 'photo' && <p role="status">O fundo fica parado, e o vídeo sem som, porque o movimento reduzido ou o modo Econômico está ligado.</p>}
      <footer><button {...nav('bg-close')} onClick={close}>Voltar</button></footer>
    </div>
  </Modal>
  {asking && <SoundChoice muted={s.libraryVideoMuted} answer={muted => void withSound(muted)} close={endAsking} />}</>;
}

/** Botão no alto da Biblioteca. */
export const BackgroundButton = ({ open }: { open: () => void }) => <button className="btn-ghost" {...nav('library-bg')} disabled={catalogReadOnly} onClick={open}>Fundo</button>;
export const focusBackgroundButton = () => requestAnimationFrame(() => focusByKey('library-bg', false));
