// Jogos de fora da Steam (v1.6): escolher um programa do PC, dar nome e, depois, trocar capa e argumentos.
import { useEffect, useMemo, useState } from 'react';
import type { AddCandidate, LocalDetails } from '../../shared/localGames';
import type { Game } from '../../shared/types';
import { getDevice } from '../lib/input';
import { focusByKey } from '../lib/nav';
import { ipcMessage } from '../lib/retro';
import { sfx } from '../lib/sound';
import { Modal, nav, TextPad } from './Modal';

type Toast = (text: string, tone?: 'info' | 'ok' | 'warn') => void;
const PAGE = 60;

function Field({ id, label, value, max, open, change }: { id: string; label: string; value: string; max: number; open: () => void; change: (v: string) => void }) {
  return <label className="add-field"><span>{label}</span><div className="org-name">
    <input {...nav(id)} value={value} maxLength={max} spellCheck={false} onChange={e => change(e.target.value)}
      onClick={() => { if (!['mouse', 'keyboard'].includes(getDevice())) open(); }} />
    <button {...nav(id + '-pad')} onClick={open}>Teclado</button>
  </div></label>;
}

export function AddGame({ close, added, toast }: { close: () => void; added: (id: string) => void; toast: Toast }) {
  const [list, setList] = useState<AddCandidate[] | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<AddCandidate | null>(null);
  const [name, setName] = useState('');
  const [pad, setPad] = useState<'add-query' | 'add-name' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => { setList(null); window.api.localCandidates().then(setList, err => { setList([]); setError(ipcMessage(err, 'Não foi possível ler os programas.')); }); };
  useEffect(load, []);
  const shown = useMemo(() => {
    const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return (list ?? []).filter(c => plain(c.name).includes(plain(query.trim())));
  }, [list, query]);
  const pick = (c: AddCandidate) => { sfx.accept(); setError(''); setPicked(c); setName(c.name); };
  const browse = async () => {
    try { const c = await window.api.localPick(); if (c) pick(c); }
    catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível usar esse arquivo.')); }
  };
  const add = async () => {
    setBusy(true);
    try {
      const id = await window.api.localAdd(picked!.token, name);
      sfx.accept();
      toast(`${name.trim()} entrou na Biblioteca.`, 'ok');
      added(id);
    } catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível adicionar.')); setBusy(false); }
  };
  const cancel = () => {
    if (pad) { const back = pad; setPad(null); requestAnimationFrame(() => focusByKey(back, false)); }
    else if (picked) { setPicked(null); setError(''); }
    else close();
  };
  return <Modal initial={pad ? 'key-0' : picked ? 'add-ok' : 'add-browse'} close={cancel}>
    <h2 id="folder-title">{picked ? 'Nome do jogo' : 'Adicionar jogo de fora da Steam'}</h2>
    {pad ? <TextPad value={pad === 'add-name' ? name : query} change={v => pad === 'add-name' ? setName(v.slice(0, 120)) : setQuery(v.slice(0, 60))} cancel={cancel} />
      : picked ? <>
        <Field id="add-name" label="Como aparece na Biblioteca" value={name} max={120} change={setName} open={() => setPad('add-name')} />
        <p className="add-note">Se houver um jogo com esse mesmo nome na loja da Steam, a capa vem de lá. Você pode trocar depois.</p>
      </> : <>
        <p>Escolha um programa deste PC ou procure o arquivo do jogo.</p>
        <Field id="add-query" label="Procurar" value={query} max={60} change={setQuery} open={() => setPad('add-query')} />
        <div className="add-list">
          {shown.slice(0, PAGE).map((c, i) => <button key={c.token} {...nav('add-item-' + i)} onClick={() => pick(c)}>{c.name}</button>)}
        </div>
        <p className="add-note" role="status">{!list ? 'Procurando os programas instalados…' : !shown.length ? 'Nenhum programa com esse nome. Use Procurar arquivo.'
          : shown.length > PAGE ? `Mostrando ${PAGE} de ${shown.length}. Procure pelo nome para ver os outros.` : ''}</p>
      </>}
    {error && <p role="alert">{error}</p>}
    {!pad && <footer>
      {picked ? <>
        <button {...nav('cancel')} onClick={cancel}>Voltar</button>
        <button {...nav('add-ok')} className="folder-primary" disabled={busy || !name.trim()} onClick={add}>Adicionar</button>
      </> : <>
        <button {...nav('cancel')} onClick={close}>Cancelar</button>
        <button {...nav('add-browse')} className="folder-primary" onClick={browse}>Procurar arquivo</button>
      </>}
    </footer>}
  </Modal>;
}

