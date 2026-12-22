import { useEffect, useState } from 'react';
import type { Avatar, Game, Profile, RecentGame } from '../../shared/types';
import { cleanName, img, playtime } from '../lib/format';
import { FriendsPanel } from './SocialPanels';
import { AvatarPicker } from './AvatarPicker';
import { Modal, nav } from './Modal';

const when = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });
const hours = (ms: number) => {
  const min = Math.round(ms / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
};

/** Painel aberto pela bolinha do Header: avatar, nome e últimos jogos da conta atual. */
export function ProfilePanel({ avatar, profile, games, close, choose, open, toast, player, onSettings, onPeople, onStatistics, onShelf, returnFromShelf, initialFriends = false, returnFromStats = false }: {
  onShelf: () => void; returnFromShelf: boolean;
  player?: string | null; onSettings:()=>void; onPeople:()=>void; onStatistics:()=>void; initialFriends?:boolean; returnFromStats?:boolean;
  avatar: Avatar; profile: Profile | null; games: Game[]; close: () => void;
  choose: (a: Avatar) => void; open: (g: Game) => void; toast: (t: string, tone?: 'info' | 'ok' | 'warn') => void;
}) {
  const [friends,setFriends]=useState(initialFriends);
  const [recent, setRecent] = useState<RecentGame[]>();
  useEffect(() => {
    let active = true;
    void window.api.recentGames().then(r => { if (active) setRecent(r); }).catch(() => { if (active) setRecent([]); });
    return () => { active = false; };
  }, [player]);
  const byId = new Map(games.map(g => [g.appId, g]));
  const fromSessions = (recent ?? []).flatMap(r => byId.has(r.appId) ? [{ game: byId.get(r.appId)!, info: r }] : []);
  // Sem histórico do launcher ainda: usar a ordem de "jogado por último" da Steam.
  const list = fromSessions.length ? fromSessions
    : [...games].filter(g => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 6).map(game => ({ game, info: undefined }));
  const last = list[0]?.game;

  return <Modal initial={returnFromShelf?'profile-shelf':returnFromStats?'profile-statistics':initialFriends?'profile-friends':`pick-${avatar}`} close={close}>
    <div className="profile-panel">
      <h2 id="folder-title">{profile?.name || 'Jogador'}</h2>
      <div className="social-tabs" aria-label="Seções do perfil">
        <button {...nav('profile-shelf')} onClick={onShelf}>Conquistas</button>
        <button {...nav('profile-activity')} aria-pressed={!friends} onClick={()=>setFriends(false)}>Atividade</button>
        <button {...nav('profile-friends')} aria-pressed={friends} onClick={()=>setFriends(true)}>Amigos</button>
      </div>
      {friends?<FriendsPanel key={player??''} player={player} onSettings={onSettings}/>:<>
      <p>{last ? `Último jogo: ${cleanName(last.name)} · ${playtime(last)} no total` : 'Nenhum jogo jogado ainda.'}</p>
      <AvatarPicker value={avatar} profile={profile} toast={toast} choose={async a => {
        try { await window.api.saveAvatar(a); choose(a); }
        catch { toast('Não foi possível salvar o avatar.', 'warn'); }
      }} />
      <h3>Jogados por último</h3>
      {recent === undefined ? <p>Carregando…</p> : list.length === 0 ? <p>As partidas aparecerão aqui.</p> :
        <div className="profile-recent">
          {list.map(({ game, info }, i) =>
            <button key={game.id} {...nav('recent-' + i)} data-nav-group="recent" onClick={() => { close(); open(game); }}>
              <img src={img(game, 'capsule')} alt="" draggable={false} loading="lazy" />
              <span><strong>{cleanName(game.name)}</strong>
                <small>{info ? `${hours(info.totalMs)} pelo launcher · ${when.format(info.lastEnd)}` : playtime(game)}</small></span>
            </button>)}
        </div>}
      </>}
      <footer><button {...nav('profile-people')} onClick={onPeople}>Trocar perfil</button><button {...nav('profile-statistics')} onClick={onStatistics}>Estatísticas</button><button {...nav('profile-close')} className="folder-primary" onClick={close}>Voltar</button></footer>
    </div>
  </Modal>;
}
