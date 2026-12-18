import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { withoutFolder, type Collection, type Collections, type Folder } from '../../shared/collections';
import type { Game } from '../../shared/types';
import { img } from '../lib/format';
import { getDevice, onAction } from '../lib/input';
import { enterScreen, focusByKey } from '../lib/nav';
import { hoverFocus } from './ui';

interface FolderContext {
  data: Collections;
  folders: Folder[];
  save: (next: Collections) => Promise<void>;
}
export const Folders = createContext<FolderContext | null>(null);
const useFolders = () => useContext(Folders)!;
const nav = (key: string) => ({ 'data-nav': '', 'data-nav-key': key, onMouseEnter: hoverFocus });
const palette = ['#147e92', '#3465d9', '#794acf', '#bf407c', '#ce4848', '#c07522', '#208759', '#43506b'];

function Preview({ folder }: { folder: Folder }) {
  const alpha = Math.round(folder.opacity * 2.55).toString(16).padStart(2, '0');
  return <span className="folder-art" style={{ backgroundColor: folder.color + alpha,
    backdropFilter: folder.opacity < 100 ? 'blur(22px)' : undefined }}>
    {[0, 1, 2, 3].map(i => {
      const game = folder.games[i];
      return <span key={i}>{game && <img key={game.id} src={img(game, 'capsule')} alt="" loading="lazy"
        onError={e => { e.currentTarget.hidden = true; }} />}</span>;
    })}
  </span>;
}

export function FolderCard({ folder, open, home, up }: {
  folder: Folder; open: (id: string) => void; home?: boolean; up?: string;
}) {
  const { data } = useFolders();
  const count = folder.games.length;
  return <button className="folder-card" {...nav('folder-' + folder.id)} data-nav-up={up}
    data-nav-group={home ? 'home-pinned' : 'folders'} onClick={() => open(folder.id)}
    style={{ '--glow': folder.color } as CSSProperties}>
    <Preview folder={folder} />
    <strong>{folder.name}</strong>
    <small>{count} {count === 1 ? 'jogo' : 'jogos'}{!home && data.pinned.includes(folder.id) && ' · Fixada'}</small>
  </button>;
}

export function FolderList({ open, back }: { open: (id: string) => void; back: () => void }) {
  const { folders } = useFolders();
  const [create, setCreate] = useState(false);
  useLayoutEffect(() => enterScreen('folders', 'folder-smart:installed'), []);
  return <div className="screen library scroll folder-list">
    <div className="lib-head folder-head">
      <h1>Coleções</h1>
      <button className="btn-ghost" {...nav('folders-back')} onClick={back}>Voltar</button>
      <button className="btn-ghost folder-primary" {...nav('folder-new')} onClick={() => setCreate(true)}>＋ Nova coleção</button>
    </div>
    {['Automáticas', 'Minhas coleções'].map((title, i) => {
      const items = folders.filter(f => f.id.startsWith('smart:') === (i === 0));
      return <section key={title}>
        <h2>{title}</h2>
        <div className="folder-grid">
          {items.map(f => <FolderCard key={f.id} folder={f} open={open} />)}
          {i === 1 && <button className="folder-add" {...nav('folder-add')} onClick={() => setCreate(true)}>
            <span>＋</span>Nova coleção</button>}
        </div>
      </section>;
    })}
    {create && <Editor close={() => setCreate(false)} />}
  </div>;
}

export function FolderActions({ folder, back }: { folder: Folder; back: () => void }) {
  const { data, save } = useFolders();
  const [edit, setEdit] = useState(false);
  const [error, setError] = useState(false);
  const pinned = data.pinned.includes(folder.id);
  const manual = data.folders.find(f => f.id === folder.id);
  return <>
    <button className="btn-ghost" {...nav('folder-back')} onClick={back}>Voltar</button>
    <button className="btn-ghost" {...nav('folder-pin')} onClick={async () => {
      setError(false);
      const ids = pinned ? data.pinned.filter(id => id !== folder.id) : [...data.pinned, folder.id];
      try { await save({ ...data, pinned: ids }); } catch { setError(true); }
    }}>{pinned ? 'Desafixar do Início' : 'Fixar no Início'}</button>
    {error && <span role="alert">Falha ao salvar.</span>}
    {manual && <button className="btn-ghost" {...nav('folder-edit')} onClick={() => setEdit(true)}>Editar coleção</button>}
    {edit && <Editor existing={manual} close={() => setEdit(false)} deleted={back} />}
  </>;
}

