import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { ART_KINDS, retroArtUrl, type ArtKind, type RetroData, type RetroGame } from '../../shared/retro';
import { onAction } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { ipcMessage, setRetroState } from '../lib/retro';
import { catalogReadOnly } from '../lib/store';
import { ArtFinder } from './ArtFinder';
import { FOUND_KINDS, type FoundKind } from '../../shared/boxArt';
import { Modal, nav } from './Modal';

const names: Record<ArtKind, string> = { front: 'Capa', back: 'Verso', spine: 'Lombada', full: 'Caixa completa',
  media: 'Cartucho ou disco', mediaBack: 'Verso da mídia', logo: 'Logo', hero: 'Fundo', shot: 'Imagem do jogo' };

export function RetroMedia({ game, data }: { game: RetroGame; data: RetroData }) {
  const [open, setOpen] = useState<ArtKind>();
  const [busy, setBusy] = useState(false);
  const [finder, setFinder] = useState<FoundKind>();
  const [error, setError] = useState('');
  const art = data.art?.[game.id];
  const hidden = data.artHidden?.[game.id] ?? [];
  const url = (k: ArtKind) => retroArtUrl(data, game.id, k);
  const edit = async (kind: ArtKind, action: 'choose' | 'remove' | 'restore') => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const state = await (action === 'choose' ? window.api.retroArtChoose(game.id, kind)
        : window.api.retroArtEdit(game.id, kind, action === 'restore'));
      setRetroState(state);
    } catch (err) {
      setError(ipcMessage(err, 'Não foi possível atualizar a arte.'));
    } finally { setBusy(false); }
  };

  // Os botões continuam montados quando a miniatura muda, para preservar a navegação.
  return <section className="panel glass">
    <h2>Artes do jogo</h2>
    {error && <p role="alert">{error}</p>}
    <div className="retro-art-grid">{ART_KINDS.map(kind => {
      const src = url(kind);
      return <article key={kind}>
        <h3>{names[kind]}</h3>
        <button {...nav('art-view-' + kind)} className="retro-art-thumb" disabled={!src && catalogReadOnly}
          aria-label={src ? 'Ampliar ' + names[kind] : 'Adicionar ' + names[kind]}
          onClick={() => src ? setOpen(kind) : void edit(kind, 'choose')}>
          {src ? <img key={src} src={src} alt="" loading="lazy" /> : <span>{catalogReadOnly ? 'Sem imagem' : '＋ Adicionar'}</span>}
        </button>
        {FOUND_KINDS.includes(kind as FoundKind) && <button {...nav('art-find-' + kind)} disabled={busy || catalogReadOnly}
          onClick={() => setFinder(kind as FoundKind)}>Procurar</button>}
        {src && <button {...nav('art-choose-' + kind)} disabled={busy || catalogReadOnly}
          onClick={() => edit(kind, 'choose')}>Escolher imagem</button>}
        {src && <button {...nav('art-remove-' + kind)} disabled={busy || catalogReadOnly}
          onClick={async () => { await edit(kind, 'remove'); focusByKey('art-view-' + kind, false); }}>Remover</button>}
        {(art?.[kind]?.locked || hidden.includes(kind)) && <button {...nav('art-auto-' + kind)} disabled={busy || catalogReadOnly}
          onClick={async () => { await edit(kind, 'restore'); focusByKey('art-view-' + kind, false); }}>Restaurar automática</button>}
      </article>;
    })}</div>
    {finder && <ArtFinder game={game} kinds={[finder]} close={() => { setFinder(undefined); requestAnimationFrame(() => focusByKey('art-find-' + finder, false)); }} />}
    {open && <ImageReader key={open} start={ART_KINDS.indexOf(open)} pages={ART_KINDS.map(k => url(k))}
      labels={ART_KINDS.map(k => names[k])} flip={index => {
        const pair = ({ front: 'back', back: 'front', media: 'mediaBack', mediaBack: 'media' } as const);
        const target = pair[ART_KINDS[index] as keyof typeof pair];
        return target ? ART_KINDS.indexOf(target) : index;
      }}
      close={() => { setOpen(undefined); requestAnimationFrame(() => focusByKey('art-view-' + open, false)); }} />}
  </section>;
}

