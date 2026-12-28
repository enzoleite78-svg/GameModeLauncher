import { avatarIndex } from '../../shared/avatars';
import { useState } from 'react';
import { useSettings } from '../lib/settings';
import { useDiscordState } from '../lib/discord';
import type { Avatar, Game, Profile } from '../../shared/types';
import { cleanName } from '../lib/format';
import { Clock, hoverFocus, useDevice } from './ui';
import { useAvatarVersion } from '../lib/avatar';
import { Rail, type RailItem } from './Rail';

export type Mode = 'pc' | 'retro';
/** Telas do modo Retrô alcançadas pela barra lateral. */
export type RetroPlace = 'picker' | 'museum' | 'setup';
export type Tab = 'home' | 'library' | 'details' | 'discord';

export const PAD_LABEL: Record<string, string> = {
  xbox: 'Controle Xbox',
  playstation: 'Controle PlayStation',
  nintendo: 'Controle Nintendo',
};

export function AvatarImage({ avatar, profile }: { avatar: Avatar; profile: Profile | null }) {
  const [failed, setFailed] = useState<Profile>();
  const version = useAvatarVersion();
  const [broken, setBroken] = useState<string | null>(null);
  if (avatar === 'custom') {
    return version && broken !== version
      ? <img src={'gameimg://avatar/custom?v=' + encodeURIComponent(version)} draggable={false} alt="" onError={() => setBroken(version)} />
      : <span>{profile?.name[0]?.toUpperCase() || 'J'}</span>;
  }
  if (avatar === 'steam') {
    return profile?.hasAvatar && failed !== profile
      ? <img src={'gameimg://avatar/self?player=' + (profile.steamId64 ?? '')} draggable={false} alt="" onError={() => setFailed(profile)} />
      : <span>{profile?.name[0]?.toUpperCase() || 'J'}</span>;
  }
  const i = avatarIndex(avatar);
  return <span className="portrait" style={{ backgroundPosition: `${i % 10 / 9 * 100}% ${Math.floor(i / 10) / 4 * 100}%` }} />;
}

