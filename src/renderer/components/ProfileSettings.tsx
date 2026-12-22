import { useEffect, useState } from 'react';
import { cleanProfileName, MAIN_PROFILE, PROFILE_LIMIT, type PersonProfile, type ProfilesState } from '../../shared/profiles';
import { focusByKey } from '../lib/nav';
import { Modal, nav, TextPad } from './Modal';

const reason = (err: unknown, fallback: string) => {
  const text = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
  return text && text.length < 120 ? text : fallback;
};
const hue = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 190);

type Editing = { id?: string; name: string; steam: string; retro: boolean };

/** Perfis de pessoas: cada um com biblioteca, amigos, conquistas, chaves e Discord próprios. */
export function ProfileSettings() {
  const [state, setState] = useState<ProfilesState>();
  const [open, setOpen] = useState<PersonProfile>();
  const [edit, setEdit] = useState<Editing>();
  const [typing, setTyping] = useState(false);
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { void window.api.profiles().then(setState).catch(() => setError('Não foi possível ler os perfis.')); }, []);

  const steamName = (choice: string) => choice === 'auto' ? 'Última conta conectada na Steam' : choice === 'none' ? 'Sem conta Steam'
    : state?.accounts.find(a => a.id === choice)?.name ?? 'Conta que saiu deste PC';
  const choices = ['auto', ...(state?.accounts.map(a => a.id) ?? []), 'none'];
  function close() {
    if (busy) return;
    const key = open ? 'person-' + open.id : edit?.id ? 'person-' + edit.id : 'person-new';
    setOpen(undefined); setEdit(undefined); setTyping(false); setRemove(false); setError('');
    requestAnimationFrame(() => focusByKey(key, false));
  }
  async function run(work: () => Promise<ProfilesState | void>, fallback: string) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const next = await work();
      if (next) { setState(next); setOpen(undefined); setEdit(undefined); setTyping(false); setRemove(false);
        requestAnimationFrame(() => focusByKey('person-new', false)); }
    } catch (err) { setError(reason(err, fallback)); }
    finally { setBusy(false); }
  }
  const cycle = () => setEdit(e => e && ({ ...e, steam: choices[(choices.indexOf(e.steam) + 1) % choices.length] }));

  return <>
    <div className="person-list">
      {state?.list.map(p => <button key={p.id} className="person" {...nav('person-' + p.id)} aria-pressed={p.id === state.active} onClick={() => setOpen(p)}>
        <i style={{ background: `hsl(${hue(p.id)} 62% 46%)` }}>{[...p.name][0]?.toLocaleUpperCase('pt-BR')}</i>
        <strong>{p.name}</strong><small>{p.id === state.active ? 'Em uso' : steamName(p.steam)}</small>
      </button>)}
      {state && state.list.length < PROFILE_LIMIT && <button className="person" {...nav('person-new')}
        onClick={() => setEdit({ name: '', steam: state.accounts.length ? 'auto' : 'none', retro: true })}>
        <i className="person-add">+</i><strong>Novo perfil</strong><small>Para outra pessoa</small></button>}
    </div>
    {error && !open && !edit && <p role="alert">{error}</p>}
    {open && <Modal close={close} initial={remove ? 'person-keep' : open.id === state?.active ? 'person-edit' : 'person-switch'}>
      <h2 id="folder-title">{remove ? `Remover “${open.name}”?` : open.name}</h2>
      <p>{remove ? 'As configurações, o histórico e as chaves deste perfil vão para a Lixeira do Windows.' : `Conta Steam: ${steamName(open.steam)}`}</p>
      {error && <p role="alert">{error}</p>}
      <footer className="person-actions">{remove ? <>
        <button {...nav('person-keep')} disabled={busy} onClick={() => setRemove(false)}>Cancelar</button>
        <button className="danger" {...nav('person-remove-confirm')} disabled={busy}
          onClick={() => run(() => window.api.removeProfile(open.id), 'Não foi possível remover o perfil.')}>Mover para a Lixeira</button>
      </> : <>
        {open.id !== MAIN_PROFILE && open.id !== state?.active && <button {...nav('person-remove')} onClick={() => setRemove(true)}>Remover</button>}
        <button {...nav('person-edit')} onClick={() => { setOpen(undefined); setEdit({ id: open.id, name: open.name, steam: open.steam, retro: false }); }}>Editar</button>
        {open.id !== state?.active && <button className="folder-primary" {...nav('person-switch')} disabled={busy}
          onClick={() => run(() => window.api.switchProfile(open.id), 'Não foi possível trocar de perfil.')}>{busy ? 'Reiniciando…' : 'Entrar neste perfil'}</button>}
        <button {...nav('person-close')} onClick={close}>Voltar</button>
      </>}</footer>
    </Modal>}
    {edit && <Modal close={typing ? () => setTyping(false) : close} initial={typing ? 'key-0' : 'person-name'}>
      <h2 id="folder-title">{typing ? 'Nome do perfil' : edit.id ? 'Editar perfil' : 'Novo perfil'}</h2>
      {typing ? <TextPad pad="name" value={edit.name} change={v => setEdit(e => e && ({ ...e, name: v.slice(0, 32) }))} cancel={() => setTyping(false)} /> : <>
        {!edit.id && <p>Começa do zero: sem os seus amigos, conquistas, horas, chaves ou login do Discord.</p>}
        <button className="system-row" {...nav('person-name')} onClick={() => setTyping(true)}>Nome <b>{edit.name || 'Digitar'}</b></button>
        <button className="system-row" {...nav('person-steam')} onClick={cycle}>Conta Steam <b>‹ {steamName(edit.steam)} ›</b></button>
        {!edit.id && <button className="system-row" {...nav('person-retro')} role="switch" aria-checked={edit.retro}
          onClick={() => setEdit({ ...edit, retro: !edit.retro })}>Aproveitar pastas e emuladores do Retrô <b>{edit.retro ? 'Sim' : 'Não'}</b></button>}
        <p>Os jogos da Steam abrem na conta que estiver conectada no aplicativo da Steam.</p>
        {error && <p role="alert">{error}</p>}
        <footer><button {...nav('person-cancel')} disabled={busy} onClick={close}>Cancelar</button>
          <button className="folder-primary" {...nav('person-save')} disabled={busy || !cleanProfileName(edit.name)}
            onClick={() => run(() => edit.id ? window.api.editProfile(edit.id, { name: edit.name, steam: edit.steam })
              : window.api.createProfile({ name: edit.name, steam: edit.steam }, edit.retro), 'Não foi possível salvar o perfil.')}>{busy ? 'Salvando…' : 'Salvar'}</button></footer>
      </>}
    </Modal>}
  </>;
}
