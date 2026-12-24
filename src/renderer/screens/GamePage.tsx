import { storeNames } from '../../shared/stores';
import { useLayoutEffect, useState, type CSSProperties } from 'react';
import type { Artwork } from '../../shared/artwork';
import { PersonalPanel } from '../components/PersonalPanel';
import { PlayOptionsPanel } from '../components/Gameplay';
import { GameControlPanel } from '../components/GameControls';
import { EditLocalGame } from '../components/AddGame';
import { CloudChip, CloudPanel } from '../components/CloudSaves';
import { CloudTestModal } from '../components/CloudTest';
import { ArtPicker } from '../components/ArtPicker';
import { BackdropPicker } from '../components/BackdropPicker';
import type { Game } from '../../shared/types';
import { useOrganization } from '../lib/organization';
import { GameEditor } from '../components/Organization';
import { Membership } from '../components/Folders';
import { Achievements } from '../components/Achievements';
import { Trailer } from '../components/Trailer';
import { Gallery } from '../components/Gallery';
import { Backdrop, GameLogo, hoverFocus } from '../components/ui';
import { DEFAULT_GLOW, extractColor, getColor, invalidateColor } from '../lib/color';
import { hasArt, img, lastPlayed, playtime, size } from '../lib/format';
import { enterScreen, focusByKey } from '../lib/nav';
import { catalogReadOnly, PROGRESS_LABEL, setProgress, toggleFavorite, useUserData, type Progress } from '../lib/store';
import { ModButtons } from '../components/BackupControls';
import { PlayIcon, SteamIcon } from './Home';

