import type { RetroData, RetroGame } from './retro';

// Regiões persistidas em ordem de preferência. As demais continuam visíveis.
export const REGIONS = ['Brazil', 'USA', 'World', 'Europe', 'Japan'] as const;
export type Region = typeof REGIONS[number];
export interface RetroDigest { crc: string; md5: string; sha1: string; size: number }
export type RetroDigests = Record<string, RetroDigest>;

export function validRegionOrder(value: unknown): value is Region[] {
  return Array.isArray(value) && value.length === REGIONS.length &&
    new Set(value).size === REGIONS.length && value.every(r => REGIONS.includes(r));
}

export function normalizedTitle(title: string) {
  return title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().replace(/^(the|an|a|o|os|as|um|uma|le|les|la|el|los|las)\s+/, '');
}

export function gameRegions(game: RetroGame): Region[] {
  return REGIONS.filter(r => game.tags.some(tag => tag.split(',').some(piece => piece.trim().toLowerCase() === r.toLowerCase())));
}

export function category(game: RetroGame) {
  for (const tag of game.tags) {
    if (/^(translation\b|t\+)/i.test(tag)) return 'Tradução';
    if (/^hack\b/i.test(tag)) return 'Hack';
    if (/^beta\b/i.test(tag)) return 'Beta';
    if (/^(proto|prototype)\b/i.test(tag)) return 'Protótipo';
    if (/^demo\b/i.test(tag)) return 'Demo';
  }
  return undefined;
}

export function groupKey(data: RetroData, game: RetroGame) {
  const manual = data.versions?.manual[game.id];
  if (manual !== undefined) return manual || game.system + '|#' + game.id;
  const title = normalizedTitle(game.title);
  // Hacks e prévias ganham caixas próprias até o usuário decidir agrupá-los.
  return game.system + '|' + (game.kind !== 'rom' || category(game) || !title ? '#' + game.id : title);
}

export interface RetroGroup { key: string; primary: RetroGame; games: RetroGame[] }

/** A preferência manual vence, com alternativa estável quando a versão principal está ausente. */
export function groupVersions(data: RetroData, candidates = data.games): RetroGroup[] {
  const groups = new Map<string, RetroGame[]>();
  const order = data.regionOrder ?? REGIONS;
  const rank = (g: RetroGame) => Math.min(order.length, ...gameRegions(g).map(r => order.indexOf(r)));
  for (const g of candidates) {
    if (g.hidden) continue;
    const key = groupKey(data, g);
    const list = groups.get(key);
    if (list) list.push(g);
    else groups.set(key, [g]);
  }
  return [...groups].map(([key, games]) => {
    games.sort((a, b) => Number(a.missing) - Number(b.missing) || rank(a) - rank(b) ||
      a.added - b.added || a.id.localeCompare(b.id));
    const chosen = games.find(g => g.id === data.versions?.primary[key] && !g.missing);
    return { key, primary: chosen ?? games[0], games };
  });
}

export function duplicate(game: RetroGame, other: RetroGame, hashes: RetroDigests) {
  if (game.id === other.id) return false;
  const a = hashes[game.id], b = hashes[other.id];
  if (a && b) return a.size === b.size && a.sha1 === b.sha1;
  // A heurística só aparece na lista. Ela nunca confirma vínculo externo.
  return game.size === other.size && game.path.split(/[/\\]/).at(-1)?.toLowerCase() ===
    other.path.split(/[/\\]/).at(-1)?.toLowerCase();
}
