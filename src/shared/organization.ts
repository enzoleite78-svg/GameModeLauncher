import { hasPlayed } from './collections';
import type { Game, UserData } from './types';
import { PROGRESS_LABEL } from './userData';

export const layouts = { vertical: 'Verticais', horizontal: 'Horizontais', list: 'Lista' };
export type Layout = keyof typeof layouts;

export const choices = {
  progress: { all: 'Todos', unset: 'Não definido', ...PROGRESS_LABEL },
  installed: { all: 'Todos', yes: 'Instalados', no: 'Não instalados' },
  favorite: { all: 'Todos', yes: 'Favoritos', no: 'Não favoritos' },
  time: { all: 'Todos', played: 'Jogados', never: 'Nunca jogados', short: 'Menos de 2h', medium: '2h a menos de 10h', long: '10h ou mais' },
};
/** Família da Steam. Opcional: só é gravado quando a pessoa usa, e o catálogo antigo continua válido. */
export const familyChoices = { all: 'Mostrar', yes: 'Só os dela', no: 'Esconder' };
export type FamilyChoice = keyof typeof familyChoices;
export type Filters = { [K in keyof typeof choices]: keyof typeof choices[K] } & { family?: FamilyChoice };
export const noFilters: Filters = { progress: 'all', installed: 'all', favorite: 'all', time: 'all' };
export interface Franchise { id: string; name: string; gameIds: string[] }
export interface Organization {
  hidden: string[];
  titles: Record<string, string>;
  franchises: Franchise[];
  layout: Layout;
  filters: Record<string, Filters>;
}
/** O que o robô das franquias já fez. Fora da Organization, que tem campos fixos. O que está aqui e sumiu de lá, a pessoa tirou. */
export interface FranchiseMemory {
  /** Por franquia, os jogos que o robô pôs. Só cresce. */
  made: Record<string, string[]>;
  /** Sugestões já respondidas. */
  no?: string[];
  /** Franquias que a pessoa apagou, do robô ou feitas à mão, como estavam. O robô não refaz o grupo delas. */
  gone?: Record<string, { name: string; gameIds: string[] }>;
}
export interface FranchiseSuggestion { id: string; /** Presente = juntar a esta franquia. Ausente = criar uma nova. */ franchise?: string; name: string; gameIds: string[] }
export interface FranchiseNotice { id: string; text: string; franchises: string[] }
export interface FranchiseRobotState { suggestions: FranchiseSuggestion[]; /** O que o robô fez por último, enquanto dá para desfazer. */ last: FranchiseNotice | null }
export const defaults: Organization = { hidden: [], titles: {}, franchises: [], layout: 'vertical', filters: {} };

const record = (x: unknown) => !!x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
import { pcId } from './stores';

const gameId = (id: unknown) => pcId(id);
const ids = (value: string[]) => Array.isArray(value) && new Set(value).size === value.length && [...value].every(gameId);
const name = (s: unknown, max: number) => typeof s === 'string' && !!s.trim() && s === s.trim() && s.length <= max;
const uuid = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}';
const seriesId = new RegExp('^series:' + uuid + '$');
const scope = new RegExp('^(library|hidden|smart:(installed|never|short|favorites)|(folder|series):' + uuid + ')$');

export function validOrganization(o: Organization) {
  if (!record(o) || Object.keys(o).length !== 5 || !ids(o.hidden) || !record(o.titles) ||
      !record(o.filters) || !Array.isArray(o.franchises) || typeof o.layout !== 'string' || !Object.hasOwn(layouts, o.layout)) return false;
  if (!Object.entries(o.titles).every(([id, title]) => gameId(id) && name(title, 120))) return false;
  const seen = new Set<string>();
  for (const f of o.franchises) {
    if (!record(f) || Object.keys(f).length !== 3 || typeof f.id !== 'string' || !seriesId.test(f.id) ||
        seen.has(f.id) || !name(f.name, 60) || !ids(f.gameIds)) return false;
    seen.add(f.id);
  }
  return Object.entries(o.filters).every(([id, filters]) => scope.test(id) && record(filters) &&
    Object.keys(filters).length === Object.keys(choices).length + Number(Object.hasOwn(filters, 'family')) &&
    (!Object.hasOwn(filters, 'family') || typeof filters.family === 'string' && Object.hasOwn(familyChoices, filters.family)) &&
    (Object.keys(choices) as (keyof typeof choices)[]).every(k =>
      typeof filters[k] === 'string' && Object.hasOwn(choices[k], filters[k])));
}

export function validMemory(m: FranchiseMemory) {
  return record(m) && record(m.made) && Object.keys(m).every(k => k === 'made' || k === 'no' || k === 'gone') &&
    Object.entries(m.made).every(([id, list]) => seriesId.test(id) && ids(list)) &&
    (m.gone === undefined || record(m.gone) && Object.entries(m.gone).every(([id, f]) => seriesId.test(id) && record(f) && Object.keys(f).length === 2 && name(f.name, 60) && ids(f.gameIds))) &&
    (m.no === undefined || Array.isArray(m.no) && m.no.length <= 50_000 && m.no.every(s => typeof s === 'string' && s.length <= 250));
}

export function organize(games: Game[], o: Organization) {
  const hidden = new Set(o.hidden);
  const all = games.map(g => o.titles[g.id] ? { ...g, name: o.titles[g.id], originalName: g.name } : g);
  return { all, visible: all.filter(g => !hidden.has(g.id)), hidden: all.filter(g => hidden.has(g.id)) };
}

export function matches(g: Game, f: Filters, user: UserData, favorite: boolean) {
  if (f.progress !== 'all' && (user.progress[g.id] ?? 'unset') !== f.progress) return false;
  if (f.installed !== 'all' && g.installed !== (f.installed === 'yes')) return false;
  if (f.favorite !== 'all' && favorite !== (f.favorite === 'yes')) return false;
  if (f.family && f.family !== 'all' && !!g.family !== (f.family === 'yes')) return false;
  switch (f.time) {
    case 'played': return hasPlayed(g);
    case 'never': return !hasPlayed(g);
    case 'short': return g.playtimeMin < 120;
    case 'medium': return g.playtimeMin >= 120 && g.playtimeMin < 600;
    case 'long': return g.playtimeMin >= 600;
    default: return true;
  }
}

export function orderedGames(f: Franchise, visible: Game[]) {
  const games = new Map(visible.map(g => [g.id, g]));
  return f.gameIds.flatMap(id => games.get(id) ?? []);
}

