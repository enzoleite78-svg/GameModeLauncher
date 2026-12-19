import { useState } from 'react';
import type { Avatar, Profile } from '../../shared/types';
import { setAvatarVersion, useAvatarVersion } from '../lib/avatar';
import { catalogReadOnly } from '../lib/store';
import { AvatarImage } from './Header';
import { hoverFocus } from './ui';

const LABEL: Record<Exclude<Avatar, 'steam'>, string> = { planet: 'Órbita', bolt: 'Raio', custom: 'Minha imagem' };

/** Seletor único de avatar (onboarding, Configurações e painel de perfil). */
export function AvatarPicker({ value, choose, profile, down, toast }: {
  value: Avatar; choose: (a: Avatar) => void | Promise<void>; profile: Profile | null; down?: string;
  toast: (text: string, tone?: 'info' | 'ok' | 'warn') => void;
}) {
  const version = useAvatarVersion();
  const [busy, setBusy] = useState(false);
  const options: Avatar[] = ['steam', 'planet', 'bolt', ...(version ? ['custom' as const] : [])];

  async function pick(a: Avatar) {
    if (busy) return;
    setBusy(true);
    try { await choose(a); } finally { setBusy(false); }
  }
  async function upload() {
    if (busy) return;
    setBusy(true);
    try {
      const file = await window.api.importAvatar();
      if (file) {
        setAvatarVersion(file);
        await choose('custom');
        toast('Imagem do avatar atualizada.', 'ok');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
      toast(/8 MB|PNG/.test(message) ? message : 'Não foi possível usar essa imagem.', 'warn');
    } finally { setBusy(false); }
  }

  return (
    <div className="portraits">
      {options.map(id => (
        <button key={id} data-nav data-nav-key={`pick-${id}`} data-nav-down={down} data-nav-group="portraits"
          aria-pressed={value === id} onMouseEnter={hoverFocus} onClick={() => pick(id)}>
          <div className="avatar"><AvatarImage avatar={id} profile={profile} /></div>
          {id === 'steam' ? profile?.name || 'Jogador' : LABEL[id]}
        </button>
      ))}
      <button data-nav data-nav-key="pick-upload" data-nav-down={down} data-nav-group="portraits" disabled={catalogReadOnly}
        onMouseEnter={hoverFocus} onClick={upload}>
        <div className="avatar avatar-upload"><span>＋</span></div>
        {busy ? 'Abrindo…' : version ? 'Trocar' : 'Importar'}
      </button>
    </div>
  );
}
