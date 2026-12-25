import { storeNames } from '../../shared/stores';
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import type { Game } from '../../shared/types';
import { CardCloud } from './CloudSaves';
import { DEFAULT_GLOW, extractColor, getColor } from '../lib/color';
import { cleanName, hasArt, img } from '../lib/format';
import { controllerGlyph, getDevice, glyphFamily, onDeviceChange, type Action, type Device } from '../lib/input';

/** Com o mouse, passar por cima foca o item (sem rolar a tela). */
export function hoverFocus(e: MouseEvent<HTMLElement>) {
  if (document.hasFocus() && getDevice() === 'mouse' && document.activeElement !== e.currentTarget) {
    e.currentTarget.focus({ preventScroll: true });
  }
}

export function useDevice() {
  const [, refresh] = useState(0);
  useEffect(() => onDeviceChange(() => refresh(value=>value+1)), []);
  return glyphFamily();
}

// ---------------- Glyphs dinâmicos ----------------
const GLYPHS: Record<string, Partial<Record<Action, string>>> = {
  xbox: { accept: 'A', back: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', start: '≡', select: '⧉' },
  playstation: { accept: '✕', back: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', start: '≡', select: '⧉' },
  nintendo: { accept: 'A', back: 'B', x: 'Y', y: 'X', lb: 'L', rb: 'R', start: '+', select: '−' },
  keyboard: { accept: 'Enter', back: 'Esc', x: 'X', y: 'F', lb: 'Q', rb: 'E', start: 'Tab', select: 'M' },
};

/** Texto do botão no controle atual (fora do React; usado pelo Museu em hooks.okWord). */
export function glyphText(action: Action) {
  const fam = glyphFamily();
  return controllerGlyph(action) ?? GLYPHS[fam === 'mouse' ? 'keyboard' : fam]?.[action] ?? action;
}

export function Glyph({ action }: { action: Action }) {
  const fam = useDevice();
  const family = fam === 'mouse' ? 'keyboard' : fam;
  const label = controllerGlyph(action) ?? GLYPHS[family]?.[action] ?? action;
  return (
    <span className={`glyph glyph-${family} glyph-${action}`} data-wide={label.length > 1 ? '' : undefined}>
      {label}
    </span>
  );
}

/** O analógico direito não é um botão remapeável: aparece só como dica. */
export type Hint = Action | 'stick';
function StickGlyph() {
  const fam = useDevice(), mouse = fam === 'mouse' || fam === 'keyboard';
  return <span className={`glyph glyph-${mouse ? 'keyboard' : fam}`} data-wide="">{mouse ? 'Arraste' : fam === 'xbox' ? 'RS' : 'R'}</span>;
}

export function Hints({ items }: { items: [Hint, string][] }) {
  return (
    <footer className="hints">
      {items.map(([a, label]) => (
        <span key={a + label} className="hint">
          {a === 'stick' ? <StickGlyph /> : <Glyph action={a} />}
          {label}
        </span>
      ))}
    </footer>
  );
}

// ---------------- Relógio ----------------
export function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return <span className="clock">{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>;
}

// ---------------- Fundo dinâmico com crossfade ----------------
interface Layer {
  id: number;
  srcs: string[];
}

export function Backdrop({ game, blur = false }: { game: Game | null; blur?: boolean }) {
  const [layers, setLayers] = useState<Layer[]>([]);
  const counter = useRef(0);

  useEffect(() => {
    if (!game || !hasArt(game) && !game.backdrop) { setLayers([]); return; }
    const t = setTimeout(() => {
      const id = ++counter.current;
      setLayers((ls) => [...ls.slice(-1), { id, srcs: [img(game, 'hero'), img(game, 'header')] }]);
    }, 70); // debounce: segurar o direcional não carrega todos os heróis
    return () => clearTimeout(t);
  }, [game?.id, game?.artwork?.hero, game?.cover, game?.artAppId, game?.backdrop]);

  return (
    <div className={`backdrop${blur ? ' backdrop-blur' : ''}`} aria-hidden>
      {layers.map((l, i) => (
        <BackdropImage key={l.id} srcs={l.srcs} top={i === layers.length - 1} />
      ))}
      <div className="backdrop-shade" />
    </div>
  );
}

function BackdropImage({ srcs, top }: { srcs: string[]; top: boolean }) {
  const [i, setI] = useState(0);
  const [loaded, setLoaded] = useState(false);
  if (i >= srcs.length) return null;
  return (
    <img
      className={`backdrop-img${loaded && top ? ' in' : ''}${i > 0 ? ' fallback' : ''}`}
      src={srcs[i]}
      decoding="async"
      draggable={false}
      onLoad={() => setLoaded(true)}
      onError={() => setI(i + 1)}
    />
  );
}

// ---------------- Card de jogo ----------------
export function GameCard({
  game,
  group,
  navKey,
  onOpen,
  onFocus,
  label,
  eager,
  badge,
  isDefault,
  navUp,
  navDown,
  wide,
  details,
}: {
  wide?: boolean;
  details?: ReactNode;
  navDown?: string;
  navUp?: string;
  game: Game;
  group: string;
  navKey: string;
  onOpen: () => void;
  onFocus?: () => void;
  label?: boolean;
  eager?: boolean;
  badge?: ReactNode;
  isDefault?: boolean;
}) {
  const [glow, setGlow] = useState(getColor(game.id) ?? DEFAULT_GLOW);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [game.cover, game.artAppId]);
  return (
    <div className="card-slot">
      <button
        className="card"
        data-nav
        data-nav-group={group}
        data-nav-key={navKey}
        data-nav-default={isDefault ? '' : undefined}
        data-nav-up={navUp}
        data-nav-down={navDown}
        style={{ '--glow': glow } as CSSProperties}
        onFocus={onFocus}
        onClick={onOpen}
        onMouseEnter={hoverFocus}
        aria-label={game.name}
      >
        {!hasArt(game) ? <div className="card-fallback">{cleanName(game.name)}</div> : !failed ? (
          <img
            className="card-img"
            src={img(game, wide ? 'header' : 'capsule')}
            crossOrigin="anonymous"
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            onLoad={(e) => setGlow(extractColor(game.id, e.currentTarget))}
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="card-fallback">
            <img src={img(game, 'header')} draggable={false} onError={(e) => (e.currentTarget.style.display = 'none')} />
            <span>{cleanName(game.name)}</span>
          </div>
        )}
        {game.source!=='steam'&&<span className="card-store">{storeNames[game.source]}</span>}
        <CardCloud id={game.id} />
        {details}
        {badge}
        {!game.installed && <span className="card-badge">{game.download === undefined ? 'Não instalado' : `Baixando ${game.download}%`}</span>}
      </button>
      {label && <span className="card-label">{cleanName(game.name)}</span>}
    </div>
  );
}

// ---------------- Logo do jogo (PNG transparente) ou título ----------------
export function GameLogo({ game, className = '' }: { game: Game; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [game.id, game.artwork?.logo, game.artAppId]);
  if (game.source!=='steam'&&!game.artAppId||(game.originalName && !game.artwork?.logo) || failed) return <h1 className={`game-title ${className}`}>{cleanName(game.name)}</h1>;
  return (
    <img
      key={game.id}
      className={`game-logo ${className}`}
      src={img(game, 'logo')}
      alt={game.name}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

// ---------------- Toasts ----------------
export interface ToastMsg {
  id: number;
  text: string;
  tone?: 'info' | 'ok' | 'warn';
}

/** `children` é o cartão fixo do canto: os avisos ficam em cima dele, nunca por cima. */
export function Toasts({ items, children }: { items: ToastMsg[]; children?: ReactNode }) {
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone ?? 'info'}`}>
          {t.text}
        </div>
      ))}
      {children}
    </div>
  );
}