function Modal({ children, close, initial }: { children: ReactNode; close: () => void; initial: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => { focusByKey(initial, false); }, [initial]);
  useLayoutEffect(() => onAction(action => {
    if (action === 'back') close();
    return ['back', 'lb', 'rb', 'select', 'y', 'x', 'start'].includes(action);
  }), [close]);
  return <dialog ref={ref} data-nav-layer className="folder-dialog" aria-labelledby="folder-title"
    onCancel={e => { e.preventDefault(); close(); }}>{children}</dialog>;
}

export function Membership({ game, close }: { game: Game; close: () => void }) {
  const { data, save } = useFolders();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(false);
  if (creating) return <Editor game={game} close={() => setCreating(false)} />;
  return <Modal close={close} initial={data.folders.length ? 'member-0' : 'member-new'}>
    <h2 id="folder-title">Minhas coleções</h2>
    <p>{game.name}</p>
    <div className="membership">
      {data.folders.map((f, i) => {
        const added = f.gameIds.includes(game.id);
        return <button key={f.id} {...nav('member-' + i)} aria-pressed={added} onClick={async () => {
          setError(false);
          const gameIds = added ? f.gameIds.filter(id => id !== game.id) : [...f.gameIds, game.id];
          try { await save({ ...data, folders: data.folders.map(item => item === f ? { ...f, gameIds } : item) }); }
          catch { setError(true); }
        }}><i style={{ background: f.color }} /><strong>{f.name}</strong>{added ? '✓ Remover' : '＋ Adicionar'}</button>;
      })}
    </div>
    {error && <p role="alert">Não foi possível salvar as coleções.</p>}
    <footer>
      <button {...nav('member-new')} onClick={() => setCreating(true)}>＋ Nova coleção</button>
      <button {...nav('member-done')} className="folder-primary" onClick={close}>Concluir</button>
    </footer>
  </Modal>;
}