export function EditLocalGame({ game, close, removed, toast }: { game: Game; close: () => void; removed: () => void; toast: Toast }) {
  const [data, setData] = useState<LocalDetails | null>(null);
  const [name, setName] = useState('');
  const [args, setArgs] = useState('');
  const [pad, setPad] = useState<'local-name' | 'local-args' | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const load = (fields = false) => window.api.localDetails(game.id).then(d => { setData(d); if (fields) { setName(d.name); setArgs(d.args); } },
    err => setError(ipcMessage(err, 'Não foi possível abrir este jogo.')));
  useEffect(() => { void load(true); }, [game.id]);
  const run = async (work: () => Promise<unknown>, done?: () => void) => {
    setError('');
    try { if (await work() === false) return; sfx.accept(); done ? done() : void load(); }
    catch (err) { sfx.error(); setError(ipcMessage(err, 'Não foi possível salvar.')); }
  };
  const cancel = () => {
    if (pad) { const back = pad; setPad(null); requestAnimationFrame(() => focusByKey(back, false)); }
    else if (asking) setAsking(false);
    else close();
  };
  if (asking) return <Modal initial="cancel" close={cancel} key="remove">
    <h2 id="folder-title">Tirar {game.name} do launcher?</h2>
    <p>O jogo continua instalado no PC. Se você o adicionar de novo, as horas voltam.</p>
    {error && <p role="alert">{error}</p>}
    <footer><button {...nav('cancel')} onClick={cancel}>Cancelar</button>
      <button {...nav('local-remove-ok')} className="danger" onClick={() => run(() => window.api.localRemove(game.id), () => { toast('Jogo tirado do launcher.', 'ok'); removed(); })}>Tirar do launcher</button></footer>
  </Modal>;
  return <Modal initial={pad ? 'key-0' : 'local-name'} close={cancel}>
    <h2 id="folder-title">Editar jogo</h2>
    {pad ? <TextPad value={pad === 'local-name' ? name : args} change={v => pad === 'local-name' ? setName(v.slice(0, 120)) : setArgs(v.slice(0, 2000))} cancel={cancel} /> : <>
      <Field id="local-name" label="Nome" value={name} max={120} change={setName} open={() => setPad('local-name')} />
      <Field id="local-args" label="Argumentos ao abrir (opcional)" value={args} max={2000} change={setArgs} open={() => setPad('local-args')} />
      <p className="add-note">{data ? data.found ? 'Arquivo: ' + data.file : `Não encontrei ${data.file}. Escolha o arquivo de novo.` : ''}</p>
      <div className="add-tools">
        <button {...nav('local-cover')} onClick={() => run(() => window.api.localCover(game.id))}>Escolher capa</button>
        {data?.cover && <button {...nav('local-cover-clear')} onClick={() => run(() => window.api.localCover(game.id, true), () => { void load(); focusByKey('local-cover', false); })}>Tirar minha capa</button>}
        <button {...nav('local-file')} onClick={() => run(() => window.api.localRelocate(game.id))}>Trocar arquivo</button>
        <button {...nav('local-remove')} className="danger" onClick={() => setAsking(true)}>Tirar do launcher</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <footer><button {...nav('cancel')} onClick={close}>Cancelar</button>
        <button {...nav('local-save')} className="folder-primary" disabled={!data || !name.trim()} onClick={() => run(() => window.api.localSave(game.id, name, args), () => { toast('Jogo atualizado.', 'ok'); close(); })}>Salvar</button></footer>
    </>}
  </Modal>;
}
