import { useState } from 'react';
import type { Game, Profile } from '../../shared/types';
import { cleanName } from '../lib/format';
import { Clock, hoverFocus, useDevice } from './ui';

export type Mode = 'pc' | 'retro';
export type Tab = 'home' | 'library';

const PAD_LABEL: Record<string, string> = {
  xbox: 'Controle Xbox',
  playstation: 'Controle PlayStation',
  nintendo: 'Controle Nintendo',
};

export function Header({
  profile,
  mode,
  tab,
  running,
  onMode,
  onTab,
}: {
  profile: Profile | null;
  mode: Mode;
  tab: Tab | null;
  running: Game | null;
  onMode: (m: Mode) => void;
  onTab: (t: Tab) => void;
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const device = useDevice();
  const name = profile?.name ?? 'Jogador';

  return (
    <header className="topbar">
      <div className="profile">
        <div className={`avatar${running ? ' avatar-playing' : ''}`}>
          {profile?.hasAvatar && !avatarFailed ? (
            <img src="gameimg://avatar/self" draggable={false} onError={() => setAvatarFailed(true)} />
          ) : (
            <span>{name[0]?.toUpperCase()}</span>
          )}
          <i className="avatar-dot" />
        </div>
        <div className="profile-text">
          <strong>{name}</strong>
          <span className={running ? 'status-playing' : 'status-online'}>
            {running ? `Jogando: ${cleanName(running.name)}` : 'online'}
          </span>
        </div>
      </div>

      <nav className="topnav glass">
        <div className={`mode-switch mode-${mode}`}>
          <i className="mode-indicator" />
          {(['pc', 'retro'] as Mode[]).map((m) => (
            <button
              key={m}
              data-nav
              data-nav-group="topnav"
              data-nav-key={`mode-${m}`}
              className={mode === m ? 'active' : ''}
              onClick={() => onMode(m)}
              onMouseEnter={hoverFocus}
            >
              {m === 'pc' ? 'PC' : 'RETRÔ'}
            </button>
          ))}
        </div>
        {mode === 'pc' && (
          <>
            <span className="topnav-sep" />
            {(
              [
                ['home', 'Início'],
                ['library', 'Biblioteca'],
              ] as [Tab, string][]
            ).map(([t, label]) => (
              <button
                key={t}
                data-nav
                data-nav-group="topnav"
                data-nav-key={`tab-${t}`}
                className={`tab${tab === t ? ' active' : ''}`}
                onClick={() => onTab(t)}
                onMouseEnter={hoverFocus}
              >
                {label}
              </button>
            ))}
          </>
        )}
      </nav>

      <div className="status">
        {device !== 'keyboard' && device !== 'mouse' && (
          <span className="pad-indicator" title={PAD_LABEL[device]}>
            <svg viewBox="0 0 24 24" width="1.4em" height="1.4em" aria-hidden>
              <path
                fill="currentColor"
                d="M7.5 6h9a5.5 5.5 0 0 1 5.4 6.5l-.9 4.7a2.6 2.6 0 0 1-4.5 1.2L14.3 16H9.7l-2.2 2.4A2.6 2.6 0 0 1 3 17.2l-.9-4.7A5.5 5.5 0 0 1 7.5 6Zm-.5 3v1.5H5.5V12H7v1.5h1.5V12H10v-1.5H8.5V9H7Zm9.3.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm-2 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"
              />
            </svg>
          </span>
        )}
        <Clock />
      </div>
    </header>
  );
}