function Editor({ existing, close, deleted, game }: {
  existing?: Collection; close: () => void; deleted?: () => void; game?: Game;
}) {
  const { data, folders, save } = useFolders();
  const [name, setName] = useState(existing?.name ?? '');
  const [hex, setHex] = useState((existing?.color ?? palette[0]).slice(1));
  const [opacity, setOpacity] = useState(existing?.opacity ?? 60);
  const [pad, setPad] = useState<'name' | 'hex'>();
  const openPad = (field: 'name' | 'hex') => {
    if (getDevice() !== 'mouse' && getDevice() !== 'keyboard') setPad(field);
  };
  const [upper, setUpper] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const validColor = /^[0-9a-f]{6}$/i.test(hex);
  const color = validColor ? '#' + hex : palette[0];
  const preview = folders.find(f => f.id === existing?.id)?.games ?? (game ? [game] : []);
  const cancel = () => {
    if (busy) return;
    if (pad) setPad(undefined);
    else if (confirm) setConfirm(false);
    else close();
  };
  async function submit() {
    if (busy) return;
    if (!confirm && (!name.trim() || !validColor)) {
      setError(!name.trim() ? 'Digite o nome da coleção.' : 'Use seis dígitos hexadecimais na cor.');
      return;
    }
    setBusy(true);
    const folder = { id: existing?.id ?? 'folder:' + crypto.randomUUID(), name: name.trim(), color, opacity,
      gameIds: existing?.gameIds ?? (game ? [game.id] : []) };
    try {
      await save(confirm ? withoutFolder(data, folder.id) : { ...data, folders: existing
        ? data.folders.map(f => f.id === folder.id ? folder : f) : [...data.folders, folder] });
      close();
      if (confirm) deleted?.();
      else if (!game && !existing) requestAnimationFrame(() => focusByKey('folder-' + folder.id));
    } catch {
      setBusy(false);
      setError('Não foi possível salvar a coleção.');
    }
  }
  const value = pad === 'hex' ? hex : name;
  const change = (text: string) => pad === 'hex' ? setHex(text.slice(0, 6)) : setName(text.slice(0, 48));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÁÀÂÃÉÊÍÓÔÕÚÜÇ';
  return <Modal close={cancel} initial={confirm ? 'cancel-delete' : pad ? 'key-0' : 'folder-name'}>
    <h2 id="folder-title">{confirm ? 'Excluir coleção?' : existing ? 'Editar coleção' : 'Nova coleção'}</h2>
    {confirm ? <>
      <p>Excluir “{existing?.name}”? Todos os jogos continuarão na Biblioteca.</p>
      <footer>
        <button {...nav('cancel-delete')} onClick={cancel}>Cancelar</button>
        <button {...nav('confirm-delete')} className="danger" onClick={submit}>Excluir coleção</button>
      </footer>
    </> : pad ? <>
      <p>{pad === 'hex' ? '#' : ''}{value || 'Digite o nome'}</p>
      <div className="folder-keys">
        {[...(pad === 'hex' ? '0123456789ABCDEF' : (upper ? letters : letters.toLowerCase()) + '0123456789-_.')].map((c, i) =>
          <button key={i} {...nav('key-' + i)} onClick={() => change(value + c)}>{c}</button>)}
      </div>
      <footer>
        {pad === 'name' && <><button {...nav('shift')} onClick={() => setUpper(!upper)}>Aa</button>
          <button {...nav('space')} onClick={() => change(value + ' ')}>Espaço</button></>}
        <button {...nav('erase')} onClick={() => change([...value].slice(0, -1).join(''))}>Apagar</button>
        <button {...nav('clear')} onClick={() => change('')}>Limpar</button>
        <button {...nav('done')} className="folder-primary" onClick={cancel}>Pronto</button>
      </footer>
    </> : <>
      <div className="folder-form">
        <div>
          <label htmlFor="folder-name">Nome</label>
          <div><input id="folder-name" {...nav('folder-name')} maxLength={48} value={name} placeholder="Nome da coleção"
            onChange={e => setName(e.target.value)} onClick={() => openPad('name')} data-nav-down="name-pad" />
            <button {...nav('name-pad')} data-nav-up="folder-name" onClick={() => setPad('name')}>Teclado</button></div>
          <label htmlFor="folder-color">Cor da pasta</label>
          <div className="palette">{palette.map((c, i) => <button key={c} {...nav('color-' + i)}
            aria-label={c} style={{ background: c }} onClick={() => setHex(c.slice(1))}>{c === color.toLowerCase() && '✓'}</button>)}</div>
          <div>#<input id="folder-color" {...nav('folder-color')} value={hex} maxLength={6}
            onClick={() => openPad('hex')} onChange={e => setHex(e.target.value.replace('#', ''))} data-nav-down="color-pad" />
            <button {...nav('color-pad')} data-nav-up="folder-color" onClick={() => setPad('hex')}>Teclado</button></div>
          <div>
            <button {...nav('glass')} onClick={() => setOpacity(opacity === 100 ? 60 : 100)}>{opacity === 100 ? 'Sólida' : 'Vidro'}</button>
            <button {...nav('less')} aria-label="Diminuir opacidade" onClick={() => setOpacity(Math.max(0, opacity - 5))}>−</button>
            <b>{opacity}%</b>
            <button {...nav('more')} aria-label="Aumentar opacidade" onClick={() => setOpacity(Math.min(100, opacity + 5))}>＋</button>
          </div>
        </div>
        <Preview folder={{ id: '', color, opacity, name, games: preview }} />
      </div>
      {game && <p>Ao criar, você adiciona {game.name} à coleção.</p>}
      <footer>
        {existing && <button {...nav('delete')} className="danger" onClick={() => setConfirm(true)}>Excluir</button>}
        <button {...nav('cancel')} onClick={cancel}>Cancelar</button>
        <button {...nav('save')} className="folder-primary" onClick={submit}>{existing ? 'Salvar' : 'Criar coleção'}</button>
      </footer>
    </>}
    {error && <p role="alert">{error}</p>}
  </Modal>;
}

