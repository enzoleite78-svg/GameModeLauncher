import { pcId, externalId } from './stores';

export interface Guide { title: string; url: string }
export interface Journal {
  rating: number | null;
  checkpoint: string;
  objectives: string;
  guides: Guide[];
}
export interface PlaySession {
  steamId64?: string;
  start: number;
  end: number;
  durationMs: number;
  partial?: boolean;
}
export interface Backlog extends Journal { sessions: PlaySession[] }

export function emptyBacklog(): Backlog {
  return { rating: null, checkpoint: '', objectives: '', guides: [], sessions: [] };
}

export function guideURL(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\/[^/\\\s]/i.test(value) ||
      /[\s\\\x00-\x1f\x7f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (!url.hostname || url.username || url.password || url.href.length > 2048) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function validJournal(data: Journal) {
  return !!data && (data.rating === null || (Number.isInteger(data.rating) && data.rating >= 1 && data.rating <= 5)) &&
    [data.checkpoint, data.objectives].every(text => typeof text === 'string' && text.length <= 2000) &&
    Array.isArray(data.guides) && data.guides.length <= 100 && [...data.guides].every(g =>
      typeof g?.title === 'string' && g.title.trim().length > 0 && g.title.length <= 100 && !!guideURL(g.url));
}

export function validSession(s: PlaySession) {
  return !!s && (s.steamId64 === undefined || (typeof s.steamId64 === 'string' && /^\d{17}$/.test(s.steamId64))) &&
    Number.isSafeInteger(s.start) && s.start > 0 && Number.isSafeInteger(s.end) &&
    s.end >= s.start && s.end <= 8640000000000000 && s.durationMs === s.end - s.start &&
    (s.partial === undefined || typeof s.partial === 'boolean');
}

export function gameId(appId: number | string) {
  if (typeof appId === 'string' && externalId(appId)) return appId;
  if (typeof appId !== 'number' || !Number.isInteger(appId) || appId <= 0 || appId > 0xffffffff) throw new Error('Jogo inválido.');
  return 'steam:' + appId;
}

export function validBacklogs(data: Record<string, Backlog>) {
  return !!data && typeof data === 'object' && !Array.isArray(data) &&
    Object.entries(data).every(([key, entry]) => pcId(key) && validJournal(entry) &&
      Array.isArray(entry.sessions) && entry.sessions.every(validSession));
}