export function GamePage({
  game,
  runningId,
  onPlay,
  onSettings,
  onArtwork,
  onSteam,
  onToast,
  onRemoved,
}: {
  onRemoved: () => void;
  game: Game;
  runningId: number | string;
  onPlay: (g: Game) => void;
  onSettings: () => void;
  onArtwork: (art: Artwork) => void;
  onSteam: (g: Game) => void;
  onToast: (t: string, tone?: 'info' | 'ok' | 'warn') => void;
}) {
  const user = useUserData();
  const [picking, setPicking] = useState(false), [backdrop, setBackdrop] = useState(false);
  const [editing, setEditing] = useState(false);
  const [local, setLocal] = useState(false);
  const { data } = useOrganization();
  const [testing, setTesting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const fav = user.favorites.includes(game.id);
  const progress = user.progress[game.id];
  const [glow, setGlow] = useState(getColor(game.id) ?? DEFAULT_GLOW);
  const steam=game.source==='steam';
  const identity=steam?game.appId:game.id;
  const isRunning = runningId === identity;

  useLayoutEffect(() => {
    enterScreen(`game:${game.id}`, 'game-play');
  }, [game.id]);

  return (
    <div className="screen game-page scroll" style={{ '--glow': glow } as CSSProperties}>
      <Backdrop game={game} />
      {picking && <ArtPicker game={game} close={() => setPicking(false)} settings={onSettings} changed={art => {
        if (art.capsule !== game.artwork?.capsule) invalidateColor(game.id);
        onArtwork(art);
      }} />}
      {backdrop && <BackdropPicker game={game} toast={onToast} close={() => setBackdrop(false)} done={() => { if (game.artwork?.hero) { const { hero: _, ...rest } = game.artwork; onArtwork(rest); } }} />}
      {local && <EditLocalGame game={game} close={() => setLocal(false)} removed={onRemoved} toast={onToast} />}
      {editing && <GameEditor game={game} close={() => setEditing(false)} />}
      {testing && <CloudTestModal id={String(game.id)} name={game.name} close={() => { setTesting(false); requestAnimationFrame(() => focusByKey('game-cloud-test', false)); }} />}
      {choosing && <Membership game={game} close={() => setChoosing(false)} />}

      <section className="gp-top">
        <div className="gp-info">
          <GameLogo game={game} className="gp-logo" />
          <div className="gp-meta">
            {steam&&<button className="art-link" data-nav disabled={catalogReadOnly} data-nav-key="game-art" data-nav-up="tab-home" data-nav-down="game-play" data-nav-right="game-backdrop"
              onClick={() => setPicking(true)} onMouseEnter={hoverFocus}>Personalizar arte</button>}
            <button className="art-link" data-nav disabled={catalogReadOnly} data-nav-key="game-backdrop" data-nav-up="tab-home" data-nav-down="game-play" data-nav-left={steam ? 'game-art' : undefined}
              onClick={() => setBackdrop(true)} onMouseEnter={hoverFocus}>Trocar fundo</button>
            <span className="store-badge small">
              {steam&&<SteamIcon />} {storeNames[game.source]}
            </span>
            <span>{game.installed ? 'Instalado' : game.download === undefined ? 'Não instalado' : 'Baixando pela Steam'}</span>
            <CloudChip id={game.id} />
            {data.hidden.includes(game.id) && <span>Oculto</span>}
            {game.installDir && <span className="gp-path">{game.installDir}</span>}
          </div>

          <div className="gp-actions">
            <button
              className={`btn-play big${isRunning ? ' is-running' : ''}`}
              data-nav
              data-nav-group="gp-actions"
              data-nav-key="game-play" data-nav-up={steam ? 'game-art' : 'game-backdrop'}
              data-nav-default
              onClick={() => onPlay(game)}
              onMouseEnter={hoverFocus}
            >
              <PlayIcon />
              {isRunning ? 'VOLTAR AO JOGO' : game.installed ? 'JOGAR' : game.download === undefined ? 'INSTALAR' : `BAIXANDO ${game.download}%`}
            </button>
            <button
              className={`btn-ghost${fav ? ' on' : ''}`}
              data-nav
              data-nav-group="gp-actions"
              disabled={catalogReadOnly} data-nav-key="game-fav"
              onClick={async () => {
                const added = await toggleFavorite(game.id);
                if (added !== undefined) onToast(added ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
              }}
              onMouseEnter={hoverFocus}
            >
              {fav ? '★' : '☆'} Favorito
            </button>
            <button className="btn-ghost" data-nav data-nav-group="gp-actions" disabled={catalogReadOnly} data-nav-key="game-folders"
              onMouseEnter={hoverFocus} onClick={() => setChoosing(true)}>Coleções</button>
            <button className="btn-ghost" data-nav data-nav-group="gp-actions" disabled={catalogReadOnly} data-nav-key="game-organize"
              onClick={() => setEditing(true)} onMouseEnter={hoverFocus}>Organizar</button>
            {game.source === 'local' && <button className="btn-ghost" data-nav data-nav-group="gp-actions" data-nav-key="game-local"
              onClick={() => setLocal(true)} onMouseEnter={hoverFocus}>Editar jogo</button>}
            {steam&&<button
              className="btn-ghost"
              data-nav
              data-nav-group="gp-actions"
              data-nav-key="game-steam"
              data-nav-down="achievement-0"
              onClick={() => onSteam(game)}
              onMouseEnter={hoverFocus}
            >
              <SteamIcon /> Abrir na Steam
            </button>}
            {/* v1.1: o Steam Input não tem API; a própria Steam abre o configurador deste jogo. */}
            {steam&&<button className="btn-ghost" data-nav data-nav-group="gp-actions" data-nav-key="game-controller"
              data-nav-right="trailer-play" data-nav-down="achievement-0" onMouseEnter={hoverFocus}
              onClick={() => void window.api.steamControllerConfig(game.appId).catch(() => {})}>
              <SteamIcon /> Configurar controle
            </button>}
            {game.installed && <button className="btn-ghost" data-nav data-nav-group="gp-actions" data-nav-key="game-cloud-test"
              onMouseEnter={hoverFocus} onClick={() => setTesting(true)}>Testar integridade na nuvem</button>}
          </div>

          <ModButtons scope="game"/>
          <div className="gp-stats">
            <Stat label="Tempo jogado" value={playtime(game)} />
            <Stat label="Última sessão" value={lastPlayed(game)} />
            <Stat label="Espaço em disco" value={size(game.sizeBytes)} />
            <Stat label="Progresso" value={progress ? PROGRESS_LABEL[progress] : 'Não definido'} />
          </div>
        </div>

        {steam && !isRunning && <Trailer game={game} />}
        <div className="gp-cover">
          {!hasArt(game) ? <div className="gp-store-cover"><span>{storeNames[game.source]}</span><strong>{game.name}</strong></div> : <img
            key={img(game, 'capsule')}
            src={img(game, 'capsule')}
            crossOrigin="anonymous"
            draggable={false}
            onLoad={(e) => setGlow(extractColor(game.id, e.currentTarget))}
            onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
          />}
        </div>
      </section>

      <section className="gp-panels">
        <div className="panel glass">
          <h2>Meu progresso</h2>
          <div className="progress-chips">
            {(Object.keys(PROGRESS_LABEL) as Progress[]).map((p) => (
              <button
                key={p}
                data-nav
                data-nav-group="progress"
                disabled={catalogReadOnly} data-nav-key={`progress-${p}`}
                className={`chip-btn${progress === p ? ' active' : ''}`}
                onClick={() => setProgress(game.id, p)}
                onMouseEnter={hoverFocus}
              >
                {PROGRESS_LABEL[p]}
              </button>
            ))}
          </div>
        </div>
        <CloudPanel key={'cloud-' + game.id} id={game.id} toast={onToast} />
        <PersonalPanel key={game.id} appId={identity} />
        <PlayOptionsPanel key={'play-' + game.id} id={steam ? 'steam:' + game.appId : game.id} />
        <GameControlPanel key={'controls-' + game.id} id={steam ? 'steam:' + game.appId : game.id} steam={steam ? game.appId : undefined} />
        {steam&&<Achievements id={game.appId} onSettings={onSettings} />}
        <Gallery appId={identity} onToast={onToast} />
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat glass">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
