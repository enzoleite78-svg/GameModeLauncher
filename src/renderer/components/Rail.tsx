// Barra lateral do layout Vitrine (v1.4): os mesmos destinos e chaves de foco do topo clássico, em coluna.
import type { Avatar, Game, Profile } from '../../shared/types';
import { cleanName } from '../lib/format';
import { nav } from './Modal';
import { AvatarImage, PAD_LABEL, type Mode } from './Header';
import { Clock, Glyph, useDevice } from './ui';

const icons = {
  home: 'M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z',
  library: 'M4 5h4v14H4zM10 5h4v14h-4zM16.2 5.6l3.6-.8 2 13.6-3.7.8z',
  details: 'M4 5h16v14H4zM8 9h8M8 12h8M8 15h5',
  discord: 'M8 7c2.6-1 5.4-1 8 0 2 3 3 6.400 2.800 9.600-1.200.9-2.300 1.400-3.500 1.700l-.9-1.600a9 9 0 0 1-4.800 0l-.9 1.600c-1.200-.3-2.300-.8-3.500-1.700C5 13.400 6 10 8 7ZM9.600 13.200h.01M14.400 13.200h.01',
  games: 'M7 7h10a4.500 4.500 0 0 1 4.400 5.500l-.8 3.400a2.200 2.200 0 0 1-3.800.9L15 15H9l-1.800 1.800a2.200 2.200 0 0 1-3.800-.9l-.8-3.400A4.500 4.500 0 0 1 7 7ZM8 9.500v3M6.500 11h3M16 11h.01M18 9.500h.01',
  museum: 'M3 20h18M5 20V9M10 20V9M14 20V9M19 20V9M3 9l9-5 9 5z',
  consoles: 'M3 8h18v9H3zM7 12.500h3M8.500 11v3M15 12.500h.01M17.500 12.500h.01',
  news: 'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20a2 2 0 0 0 4 0',
  stats: 'M5 20v-7M12 20V4M19 20v-11',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M18.400 5.600l-2.100 2.100M7.700 16.300l-2.100 2.100',
} as const;
type IconId = keyof typeof icons;

export interface RailItem { key: string; icon: IconId; label: string; active?: boolean; run: () => void }

export function Rail({ avatar, profile, running, mode, items, tools, onMode, onProfile, onMenu, call }: {
  avatar: Avatar; profile: Profile | null; running: Game | null; mode: Mode; items: RailItem[]; tools: RailItem[];
  onMode: (m: Mode) => void; onProfile: () => void; onMenu: () => void; call?: () => void;
}) {
  const device = useDevice();
  const order = ['profile', 'mode-pc', 'mode-retro', ...items.map(i => i.key), ...tools.map(i => i.key), 'tab-menu'];
  // Coluna: cima e baixo seguem a ordem; direita entra na tela.
  const link = (key: string) => {
    const i = order.indexOf(key);
    return { ...nav(key), 'data-nav-group': 'topnav', 'data-nav-up': order[i - 1], 'data-nav-down': order[i + 1] };
  };
  const entry = (item: RailItem) => <button key={item.key} {...link(item.key)} className="rail-item" aria-label={item.label} aria-current={item.active ? 'page' : undefined} onClick={item.run}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[item.icon]} /></svg><span>{item.label}</span>
  </button>;
  return <>
    <aside className="rail" aria-label="Navegação">
      <button {...link('profile')} className="rail-profile" aria-label={'Perfil de ' + (profile?.name ?? 'Jogador')} onClick={onProfile}>
        <div className={'avatar' + (running ? ' avatar-playing' : '')}><AvatarImage avatar={avatar} profile={profile} /><i className="avatar-dot" /></div>
        <span>{profile?.name ?? 'Jogador'}{running && <small>Jogando {cleanName(running.name)}</small>}</span>
      </button>
      <div className="rail-modes">
        {(['pc', 'retro'] as Mode[]).map(m => <button key={m} {...link('mode-' + m)} aria-pressed={mode === m} onClick={() => onMode(m)}>{m === 'pc' ? 'PC' : 'Retrô'}</button>)}
      </div>
      <nav>{items.map(entry)}</nav>
      <hr />
      <nav>{tools.map(entry)}</nav>
      <button {...link('tab-menu')} className="rail-menu" onClick={onMenu}>Menu</button>
    </aside>
    <div className="status-pill">
      {call && <button {...nav('discord-call')} data-nav-group="topnav" onClick={call}>Em chamada</button>}
      {device !== 'keyboard' && device !== 'mouse' && <span title={PAD_LABEL[device]}><Glyph action="accept" /></span>}
      <Clock />
    </div>
  </>;
}
