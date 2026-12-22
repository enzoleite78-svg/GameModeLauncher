import { useState } from 'react';
import type { Avatar, Profile } from '../../shared/types';
import { avatarIcons, avatarIndex } from '../../shared/avatars';
import { setAvatarVersion, useAvatarVersion } from '../lib/avatar';
import { focusByKey } from '../lib/nav';
import { catalogReadOnly } from '../lib/store';
import { AvatarCreator, AvatarIcons } from './AvatarCreator';
import { AvatarImage } from './Header';
import { hoverFocus } from './ui';

/** Seletor único de avatar (onboarding, Configurações e painel de perfil). */
export function AvatarPicker({ value, choose, profile, down, toast }: {
  value: Avatar; choose: (a: Avatar) => void | Promise<void>; profile: Profile | null; down?: string;
  toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void;
}) {
  const version = useAvatarVersion();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'icons' | 'create'>();
  const options: Avatar[] = ['steam', ...(avatarIndex(value) >= 0 ? [value] : []), ...(version ? ['custom' as const] : [])];

  function closeDialog(key: string) {
    setDialog(undefined);
    requestAnimationFrame(() => focusByKey(key, false));
  }
  async function pick(a: Avatar) {
    if (busy) return;
    setBusy(true);
    try { await choose(a); } finally { setBusy(false); }
  }
  /** Imagem importada ou criada: grava, troca a versão e passa a usar. */
  async function own(get: () => Promise<string | null>, message: string) {
    if (busy) return false;
    setBusy(true);
    try {
      const file = await get();
      if (!file) return false;
      setAvatarVersion(file);
      await choose('custom');
      toast(message, 'ok');
      return true;
    } catch (err) {
      const text = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
      toast(/8 MB|PNG/.test(text) ? text : 'Não foi possível usar essa imagem.', 'warn');
      return false;
    } finally { setBusy(false); }
  }

  const action = (key: string, icon: string, label: string, run: () => void, locked = false) =>
    <button data-nav data-nav-key={key} data-nav-down={down} data-nav-group="portraits" disabled={locked} onMouseEnter={hoverFocus} onClick={run}>
      <div className="avatar avatar-upload"><span>{icon}</span></div>{label}
    </button>;

  return (
    <><div className="portraits">
      {options.map(id => (
        <button key={id} data-nav data-nav-key={`pick-${id}`} data-nav-down={down} data-nav-group="portraits"
          aria-pressed={value === id} onMouseEnter={hoverFocus} onClick={() => pick(id)}>
          <div className="avatar"><AvatarImage avatar={id} profile={profile} /></div>
          {id === 'steam' ? profile?.name || 'Jogador' : id === 'custom' ? 'Minha imagem' : avatarIcons[avatarIndex(id)]}
        </button>
      ))}
      {action('pick-icons', '☺', 'Ícones', () => setDialog('icons'))}
      {action('pick-create', '✎', 'Criar', () => setDialog('create'), catalogReadOnly)}
      {action('pick-upload', '＋', busy && !dialog ? 'Abrindo…' : 'Importar', () => void own(() => window.api.importAvatar(), 'Imagem do avatar atualizada.'), catalogReadOnly)}
    </div>
      {dialog === 'icons' && <AvatarIcons value={value} close={() => closeDialog('pick-icons')} choose={a => { void pick(a).then(() => closeDialog('pick-' + a)); }} />}
      {dialog === 'create' && <AvatarCreator name={profile?.name ?? 'Jogador'} close={() => closeDialog('pick-create')} save={async bytes => {
        const ok = await own(() => window.api.createAvatar(bytes), 'Avatar criado.');
        if (ok) closeDialog('pick-custom');
        return ok;
      }} />}
    </>
  );
}
