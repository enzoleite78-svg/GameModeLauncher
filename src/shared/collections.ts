import type { Game } from './types';

export interface Collection {
  id: string;
  name: string;
  color: string;
  opacity: number; // 100 = sólida
  gameIds: string[];
}

export interface Collections {
  folders: Collection[];
  pinned: string[];
}

export const emptyCollections: Collections = { folders: [], pinned: [] };

export const automatic = [
  { id: 'smart:installed', name: 'Instalados', color: '#167d87' },
  { id: 'smart:never', name: 'Nunca Jogados', color: '#6657be' },
  { id: 'smart:short', name: 'Menos de 2h', color: '#b65d28' },
  { id: 'smart:favorites', name: 'Favoritos', color: '#be446d' },
];

export function validCollections(data: Collections) {
  if (!Array.isArray(data?.folders) || !Array.isArray(data.pinned)) return false;
  const ids = new Set(automatic.map(f => f.id));
  for (const f of data.folders) {
    if (!f || typeof f.id !== 'string' || !/^folder:[a-f0-9-]{36}$/.test(f.id) || ids.has(f.id) ||
        typeof f.name !== 'string' || !f.name.trim() || f.name.length > 48 ||
        typeof f.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(f.color) ||
        !Number.isInteger(f.opacity) || f.opacity < 0 || f.opacity > 100 ||
        !Array.isArray(f.gameIds) || new Set(f.gameIds).size !== f.gameIds.length ||
        !f.gameIds.every(id => typeof id === 'string' && /^steam:[1-9]\d*$/.test(id))) return false;
    ids.add(f.id);
  }
  return data.pinned.every(id => ids.has(id)) && new Set(data.pinned).size === data.pinned.length;
}

export function withoutFolder(data: Collections, id: string): Collections {
  return { folders: data.folders.filter(f => f.id !== id), pinned: data.pinned.filter(key => key !== id) };
}

export function hasPlayed(game: Game) {
  return game.playtimeMin > 0 || game.lastPlayed > 0;
}

export function resolveFolders(data: Collections, games: Game[], favorites: string[]) {
  const fav = new Set(favorites);
  const byId = new Map(games.map(g => [g.id, g]));
  const rules: Record<string, (game: Game) => boolean> = {
    'smart:installed': g => g.installed,
    'smart:never': g => !hasPlayed(g),
    'smart:short': g => g.playtimeMin < 120,
    'smart:favorites': g => fav.has(g.id),
  };
  return [
    ...automatic.map(f => ({ ...f, opacity: 55, games: games.filter(rules[f.id]) })),
    ...data.folders.map(f => ({ ...f, games: f.gameIds.flatMap(id => byId.get(id) ?? []) })),
  ];
}

export type Folder = ReturnType<typeof resolveFolders>[number];

