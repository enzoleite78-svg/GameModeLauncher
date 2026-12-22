import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Avatar } from '../../shared/types';
import { avatarIcons, avatarIndex, iconAvatar } from '../../shared/avatars';
import { BACKGROUNDS, FRAMES, INKS, PATTERNS, SIZES, SYMBOLS, drawAvatar, randomAvatar, type AvatarSpec } from '../lib/avatarArt';
import { AvatarImage } from './Header';
import { Modal, nav } from './Modal';

/** Os 50 ícones prontos. */
export function AvatarIcons({ value, choose, close }: { value: Avatar; choose: (a: Avatar) => void; close: () => void }) {
  return <Modal initial={'avatar-icon-' + Math.max(0, avatarIndex(value))} close={close}>
    <div className="avatar-icons">
      <h2 id="folder-title">Escolha um ícone</h2>
      <div>{avatarIcons.map((name, i) => <button key={name} {...nav('avatar-icon-' + i)} aria-pressed={avatarIndex(value) === i} onClick={() => choose(iconAvatar(i))}>
        <div className="avatar"><AvatarImage avatar={iconAvatar(i)} profile={null} /></div>{name}
      </button>)}</div>
      <footer><button {...nav('avatar-icons-close')} onClick={close}>Voltar</button></footer>
    </div>
  </Modal>;
}

let last: AvatarSpec = { symbol: '🚀', background: 0, pattern: 'espaco', frame: 'anel', ink: 'cor', size: 'm' };

/** Monta um avatar com símbolo, fundo e moldura. A imagem é gravada como as importadas. */
export function AvatarCreator({ name, save, close }: { name: string; save: (bytes: Uint8Array) => Promise<boolean>; close: () => void }) {
  const [spec, setSpec] = useState(last);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const initial = [...name.trim()][0]?.toUpperCase() ?? 'J';
  useEffect(() => { last = spec; drawAvatar(canvas.current!, spec, initial); }, [spec, initial]);
  const set = (patch: Partial<AvatarSpec>) => setSpec(s => ({ ...s, ...patch }));

  async function apply() {
    if (busy) return;
    setBusy(true);
    const blob = await new Promise<Blob | null>(done => canvas.current!.toBlob(done, 'image/png'));
    if (!blob || !await save(new Uint8Array(await blob.arrayBuffer()))) setBusy(false);
  }
  const chips = <K extends 'pattern' | 'frame' | 'ink' | 'size'>(title: string, k: K, names: Record<AvatarSpec[K], string>): ReactNode =>
    <section><h3>{title}</h3><div className="avatar-chips">{(Object.keys(names) as AvatarSpec[K][]).map(v =>
      <button key={v} {...nav(`avatar-${k}-${v}`)} aria-pressed={spec[k] === v} onClick={() => set({ [k]: v } as Partial<AvatarSpec>)}>{names[v]}</button>)}</div></section>;

  return <Modal initial={'avatar-symbol-' + Math.max(0, SYMBOLS.indexOf(spec.symbol as typeof SYMBOLS[number]))} close={close}>
    <div className="avatar-creator">
      <h2 id="folder-title">Criar avatar</h2>
      <aside>
        <canvas ref={canvas} width={512} height={512} aria-label="Prévia do avatar" />
        <button {...nav('avatar-random')} onClick={() => setSpec(randomAvatar())}>Surpreenda-me</button>
        <button {...nav('avatar-create')} className="folder-primary" aria-disabled={busy} onClick={apply}>{busy ? 'Salvando…' : 'Usar este avatar'}</button>
        <button {...nav('avatar-create-close')} onClick={close}>Voltar</button>
      </aside>
      <div className="avatar-options">
        <section><h3>Símbolo</h3><div className="avatar-symbols">{SYMBOLS.map((s, i) =>
          <button key={s} {...nav('avatar-symbol-' + i)} aria-label={s === 'A' ? 'Inicial do nome' : s} aria-pressed={spec.symbol === s} onClick={() => set({ symbol: s })}>{s === 'A' ? initial : s}</button>)}</div></section>
        <section><h3>Cor do fundo</h3><div className="avatar-colors">{BACKGROUNDS.map(([a, b], i) =>
          <button key={a} {...nav('avatar-bg-' + i)} aria-label={'Cor ' + (i + 1)} aria-pressed={spec.background === i} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} onClick={() => set({ background: i })} />)}</div></section>
        {chips('Fundo', 'pattern', PATTERNS)}
        {chips('Moldura', 'frame', FRAMES)}
        {chips('Cor do símbolo', 'ink', INKS)}
        {chips('Tamanho', 'size', SIZES)}
      </div>
    </div>
  </Modal>;
}
