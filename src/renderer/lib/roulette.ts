import type { Game } from '../../shared/types';
import { hasPlayed } from '../../shared/collections';

export function candidates(games: Game[], installed: boolean, never: boolean) {
  return games.filter(g => (!installed || g.installed) && (!never || !hasPlayed(g)));
}

// Sorteio uniforme sem repetir o último resultado se houver alternativa.
export function draw(pool: Game[], previous: number, random = Math.random) {
  if (!pool.length) return -1;
  if (previous < 0 || previous >= pool.length || pool.length === 1) return Math.floor(random() * pool.length);
  const index = Math.floor(random() * (pool.length - 1));
  return index >= previous ? index + 1 : index;
}