// O leitor serve tanto às artes quanto ao manual. O deslocamento altera só transform.
export function ImageReader({ pages, labels, start = 0, flip, close, onPage }: {
  /** Página aberta, para continuar a leitura depois. */
  onPage?: (index: number) => void;
  pages: (string | undefined)[]; labels?: string[]; start?: number;
  flip?: (index: number) => number; close: () => void;
}) {
  const [index, setIndex] = useState(start);
  const [failed, setFailed] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  const view = useRef({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);
  function transform(dx = 0, dy = 0, zoom = 0) {
    const v = view.current;
    const scale = Math.min(5, Math.max(1, v.scale + zoom));
    const maxX = (picture.current?.clientWidth ?? 0) * (scale - 1) / 2;
    const maxY = (picture.current?.clientHeight ?? 0) * (scale - 1) / 2;
    v.x = Math.max(-maxX, Math.min(maxX, v.x + dx));
    v.y = Math.max(-maxY, Math.min(maxY, v.y + dy));
    v.scale = scale;
    if (picture.current) picture.current.style.transform = 'translate(' + v.x + 'px,' + v.y + 'px) scale(' + scale + ')';
  }
  const step = (delta: number) => setIndex(i => Math.min(pages.length - 1, Math.max(0, i + delta)));
  useEffect(() => { onPage?.(index); }, [index]);
  useLayoutEffect(() => {
    view.current = { x: 0, y: 0, scale: 1 };
    setFailed(false);
  }, [index]);
  useLayoutEffect(() => onAction(a => {
    if (a === 'lb' || a === 'rb') { step(a === 'lb' ? -1 : 1); return true; }
    if (a === 'x' && flip) { setIndex(flip); return true; }
  }), [pages.length, flip]);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const pad = document.hasFocus() && [...navigator.getGamepads()].find(Boolean);
      if (pad) {
        const axis = (i: number) => Math.abs(pad.axes[i] ?? 0) > .2 ? (pad.axes[i] ?? 0) * 12 : 0;
        const trigger = ((pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0)) * .04;
        if (axis(2) || axis(3) || trigger) transform(-axis(2), -axis(3), trigger);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  const move = (ev: PointerEvent) => {
    if (!drag.current) return;
    transform(ev.clientX - drag.current.x, ev.clientY - drag.current.y);
    drag.current = { x: ev.clientX, y: ev.clientY };
  };
  return <Modal initial="retro-reader-close" close={close}>
    <div className="retro-reader">
      <h2 id="folder-title">{labels?.[index] ?? ('Página ' + (index + 1) + ' de ' + pages.length)}</h2>
      <div className="retro-reader-stage" onPointerMove={move}
        onPointerDown={ev => { ev.currentTarget.setPointerCapture(ev.pointerId); drag.current = { x: ev.clientX, y: ev.clientY }; }}
        onLostPointerCapture={() => { drag.current = undefined; }} onWheel={ev => transform(0, 0, ev.deltaY < 0 ? .2 : -.2)}>
        {pages[index] && !failed ? <img key={index} ref={picture} src={pages[index]} alt="" draggable={false}
          onError={() => setFailed(true)} /> : <p>Imagem indisponível.</p>}
      </div>
      <footer>
        {flip ? <button {...nav('retro-reader-flip')} onClick={() => setIndex(flip)}>Virar · X</button> : <>
          <button {...nav('retro-reader-prev')} onClick={() => step(-1)}>Anterior</button>
          <button {...nav('retro-reader-next')} onClick={() => step(1)}>Próxima</button>
        </>}
        <button {...nav('retro-reader-minus')} aria-label="Reduzir zoom" onClick={() => transform(0, 0, -.25)}>−</button>
        <button {...nav('retro-reader-plus')} aria-label="Aumentar zoom" onClick={() => transform(0, 0, .25)}>＋</button>
        <button {...nav('retro-reader-close')} onClick={close}>Voltar</button>
      </footer>
    </div>
  </Modal>;
}
