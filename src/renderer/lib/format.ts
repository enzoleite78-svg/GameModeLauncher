import type { Game } from '../../shared/types';

import { hasPlayed } from '../../shared/collections';
export { hasPlayed };

export function playtime(game: Game) {
  const min = game.playtimeMin;
  if (!hasPlayed(game)) return 'Nunca jogado';
  if (!min) return 'Menos de 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function lastPlayed(game: Game) {
  const ts = game.lastPlayed;
  if (!ts) return hasPlayed(game) ? 'Sem data' : 'Nunca';
  const d = new Date(ts * 1000);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(today) - start(d)) / 86_400_000);
  if (days <= 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  if (days < 7) return `Há ${days} dias`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export function size(bytes: number) {
  if (!bytes) return '—';
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1).replace('.', ',')} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** Jogos de outras lojas mostram arte quando têm capa própria ou um igual na Steam. */
export const hasArt = (game: Pick<Game, 'source' | 'cover' | 'artAppId'>) => game.source === 'steam' || !!game.cover || !!game.artAppId;

export function img(game: Pick<Game, 'appId' | 'artwork'> & Partial<Pick<Game,'source' | 'cover' | 'artAppId' | 'backdrop'>>, kind: 'capsule' | 'hero' | 'logo' | 'header') {
  if (kind === 'hero' && game.backdrop && !game.artwork?.hero) return game.backdrop;
  if(game.source && game.source!=='steam'){
    if(game.cover && (kind==='capsule' || kind==='header' && !game.artAppId))return game.cover;
    return game.artAppId ? `gameimg://steam/${game.artAppId}/${kind}` : 'gameimg://local/placeholder';
  }
  const id = kind !== 'header' && game.artwork?.[kind];
  return `gameimg://steam/${game.appId}/${kind}${id ? '?art=' + id : ''}`;
}

export function byRecent(a: Game, b: Game) {
  return b.lastPlayed - a.lastPlayed || a.name.localeCompare(b.name, 'pt-BR');
}

export function cleanName(name: string) {
  return name.replace(/[™®©]/g, '').trim();
}