export function Header({
  avatar,
  onSettings,
  onProfile,
  onNews,
  profile,
  mode,
  tab,
  running,
  onMode,
  onTab,
  retroView,
  onRetroView,
  onStatistics,
  onMenu,
}: {
  retroView: RetroPlace;
  onRetroView: (view: RetroPlace) => void;
  onStatistics: () => void;
  onMenu: () => void;
  avatar: Avatar;
  onSettings: () => void;
  onProfile: () => void;
  onNews: () => void;
  profile: Profile | null;
  mode: Mode;
  tab: Tab | null;
  running: Game | null;
  onMode: (m: Mode) => void;
  onTab: (t: Tab) => void;
}) {
  const device = useDevice();
  // v1.2: aba Discord e aviso de chamada em segundo plano.
  const { discordTab, pcLayout, retroLayout, menuPlace } = useSettings();
  const discordOn = discordTab && !window.api.safeMode;
  const discord = useDiscordState();
  const tabs: [Tab, string][] = [['home', 'Início'], ['library', 'Biblioteca'], ['details', 'Detalhes'], ...(discordOn ? [['discord', 'Discord'] as [Tab, string]] : [])];
  const lastTab = tabs[tabs.length - 1][0];
  const name = profile?.name ?? 'Jogador';
  if (menuPlace === 'side' && (mode === 'pc' ? pcLayout : retroLayout) === 'vitrine') return <Rail avatar={avatar} profile={profile} running={running} mode={mode}
    onMode={onMode} onProfile={onProfile} onMenu={onMenu} call={discord.background && discord.call ? () => onTab('discord') : undefined}
    items={mode === 'pc' ? tabs.map(([t, label]) => ({ key: 'tab-' + t, icon: t, label, active: tab === t, run: () => onTab(t) }))
      : ([['picker', 'games', 'Jogos'], ...(window.api.safeMode ? [] : [['museum', 'museum', 'Museu']]), ['setup', 'consoles', 'Consoles']] as [RetroPlace, RailItem['icon'], string][])
        .map(([view, icon, label]) => ({ key: 'tab-' + view, icon, label, active: retroView === view, run: () => onRetroView(view) }))}
    tools={[{ key: 'tab-news', icon: 'news', label: 'Notificações', run: onNews }, { key: 'tab-stats', icon: 'stats', label: 'Estatísticas', run: onStatistics },
      { key: 'tab-settings', icon: 'settings', label: 'Configurações', run: onSettings }]} />;

  return (
    <header className="topbar">
      <button className="profile" data-nav data-nav-key="profile" data-nav-group="topnav" data-nav-right="mode-pc"
        aria-label="Perfil" onClick={onProfile} onMouseEnter={hoverFocus}>
        <div className={`avatar${running ? ' avatar-playing' : ''}`}>
          <AvatarImage avatar={avatar} profile={profile} />
          <i className="avatar-dot" />
        </div>
        <div className="profile-text">
          <strong>{name}</strong>
          <span className={running ? 'status-playing' : 'status-online'}>
            {running ? `Jogando: ${cleanName(running.name)}` : 'online'}
          </span>
        </div>
      </button>

      <nav className="topnav glass">
        <div className={`mode-switch mode-${mode}`}>
          <i className="mode-indicator" />
          {(['pc', 'retro'] as Mode[]).map((m) => (
            <button
              key={m}
              data-nav
              data-nav-group="topnav"
              data-nav-key={`mode-${m}`}
              // Explícito: no Retrô, a barra de consoles logo abaixo ficava mais perto que o perfil.
              data-nav-left={m === 'pc' ? 'profile' : 'mode-pc'}
              data-nav-right={m === 'pc' ? 'mode-retro' : mode === 'pc' ? 'tab-home' : 'tab-news'}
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
            {tabs.map(([t, label], i) => (
              <button
                key={t}
                data-nav
                data-nav-group="topnav"
                data-nav-key={`tab-${t}`}
                data-nav-right={i < tabs.length - 1 ? 'tab-' + tabs[i + 1][0] : discord.background && discord.call ? 'discord-call' : 'tab-news'}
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
        {discord.background && discord.call && <span className="discord-call">
          <button data-nav data-nav-key="discord-call" data-nav-group="topnav" onMouseEnter={hoverFocus}
            data-nav-left={mode === 'pc' ? 'tab-' + lastTab : 'mode-retro'} data-nav-right="discord-call-end"
            onClick={() => onTab('discord')} title="Voltar para o Discord"><i aria-hidden />Em chamada</button>
          <button data-nav data-nav-key="discord-call-end" data-nav-group="topnav" onMouseEnter={hoverFocus}
            data-nav-right="tab-news" aria-label="Encerrar a chamada e fechar o Discord" title="Encerrar"
            onClick={() => void window.api.discordEnd()}>✕</button>
        </span>}
        <button className="settings-link" data-nav data-nav-key="tab-news" data-nav-group="topnav"
          data-nav-left={discord.background && discord.call ? 'discord-call-end' : mode==='pc'?'tab-'+lastTab:'mode-retro'} data-nav-right="tab-settings"
          aria-label="Notificações" title="Notificações" onClick={onNews} onMouseEnter={hoverFocus}>
          <svg width="1.65em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5l-2 3Zm5 3a2 2 0 0 0 4 0" />
          </svg>
        </button>
        <button className="settings-link" data-nav data-nav-key="tab-settings" data-nav-group="topnav"
          data-nav-left="tab-news"
          aria-label="Configurações" title="Configurações" onClick={onSettings} onMouseEnter={hoverFocus}>
          <svg width="1.65em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <circle cx="12" cy="12" r="7.5" strokeWidth="4" strokeDasharray="3.2 2.69" />
            <circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
          </svg>
        </button>
        <Clock />
      </div>
    </header>
  );
}
