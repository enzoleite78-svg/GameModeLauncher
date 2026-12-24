// Tela inicial do Retrô: os jogos por console na vitrine (Picker.tsx). O Museu (estante 3D) abre pelo botão "Museu".
import { useCallback, useMemo } from 'react';
import { SYSTEMS, retroArtUrl, shelfOf, systemById, type RetroData, type RetroGame } from '../../shared/retro';
import { nav } from '../components/Modal';
import type { ConsoleSound } from '../lib/consoleSound';
import { useSettings } from '../lib/settings';
import { useWiiU } from '../lib/wiiu';
import { Picker, type PickerView } from './Picker';

export const coverUrl = (data: RetroData, g: RetroGame) => retroArtUrl(data, g.id, 'front') ??
  (g.cover && !data.artHidden?.[g.id]?.includes('front') ? `gameimg://retro/${g.id}/cover?v=${g.mtime}` : undefined);

export function RetroPicker({ games, data, open, details, favorite, museum, setup, reading, active, consoleSound }: {
  games: RetroGame[]; data: RetroData; open: (id: string) => void; details: (id: string) => void; favorite: (id: string) => void;
  /** Ausente quando a estante 3D não está disponível. */
  museum?: () => void; setup: () => void; reading: () => void; active: boolean; consoleSound: ConsoleSound;
}) {
  const { retroLayout, menuPlace, retroBox } = useSettings();
  const wiiu = useWiiU();
  const fav = (g: RetroGame) => !!data.play[g.id]?.favorite;
  const filters = useMemo(() => [
    { id: 'all', name: 'Todos', count: games.length },
    ...(games.some(fav) ? [{ id: 'fav', name: 'Favoritos', count: games.filter(fav).length }] : []),
    ...SYSTEMS.flatMap(s => { const count = games.filter(g => shelfOf(g) === s.id).length; return count ? [{ id: s.id, name: s.name, count }] : []; }),
  ], [games, data.play]);
  const select = useCallback((id: string) => games.filter(g => id === 'all' || (id === 'fav' ? fav(g) : shelfOf(g) === id))
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { numeric: true })), [games, data.play]);
  const view = (g: RetroGame): PickerView => {
    const sys = systemById(shelfOf(g))!, meta = data.meta?.[g.id];
    const played = data.play[g.id]?.sessions.reduce((n, s) => n + s.durationMs, 0) ?? 0;
    const time = played ? played >= 36e5 ? `${(played / 36e5).toFixed(1).replace('.', ',')} h jogadas` : `${Math.max(1, Math.round(played / 6e4))} min jogados` : null;
    return {
      title: g.title, platform: sys.name, hue: sys.hue, cover: coverUrl(data, g), media: retroArtUrl(data, g.id, 'media'), spine: retroArtUrl(data, g.id, 'spine'),
      back: retroArtUrl(data, g.id, 'back'), shape: shelfOf(g),
      hero: retroArtUrl(data, g.id, 'hero') ?? retroArtUrl(data, g.id, 'shot'), logo: retroArtUrl(data, g.id, 'logo'), desc: meta?.desc,
      facts: [sys.name, g.kind === 'port' ? 'Port' : g.kind === 'recomp' ? 'Recomp' : null, meta?.year, meta?.genre, g.tags[0], time].flatMap(f => f ? [String(f)] : []), favorite: fav(g),
      cloud: 'retro:' + g.id, install: g.missing ? undefined : wiiu[g.id],
      missing: g.missing ? 'Arquivo indisponível agora' : undefined,
    };
  };
  return <Picker kind="retro" size={retroBox} layout={retroLayout} filters={filters} select={select} view={view} open={open} extra={details} extraLabel="Detalhes" favorite={favorite} active={active}
    // Entrar em um console toca o som dele; "Todos" e "Favoritos" não têm som.
    onFilter={id => consoleSound.enter(systemById(id) ? id : null, !!data.consoleSounds?.[id])}
    tools={<><button {...nav('rp-reading')} data-nav-group="rp-tools" onClick={reading}>Revistas</button>
      {museum && <button {...nav('rp-museum')} data-nav-group="rp-tools" className="rp-museum" onClick={museum}>Museu</button>}
      {!(retroLayout === 'vitrine' && menuPlace === 'side') && <button {...nav('rp-setup')} data-nav-group="rp-tools" onClick={setup}>Consoles</button>}</>} />;
}
