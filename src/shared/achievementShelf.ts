// Estante de conquistas (v1.2): formato único para Steam, RetroAchievements e troféus do RPCS3.
// O processo principal monta tudo a partir de caches locais; a tela só recebe estes dados.

import type { RaProblem } from './retroAchievements';

export type ShelfSource = 'steam' | 'ra' | 'rpcs3';
export type TrophyGrade = 'bronze' | 'silver' | 'gold' | 'platinum';
/** `key` e `locked`: há conta do RetroAchievements salva, mas a chave não serve ou não abriu. */
export type ShelfStatus = 'ok' | 'no-key' | 'not-configured' | 'key' | 'locked';

export interface ShelfEntry {
  name: string;
  description: string;
  unlocked: boolean;
  /** Data do desbloqueio (ms). A Steam não guarda datas no cache local. */
  date?: number;
  /** gameimg:// (achievement, ra-badge ou trophy) ou null. */
  icon: string | null;
  grade?: TrophyGrade;
  points?: number;
  hardcore?: boolean;
  /** Troféu oculto ainda bloqueado: nome e descrição ficam escondidos. */
  hidden?: boolean;
}

export interface ShelfGame {
  source: ShelfSource;
  /** Chave na fonte: appid da Steam, "<console>-<jogo>" no RA, "<usuário>-<NPCOMMID>" no RPCS3. */
  key: string;
  title: string;
  /** gameimg:// da capa (ou do ícone do conjunto de troféus). */
  cover: string | null;
  /** Id do jogo no launcher, quando ligado a um (abre a página do jogo). */
  gameId?: string;
  total: number;
  unlocked: number;
  /** 100% (ou platina no PS3). */
  complete: boolean;
  lastUnlock?: number;
  points?: { earned: number; total: number };
  grades?: Record<TrophyGrade, { earned: number; total: number }>;
  /** Até 3 desbloqueios mais recentes (sem datas: os primeiros da lista). */
  recent: ShelfEntry[];
}

export interface ShelfTotals { achievements: number; unlocked: number; complete: number; platinums: number; raPoints: number }

export interface AchievementShelf {
  games: ShelfGame[];
  totals: ShelfTotals;
  sources: Record<ShelfSource, ShelfStatus>;
}

/** `changed`: há algo novo no disco. `more`: ainda faltam jogos. `missed`: jogos que não vieram, por causa de `reason`. `empty`: a conta existe, sem conquistas. */
export interface ShelfRefresh { status: 'ok' | 'no-key' | 'error' | 'empty' | 'playing'; changed: boolean; more: boolean; missed?: number; reason?: RaProblem }

export const SHELF_KEY: Record<ShelfSource, RegExp> = {
  steam: /^[1-9]\d{0,9}$/,
  ra: /^[1-9]\d{0,5}-[1-9]\d{0,9}$/,
  rpcs3: /^\d{8}-[A-Z]{4}\d{5}_\d{2}$/,
};

/** Resume uma lista completa num cartão da estante. */
export function summarize(base: Omit<ShelfGame, 'total' | 'unlocked' | 'complete' | 'lastUnlock' | 'recent' | 'points' | 'grades'>,
  entries: ShelfEntry[]): ShelfGame {
  const unlocked = entries.filter(e => e.unlocked);
  const dates = unlocked.map(e => e.date).filter((d): d is number => d !== undefined);
  const recent = [...unlocked].sort((a, b) => (b.date ?? 0) - (a.date ?? 0)).slice(0, 3);
  const game: ShelfGame = { ...base, total: entries.length, unlocked: unlocked.length,
    complete: entries.length > 0 && unlocked.length === entries.length, recent,
    ...(dates.length ? { lastUnlock: Math.max(...dates) } : {}) };
  if (entries.some(e => e.points !== undefined)) game.points = {
    earned: unlocked.reduce((n, e) => n + (e.points ?? 0), 0), total: entries.reduce((n, e) => n + (e.points ?? 0), 0) };
  if (entries.some(e => e.grade)) {
    const grades = { bronze: { earned: 0, total: 0 }, silver: { earned: 0, total: 0 }, gold: { earned: 0, total: 0 }, platinum: { earned: 0, total: 0 } };
    for (const e of entries) if (e.grade) { grades[e.grade].total++; if (e.unlocked) grades[e.grade].earned++; }
    game.grades = grades;
    if (grades.platinum.earned) game.complete = true;
  }
  return game;
}

export function totals(games: ShelfGame[]): ShelfTotals {
  return games.reduce((t, g) => ({
    achievements: t.achievements + g.total, unlocked: t.unlocked + g.unlocked, complete: t.complete + (g.complete ? 1 : 0),
    platinums: t.platinums + (g.grades?.platinum.earned ?? 0), raPoints: t.raPoints + (g.source === 'ra' ? g.points?.earned ?? 0 : 0),
  }), { achievements: 0, unlocked: 0, complete: 0, platinums: 0, raPoints: 0 });
}
