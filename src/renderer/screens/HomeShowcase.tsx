// Início do modo PC no layout Vitrine (v1.4): a mesma tela do Retrô, com os jogos do computador.
import { useCallback, useMemo, useState } from 'react';
import { storeNames } from '../../shared/stores';
import type { Folder } from '../../shared/collections';
import type { Game } from '../../shared/types';
import { nav } from '../components/Modal';
import { Roulette } from '../components/Roulette';
import { byRecent, cleanName, hasArt, hasPlayed, img, lastPlayed, playtime } from '../lib/format';
import { useSettings } from '../lib/settings';
import { toggleFavorite, useUserData } from '../lib/store';
import { DiskWarning } from './Storage';
import { Picker, type PickerView } from './Picker';

const hue = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;

export function HomeShowcase({ games, folders, runningId, busy, onOpen, onPlay }: {
  games: Game[]; folders: Folder[]; runningId: number | string; busy: boolean; onOpen: (g: Game) => void; onPlay: (g: Game) => void;
}) {
  const user = useUserData(), { pcBox3d } = useSettings();
  const [roulette, setRoulette] = useState(false);
  const favorites = useMemo(() => new Set(user.favorites), [user.favorites]);
  const lists = useMemo(() => {
    const byName = [...games].sort((a, b) => cleanName(a.name).localeCompare(cleanName(b.name), 'pt-BR', { numeric: true }));
    const recent = [...games].filter(hasPlayed).sort(byRecent);
    const stores = [...new Set(games.map(g => g.source))].sort();
    const all: [string, string, Game[]][] = [
      ['recent', 'Recentes', recent],
      ['fav', 'Favoritos', byName.filter(g => favorites.has(g.id))],
      ['all', 'Todos os jogos', byName],
      ['playing', 'Jogando', recent.filter(g => user.progress[g.id] === 'playing' || user.progress[g.id] === 'paused')],
      ['never', 'Nunca jogados', byName.filter(g => !hasPlayed(g))],
      ...folders.map(f => [f.id, f.name, f.games] as [string, string, Game[]]),
      ...(stores.length > 1 ? stores.map(s => ['store-' + s, storeNames[s], byName.filter(g => g.source === s)] as [string, string, Game[]]) : []),
    ];
    return all.filter(([id, , list]) => list.length || id === 'all');
  }, [games, favorites, user.progress, folders]);
  const filters = useMemo(() => lists.map(([id, name, list]) => ({ id, name, count: list.length })), [lists]);
  const select = useCallback((id: string) => lists.find(l => l[0] === id)?.[2] ?? [], [lists]);
  const find = (id: string) => games.find(g => g.id === id)!;
  const view = (g: Game): PickerView => {
    const steam = g.source === 'steam', running = runningId === (steam ? g.appId : g.id);
    return {
      title: cleanName(g.name), platform: storeNames[g.source], hue: hue(g.id), favorite: favorites.has(g.id),
      cover: hasArt(g) ? img(g, 'capsule') : undefined, hero: steam || g.artAppId || g.backdrop ? img(g, 'hero') : undefined,
      logo: (steam || g.artAppId) && (!g.originalName || g.artwork?.logo) ? img(g, 'logo') : undefined,
      facts: [storeNames[g.source], playtime(g), ...(g.lastPlayed ? ['Última sessão: ' + lastPlayed(g)] : [])],
      cloud: g.id,
      badge: running ? 'Jogando' : g.installed ? undefined : g.download === undefined ? 'Não instalado' : `Baixando ${g.download}%`,
    };
  };
  return <div className="screen home-showcase">
    <Picker kind="pc" layout="vitrine" flat={!pcBox3d} filters={filters} select={select} view={view} active={!roulette && !busy} extraLabel="Jogar"
      open={id => onOpen(find(id))} extra={id => onPlay(find(id))} favorite={id => void toggleFavorite(id)}
      tools={<button {...nav('home-wheel')} data-nav-group="rp-tools" onClick={() => setRoulette(true)}>Sortear</button>} />
    <DiskWarning games={games.length} />
    {roulette && <Roulette games={games} close={() => setRoulette(false)} open={onOpen} />}
  </div>;
}
